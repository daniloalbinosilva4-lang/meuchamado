\set ON_ERROR_STOP on

create schema if not exists invitation_test;

create or replace function invitation_test.assert_true(
  condition boolean,
  description text
)
returns void
language plpgsql
set search_path = ''
as $function$
begin
  if condition is not true then
    raise exception 'invitation assertion failed: %', description;
  end if;
end;
$function$;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at)
values
  ('11000000-0000-4000-8000-000000000010', 'dual@example.test', '{"full_name":"Dual User"}', now()),
  ('11000000-0000-4000-8000-000000000011', 'expired@example.test', '{"full_name":"Expired User"}', now()),
  ('11000000-0000-4000-8000-000000000012', 'revoked@example.test', '{"full_name":"Revoked User"}', now()),
  ('11000000-0000-4000-8000-000000000013', 'suspended-invite@example.test', '{"full_name":"Suspended Invite"}', now()),
  ('11000000-0000-4000-8000-000000000014', 'rollback-audit@example.test', '{"full_name":"Rollback Audit"}', now()),
  ('11000000-0000-4000-8000-000000000015', 'rollback-profile@example.test', '{"full_name":"Rollback Profile"}', now()),
  ('11000000-0000-4000-8000-000000000016', 'confirmation@example.test', '{"full_name":"Confirmation"}', null),
  ('11000000-0000-4000-8000-000000000017', 'concurrent@example.test', '{"full_name":"Concurrent"}', now()),
  ('11000000-0000-4000-8000-000000000018', 'prepare@example.test', '{"full_name":"Prepare"}', now()),
  ('11000000-0000-4000-8000-000000000019', 'prepare-fail@example.test', '{"full_name":"Prepare Fail"}', now());

