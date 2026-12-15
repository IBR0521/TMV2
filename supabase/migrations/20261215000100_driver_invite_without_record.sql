-- A driver login always has a driver behind it.
--
-- Fleet invites a driver from their own page, and that invitation carries the
-- driver row (20261129000300). Settings → Users and roles can also invite
-- someone as a driver, with only an email — and accepting that made a driver
-- membership linked to nothing. The driver app had no loads to show such an
-- account and sent it to sign in, sign-in sent it to the office, the office
-- sent a driver to the driver app, and round it went until the browser gave
-- up. Found on 15 December 2026, by the owner, on the live site.
--
-- From now on, accepting a driver invitation that names no driver makes one,
-- named after the person, and links it — unless the account is already linked
-- to a driver at this carrier, which it keeps. The office then sees the new
-- driver in Fleet and fills in the rest there.
--
-- And once, here: every active driver login already linked to nothing gets
-- the same treatment.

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
  v_name text;
  v_driver_id uuid;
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

  select u.email, u.name into v_email, v_name from public.users u where u.id = v_user_id;

  -- The link is a secret, but it is a secret addressed to one mailbox.
  if lower(coalesce(v_email, '')) <> lower(v_invitation.email) then
    raise exception 'this invitation was sent to another email address'
      using errcode = '42501';
  end if;

  v_driver_id := v_invitation.driver_id;

  -- One driver row, one login. Letting two accounts claim the same driver
  -- would make "their own loads" mean two different people.
  if v_driver_id is not null and exists (
    select 1 from public.memberships m
    where m.company_id = v_invitation.company_id
      and m.driver_id = v_driver_id
      and m.user_id <> v_user_id
      and m.status = 'active'
  ) then
    raise exception 'another account is already signed in as that driver'
      using errcode = '42501';
  end if;

  -- A driver invitation that names no driver: keep the one this account is
  -- already linked to here, if any, or make one for them.
  if v_invitation.role = 'driver' and v_driver_id is null then
    select m.driver_id into v_driver_id
    from public.memberships m
    where m.company_id = v_invitation.company_id
      and m.user_id = v_user_id;

    if v_driver_id is null then
      insert into public.drivers (company_id, name)
      values (
        v_invitation.company_id,
        coalesce(nullif(btrim(v_name), ''), split_part(v_email, '@', 1))
      )
      returning id into v_driver_id;

      insert into public.audit_log (
        company_id, actor_type, actor_id, action, subject_type, subject_id, after
      )
      values (
        v_invitation.company_id, 'user', v_user_id, 'driver.created',
        'driver', v_driver_id,
        jsonb_build_object('by', 'accepting an invitation', 'invitation_id', v_invitation.id)
      );
    end if;
  end if;

  insert into public.memberships (company_id, user_id, role, status, driver_id)
  values (
    v_invitation.company_id, v_user_id, v_invitation.role, 'active', v_driver_id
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
      accepted_by = v_user_id,
      driver_id = coalesce(invitations.driver_id, v_driver_id)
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
      'driver_id', v_driver_id
    )
  );

  return v_invitation.company_id;
end;
$$;

comment on function public.tm_accept_invitation(text) is
  'Turns a valid invitation into a membership for the signed-in account. The '
  'account email must match the address it was sent to. A driver invitation '
  'links the membership to its driver row, making one when it names none.';

revoke all on function public.tm_accept_invitation(text) from public, anon;
grant execute on function public.tm_accept_invitation(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Once: the driver logins already linked to nothing
-- ---------------------------------------------------------------------------
do $$
declare
  v_row record;
  v_driver_id uuid;
begin
  for v_row in
    select m.id as membership_id, m.company_id, m.user_id, u.name, u.email
    from public.memberships m
    join public.users u on u.id = m.user_id
    where m.role = 'driver'
      and m.status = 'active'
      and m.driver_id is null
  loop
    insert into public.drivers (company_id, name)
    values (
      v_row.company_id,
      coalesce(nullif(btrim(v_row.name), ''), split_part(v_row.email, '@', 1))
    )
    returning id into v_driver_id;

    update public.memberships
    set driver_id = v_driver_id, updated_at = now()
    where id = v_row.membership_id;

    insert into public.audit_log (
      company_id, actor_type, actor_id, action, subject_type, subject_id, after
    )
    values (
      v_row.company_id, 'system', null, 'driver.created',
      'driver', v_driver_id,
      jsonb_build_object('by', 'linking a driver login that had no driver', 'user_id', v_row.user_id)
    );
  end loop;
end;
$$;
