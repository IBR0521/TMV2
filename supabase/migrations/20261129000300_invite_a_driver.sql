-- Phase 4a — an invitation that says which driver it is for.
--
-- Phase 2 can put a driver on the team, and phase 3 can put that driver on a
-- load, but nothing joined the two: an accepted invitation made a membership
-- with no driver_id, so auth_driver_ids() returned nothing and the driver app
-- would have shown an empty list for ever. The seed script linked them with
-- the service-role key, which is why it was never noticed.
--
-- So the invitation carries the driver row it is for, and accepting it writes
-- that onto the membership. The office chooses the driver when it sends the
-- link, from the Fleet screen where they are already looking at that driver.

alter table public.invitations
  add column driver_id uuid,
  add constraint invitations_company_id_driver_id_fkey
    foreign key (company_id, driver_id) references public.drivers (company_id, id)
    on delete set null (driver_id),
  -- A driver_id only means anything on a driver invitation.
  add constraint invitations_driver_id_is_for_a_driver
    check (driver_id is null or role = 'driver');

comment on column public.invitations.driver_id is
  'Which driver row this login becomes. Copied onto the membership on accept, '
  'which is what makes auth_driver_ids() return anything.';

create or replace function public.tm_accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := public.auth_user_id();
  v_invitation record;
  v_email text;
begin
  if v_user_id is null then
    raise exception 'you must be signed in to accept an invitation'
      using errcode = '42501';
  end if;

  select i.* into v_invitation
  from public.invitations i
  where i.token = p_token
    and i.status = 'pending'
    and i.expires_at > now()
  for update;

  if not found then
    raise exception 'this invitation has expired or was already used'
      using errcode = '42501';
  end if;

  select u.email into v_email from public.users u where u.id = v_user_id;

  -- The link is a secret, but it is a secret addressed to one mailbox.
  if lower(coalesce(v_email, '')) <> lower(v_invitation.email) then
    raise exception 'this invitation was sent to another email address'
      using errcode = '42501';
  end if;

  -- One driver row, one login. Letting two accounts claim the same driver
  -- would make "their own loads" mean two different people.
  if v_invitation.driver_id is not null and exists (
    select 1 from public.memberships m
    where m.company_id = v_invitation.company_id
      and m.driver_id = v_invitation.driver_id
      and m.user_id <> v_user_id
      and m.status = 'active'
  ) then
    raise exception 'another account is already signed in as that driver'
      using errcode = '42501';
  end if;

  insert into public.memberships (company_id, user_id, role, status, driver_id)
  values (
    v_invitation.company_id, v_user_id, v_invitation.role, 'active', v_invitation.driver_id
  )
  on conflict (company_id, user_id) do update
    set role = excluded.role,
        status = 'active',
        -- An invitation that names a driver sets it; one that does not leaves
        -- whatever was there, so re-inviting an existing driver as a
        -- dispatcher does not quietly cut them off from their own loads.
        driver_id = coalesce(excluded.driver_id, memberships.driver_id),
        updated_at = now();

  update public.invitations
  set status = 'accepted',
      accepted_at = now(),
      accepted_by = v_user_id
  where id = v_invitation.id;

  insert into public.audit_log (
    company_id, actor_type, actor_id, action, subject_type, subject_id, after
  )
  values (
    v_invitation.company_id, 'user', v_user_id, 'membership.accepted',
    'membership', v_user_id,
    jsonb_build_object(
      'role', v_invitation.role,
      'invitation_id', v_invitation.id,
      'driver_id', v_invitation.driver_id
    )
  );

  return v_invitation.company_id;
end;
$$;

comment on function public.tm_accept_invitation(text) is
  'Turns a valid invitation into a membership for the signed-in account. The '
  'account email must match the address it was sent to. A driver invitation '
  'also links the membership to its driver row.';

revoke all on function public.tm_accept_invitation(text) from public, anon;
grant execute on function public.tm_accept_invitation(text) to authenticated;