insert into public.church_memberships (
  id, church_id, auth_user_id, role, status, is_primary, invited_at, accepted_at
)
values
  ('41000000-0000-4000-8000-000000000010', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000010', 'pastor', 'active', true, now(), null),
  ('41000000-0000-4000-8000-000000000011', '21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000010', 'leader', 'active', false, now(), null),
  ('41000000-0000-4000-8000-000000000012', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000011', 'pastor', 'active', true, now(), null),
  ('41000000-0000-4000-8000-000000000013', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000012', 'pastor', 'active', true, now(), null),
  ('41000000-0000-4000-8000-000000000014', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000013', 'pastor', 'suspended', true, now(), null),
  ('41000000-0000-4000-8000-000000000015', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000014', 'pastor', 'active', true, now(), null),
  ('41000000-0000-4000-8000-000000000016', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000015', 'pastor', 'active', true, now(), null),
  ('41000000-0000-4000-8000-000000000017', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000016', 'pastor', 'active', true, now(), null),
  ('41000000-0000-4000-8000-000000000018', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000017', 'pastor', 'active', true, now(), null);

-- One user, two churches, two independently bound invitations.
select * from public.create_or_replace_team_invitation(
  '41000000-0000-4000-8000-000000000010', 'dual@example.test',
  '11000000-0000-4000-8000-000000000010', decode(repeat('10', 32), 'hex'),
  now() + interval '1 day', '11000000-0000-4000-8000-000000000001', false
);
select * from public.create_or_replace_team_invitation(
  '41000000-0000-4000-8000-000000000011', 'dual@example.test',
  '11000000-0000-4000-8000-000000000010', decode(repeat('11', 32), 'hex'),
  now() + interval '1 day', '11000000-0000-4000-8000-000000000004', false
);
select * from public.accept_team_invitation(
  decode(repeat('10', 32), 'hex'),
  '11000000-0000-4000-8000-000000000010', 'Dual User'
);

select invitation_test.assert_true(
  (select accepted_at is not null from public.church_memberships where id = '41000000-0000-4000-8000-000000000010'),
  'target membership was not accepted'
);
select invitation_test.assert_true(
  (select accepted_at is null from public.church_memberships where id = '41000000-0000-4000-8000-000000000011'),
  'other church membership was accepted'
);
select invitation_test.assert_true(
  (select consumed_at is null from public.church_team_invitations where membership_id = '41000000-0000-4000-8000-000000000011'),
  'second invitation was consumed'
);

do $expected_failures$
begin
  begin
    perform public.accept_team_invitation(decode(repeat('10', 32), 'hex'), '11000000-0000-4000-8000-000000000010', 'Dual User');
    raise exception 'replay was accepted';
  exception when sqlstate 'P0001' then null;
  end;

  begin
    perform public.accept_team_invitation(decode(repeat('12', 32), 'hex'), '11000000-0000-4000-8000-000000000010', 'Dual User');
    raise exception 'altered token was accepted';
  exception when sqlstate 'P0001' then null;
  end;

  begin
    perform public.create_or_replace_team_invitation(
      gen_random_uuid(), 'dual@example.test', '11000000-0000-4000-8000-000000000010',
      decode(repeat('19', 32), 'hex'), now() + interval '1 day',
      '11000000-0000-4000-8000-000000000001', false
    );
    raise exception 'missing membership was accepted';
  exception when sqlstate 'P0001' then null;
  end;

  begin
    insert into public.church_team_invitations (
      church_id, membership_id, invited_email, invited_email_normalized,
      invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id
    ) values (
      '21000000-0000-4000-8000-000000000002', '41000000-0000-4000-8000-000000000012',
      'expired@example.test', 'expired@example.test', '11000000-0000-4000-8000-000000000011',
      decode(repeat('20', 32), 'hex'), now() + interval '1 day', '11000000-0000-4000-8000-000000000004'
    );
    raise exception 'church mismatch bypassed the composite foreign key';
  exception when foreign_key_violation then null;
  end;
end;
$expected_failures$;

-- Expired invitation.
insert into public.church_team_invitations (
  church_id, membership_id, invited_email, invited_email_normalized,
  invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id
) values (
  '21000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000012',
  'expired@example.test', 'expired@example.test', '11000000-0000-4000-8000-000000000011',
  decode(repeat('21', 32), 'hex'), now() - interval '1 minute', '11000000-0000-4000-8000-000000000001'
);
do $expired$
begin
  begin
    perform public.accept_team_invitation(decode(repeat('21', 32), 'hex'), '11000000-0000-4000-8000-000000000011', 'Expired User');
    raise exception 'expired invitation was accepted';
  exception when sqlstate 'P0001' then null;
  end;
end;
$expired$;

-- Revoked invitation.
select * from public.create_or_replace_team_invitation(
  '41000000-0000-4000-8000-000000000013', 'revoked@example.test',
  '11000000-0000-4000-8000-000000000012', decode(repeat('22', 32), 'hex'),
  now() + interval '1 day', '11000000-0000-4000-8000-000000000001', false
);
select public.revoke_team_invitation(
  (select id from public.church_team_invitations where token_digest = decode(repeat('22', 32), 'hex')),
  '11000000-0000-4000-8000-000000000001'
);
select invitation_test.assert_true(
  not public.validate_team_invitation(decode(repeat('22', 32), 'hex'), '11000000-0000-4000-8000-000000000012'),
  'revoked invitation remained valid'
);

-- Suspended membership and mismatched identity/email are rejected.
insert into public.church_team_invitations (
  church_id, membership_id, invited_email, invited_email_normalized,
  invited_auth_user_id, token_digest, expires_at, invited_by_auth_user_id
) values (
  '21000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000014',
  'suspended-invite@example.test', 'suspended-invite@example.test', '11000000-0000-4000-8000-000000000013',
  decode(repeat('23', 32), 'hex'), now() + interval '1 day', '11000000-0000-4000-8000-000000000001'
);
select invitation_test.assert_true(
  not public.validate_team_invitation(decode(repeat('23', 32), 'hex'), '11000000-0000-4000-8000-000000000013'),
  'suspended membership invitation remained valid'
);
select invitation_test.assert_true(
  not public.validate_team_invitation(decode(repeat('11', 32), 'hex'), '11000000-0000-4000-8000-000000000011'),
  'different authenticated identity validated another invitation'
);

-- Audit failure must roll back profile, membership and invitation writes.
select * from public.create_or_replace_team_invitation(
  '41000000-0000-4000-8000-000000000015', 'rollback-audit@example.test',
  '11000000-0000-4000-8000-000000000014', decode(repeat('24', 32), 'hex'),
  now() + interval '1 day', '11000000-0000-4000-8000-000000000001', false
);
create function invitation_test.fail_accept_audit() returns trigger
language plpgsql set search_path = '' as $function$
begin
  if new.action = 'team_invitation_accepted' then raise exception 'forced audit failure'; end if;
  return new;
end;
$function$;
create trigger fail_accept_audit before insert on public.church_team_audit_logs
for each row execute function invitation_test.fail_accept_audit();
do $audit_failure$
begin
  begin
    perform public.accept_team_invitation(decode(repeat('24', 32), 'hex'), '11000000-0000-4000-8000-000000000014', 'Changed Audit Name');
    raise exception 'audit failure did not abort acceptance';
  exception when others then
    if sqlerrm = 'audit failure did not abort acceptance' then raise; end if;
  end;
end;
$audit_failure$;
drop trigger fail_accept_audit on public.church_team_audit_logs;
select invitation_test.assert_true(
  (select accepted_at is null from public.church_memberships where id = '41000000-0000-4000-8000-000000000015')
  and (select consumed_at is null from public.church_team_invitations where token_digest = decode(repeat('24', 32), 'hex'))
  and (select display_name <> 'Changed Audit Name' from public.user_profiles where auth_user_id = '11000000-0000-4000-8000-000000000014'),
  'audit failure left partial acceptance state'
);

-- Profile failure must roll back all acceptance writes.
select * from public.create_or_replace_team_invitation(
  '41000000-0000-4000-8000-000000000016', 'rollback-profile@example.test',
  '11000000-0000-4000-8000-000000000015', decode(repeat('25', 32), 'hex'),
  now() + interval '1 day', '11000000-0000-4000-8000-000000000001', false
);
create function invitation_test.fail_profile_update() returns trigger
language plpgsql set search_path = '' as $function$
begin
  raise exception 'forced profile failure';
end;
$function$;
create trigger fail_profile_update before update on public.user_profiles
for each row when (old.auth_user_id = '11000000-0000-4000-8000-000000000015')
execute function invitation_test.fail_profile_update();
do $profile_failure$
begin
  begin
    perform public.accept_team_invitation(decode(repeat('25', 32), 'hex'), '11000000-0000-4000-8000-000000000015', 'Changed Profile Name');
    raise exception 'profile failure did not abort acceptance';
  exception when others then
    if sqlerrm = 'profile failure did not abort acceptance' then raise; end if;
  end;
end;
$profile_failure$;
drop trigger fail_profile_update on public.user_profiles;
select invitation_test.assert_true(
  (select accepted_at is null from public.church_memberships where id = '41000000-0000-4000-8000-000000000016')
  and (select consumed_at is null from public.church_team_invitations where token_digest = decode(repeat('25', 32), 'hex')),
  'profile failure left partial acceptance state'
);

-- Auth email confirmation is no longer ministerial acceptance.
update auth.users set email_confirmed_at = now()
where id = '11000000-0000-4000-8000-000000000016';
select invitation_test.assert_true(
  (select accepted_at is null from public.church_memberships where id = '41000000-0000-4000-8000-000000000017'),
  'email confirmation accepted a membership'
);

-- The administration RPC creates person, pending membership and invitation
-- in one database transaction derived from the actor membership.
select * from public.prepare_team_invitation(
  '41000000-0000-4000-8000-000000000001',
  '11000000-0000-4000-8000-000000000001',
  'prepare@example.test',
  '11000000-0000-4000-8000-000000000018',
  'Prepared Person',
  'ministry_leader',
  decode(repeat('27', 32), 'hex'),
  now() + interval '1 day',
  false
);
select invitation_test.assert_true(
  (select count(*) = 1 from public.people where church_id = '21000000-0000-4000-8000-000000000001' and email_normalized = 'prepare@example.test')
  and (select count(*) = 1 from public.church_memberships where church_id = '21000000-0000-4000-8000-000000000001' and auth_user_id = '11000000-0000-4000-8000-000000000018' and accepted_at is null and role = 'ministry_leader')
  and (select count(*) = 1 from public.church_team_invitations where token_digest = decode(repeat('27', 32), 'hex') and consumed_at is null),
  'administration preparation did not persist one coherent pending invitation'
);

create trigger fail_prepare_audit before insert on public.church_team_audit_logs
for each row execute function invitation_test.fail_accept_audit();
create or replace function invitation_test.fail_accept_audit() returns trigger
language plpgsql set search_path = '' as $function$
begin
  if new.action = 'team_invitation_created' then raise exception 'forced preparation audit failure'; end if;
  return new;
end;
$function$;
do $prepare_failure$
begin
  begin
    perform public.prepare_team_invitation(
      '41000000-0000-4000-8000-000000000001',
      '11000000-0000-4000-8000-000000000001',
      'prepare-fail@example.test',
      '11000000-0000-4000-8000-000000000019',
      'Prepare Failure',
      'pastor',
      decode(repeat('28', 32), 'hex'),
      now() + interval '1 day',
      false
    );
    raise exception 'preparation audit failure did not abort transaction';
  exception when others then
    if sqlerrm = 'preparation audit failure did not abort transaction' then raise; end if;
  end;
end;
$prepare_failure$;
drop trigger fail_prepare_audit on public.church_team_audit_logs;
select invitation_test.assert_true(
  (select count(*) = 0 from public.people where email_normalized = 'prepare-fail@example.test')
  and (select count(*) = 0 from public.church_memberships where auth_user_id = '11000000-0000-4000-8000-000000000019')
  and (select count(*) = 0 from public.church_team_invitations where token_digest = decode(repeat('28', 32), 'hex')),
  'failed preparation left person, membership or invitation behind'
);

-- Invitation reserved for the separate concurrent-session test.
select * from public.create_or_replace_team_invitation(
  '41000000-0000-4000-8000-000000000018', 'concurrent@example.test',
  '11000000-0000-4000-8000-000000000017', decode(repeat('26', 32), 'hex'),
  now() + interval '1 day', '11000000-0000-4000-8000-000000000001', false
);

do $catalog$
declare
  function_record record;
begin
  if exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'church_team_invitations'
  ) then
    raise exception 'invitation table unexpectedly has direct RLS policies';
  end if;

  if has_table_privilege('anon', 'public.church_team_invitations', 'select')
    or has_table_privilege('authenticated', 'public.church_team_invitations', 'select')
    or has_table_privilege('authenticated', 'public.church_team_invitations', 'insert')
    or has_function_privilege('authenticated', 'public.accept_team_invitation(bytea,uuid,text)', 'execute')
    or not has_function_privilege('service_role', 'public.accept_team_invitation(bytea,uuid,text)', 'execute')
  then
    raise exception 'invitation grants are not fail-closed';
  end if;

  for function_record in
    select p.oid::regprocedure::text identity, r.rolname owner_name,
      p.prosecdef, p.proconfig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_roles r on r.oid = p.proowner
    where n.nspname = 'public'
      and p.proname in (
        'create_or_replace_team_invitation', 'validate_team_invitation',
        'get_team_invitation_state', 'accept_team_invitation',
        'revoke_team_invitation'
      )
  loop
    if function_record.owner_name <> 'postgres'
      or not function_record.prosecdef
      or not ('search_path=""' = any(coalesce(function_record.proconfig, '{}')))
    then
      raise exception 'unsafe invitation function catalog: %', function_record.identity;
    end if;
  end loop;

  if exists (
    select 1 from pg_trigger
    where tgrelid = 'auth.users'::regclass
      and tgname = 'after_auth_user_confirms_team_invitation'
      and not tgisinternal
  ) then
    raise exception 'legacy global acceptance trigger remains enabled';
  end if;

  if exists (
    select 1 from public.church_team_invitations
    where octet_length(token_digest) <> 32
  ) then
    raise exception 'invalid token digest persisted';
  end if;
end;
$catalog$;

select 'MARCO2_INVITATION_SEQUENTIAL_ASSERTIONS=PASS';
