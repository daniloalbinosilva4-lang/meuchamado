-- Fictitious local-only records for Marco 2 authorization tests.

insert into auth.users (
  id, email, raw_user_meta_data, email_confirmed_at
)
values
  ('11000000-0000-4000-8000-000000000001', 'owner-a@example.test', '{"full_name":"Owner A"}', now()),
  ('11000000-0000-4000-8000-000000000002', 'admin-a@example.test', '{"full_name":"Admin A"}', now()),
  ('11000000-0000-4000-8000-000000000003', 'pastor-a@example.test', '{"full_name":"Pastor A"}', now()),
  ('11000000-0000-4000-8000-000000000004', 'owner-b@example.test', '{"full_name":"Owner B"}', now()),
  ('11000000-0000-4000-8000-000000000005', 'pending-b@example.test', '{"full_name":"Pending B"}', null),
  ('11000000-0000-4000-8000-000000000006', 'suspended-b@example.test', '{"full_name":"Suspended B"}', now()),
  ('11000000-0000-4000-8000-000000000007', 'pending-owner-b@example.test', '{"full_name":"Pending Owner B"}', null),
  ('11000000-0000-4000-8000-000000000008', 'pending-admin-b@example.test', '{"full_name":"Pending Admin B"}', null),
  ('11000000-0000-4000-8000-000000000009', 'profile-suspended-b@example.test', '{"full_name":"Profile Suspended B"}', now());

insert into public.churches (id, name, status)
values
  ('21000000-0000-4000-8000-000000000001', 'Igreja A', 'active'),
  ('21000000-0000-4000-8000-000000000002', 'Igreja B', 'active');

insert into public.people (id, church_id, full_name, origin, situation)
values
  ('31000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', 'Pessoa A', 'local_test', 'active'),
  ('31000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000002', 'Pessoa B', 'local_test', 'active');

insert into public.church_memberships (
  id, church_id, auth_user_id, person_id, role, status, is_primary,
  invited_at, accepted_at
)
values
  ('41000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001', 'owner', 'active', true, now(), now()),
  ('41000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002', null, 'administrator', 'active', true, now(), now()),
  ('41000000-0000-4000-8000-000000000003', '21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003', null, 'pastor', 'active', true, now(), now()),
  ('41000000-0000-4000-8000-000000000004', '21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000004', '31000000-0000-4000-8000-000000000002', 'owner', 'active', true, now(), now()),
  ('41000000-0000-4000-8000-000000000005', '21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000005', null, 'pastor', 'active', true, now(), null),
  ('41000000-0000-4000-8000-000000000006', '21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000006', null, 'pastor', 'suspended', true, now(), now()),
  ('41000000-0000-4000-8000-000000000007', '21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000007', null, 'owner', 'active', true, now(), null),
  ('41000000-0000-4000-8000-000000000008', '21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000008', null, 'administrator', 'active', true, now(), null),
  ('41000000-0000-4000-8000-000000000009', '21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000009', null, 'pastor', 'active', true, now(), now());

update public.user_profiles
set status = 'blocked'
where auth_user_id = '11000000-0000-4000-8000-000000000009';

insert into public.admins (id, email, role)
values (
  '51000000-0000-4000-8000-000000000001',
  'legacy-admin@example.test',
  'admin'
);

insert into public.journey_models (id, church_id, name, is_default, status)
values
  ('61000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', 'Jornada A', true, 'active'),
  ('61000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000002', 'Jornada B', true, 'active');

insert into public.person_journeys (
  id, church_id, person_id, journey_model_id, status
)
values
  ('71000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001', '61000000-0000-4000-8000-000000000001', 'active'),
  ('71000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000002', '31000000-0000-4000-8000-000000000002', '61000000-0000-4000-8000-000000000002', 'active');

insert into public.next_steps (
  id, church_id, person_id, person_journey_id, title, origin, status
)
values
  ('81000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001', '71000000-0000-4000-8000-000000000001', 'Passo A', 'manual', 'pending'),
  ('81000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000002', '31000000-0000-4000-8000-000000000002', '71000000-0000-4000-8000-000000000002', 'Passo B', 'manual', 'pending');
