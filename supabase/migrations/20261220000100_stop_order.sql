-- Putting a load's stops in the order they are driven.
--
-- A new stop always went on the end. A rate con read with its deliveries and
-- no pickup, and the pickup typed in afterwards, left the pickup as the last
-- stop on the load, under every delivery (live site, December 2026). And
-- nothing could move a stop once it was there.
--
-- (load_id, seq) is unique and not deferrable, so renumbering one row at a
-- time collides with the next. This renumbers them all in one statement pair,
-- in one transaction: out of the way first, then into place.
--
-- SECURITY INVOKER, so RLS decides whose stops these are, and the stops it
-- cannot see make the list "changed" rather than someone else's to reorder.

create or replace function public.tm_order_stops(p_load_id uuid, p_stop_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.load_stops s
  where s.load_id = p_load_id;

  if v_count = 0
    or coalesce(array_length(p_stop_ids, 1), 0) <> v_count
    or (select count(distinct x) from unnest(p_stop_ids) as x) <> v_count
    or (
      select count(*) from public.load_stops s
      where s.load_id = p_load_id and s.id = any (p_stop_ids)
    ) <> v_count
  then
    raise exception 'The stops on this load have changed. Reload it and try again.'
      using errcode = 'P0001';
  end if;

  update public.load_stops s
  set seq = s.seq + 1000
  where s.load_id = p_load_id;

  update public.load_stops s
  set seq = o.ord
  from unnest(p_stop_ids) with ordinality as o (id, ord)
  where s.load_id = p_load_id
    and s.id = o.id;
end;
$$;

revoke all on function public.tm_order_stops(uuid, uuid[]) from public;
grant execute on function public.tm_order_stops(uuid, uuid[]) to authenticated;

comment on function public.tm_order_stops(uuid, uuid[]) is
  'Renumbers a load''s stops 1..n in the order given. Every stop on the load, each once.';
