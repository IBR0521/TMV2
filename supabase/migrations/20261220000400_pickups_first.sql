-- Pickups above deliveries on every load still being worked.
--
-- From now on the app keeps every pickup above every delivery by itself
-- (src/domain/stop-order.ts). Loads made before that can still have a pickup
-- under its deliveries: a rate con read with the pickup printed last left one
-- load on the live site with its pickup thirteenth of fourteen (owner,
-- 20 December 2026). This puts those in order once, keeping the order within
-- the pickups and within the deliveries.
--
-- Delivered and cancelled loads are left as they are: they are history.
--
-- (load_id, seq) is unique and not deferrable, so the stops step out of the
-- way first and then into place, as tm_order_stops does.

create temporary table tm_out_of_order on commit drop as
select distinct p.load_id
from public.load_stops p
join public.load_stops d on d.load_id = p.load_id
join public.loads l on l.id = p.load_id
where p.type = 'pickup'
  and d.type = 'delivery'
  and p.seq > d.seq
  and l.status not in ('delivered', 'cancelled');

update public.load_stops s
set seq = s.seq + 1000
where s.load_id in (select load_id from tm_out_of_order);

update public.load_stops s
set seq = o.ord
from (
  select id,
         row_number() over (
           partition by load_id
           order by (type = 'delivery'), seq
         ) as ord
  from public.load_stops
  where load_id in (select load_id from tm_out_of_order)
) o
where s.id = o.id;
