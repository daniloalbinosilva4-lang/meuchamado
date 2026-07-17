do $test$
declare
  test_user uuid;
  visible_people integer;
  visible_journeys integer;
  visible_steps integer;
  leaked_person integer;
begin
  foreach test_user in array array[
    '11000000-0000-4000-8000-000000000001'::uuid,
    '11000000-0000-4000-8000-000000000002'::uuid,
    '11000000-0000-4000-8000-000000000003'::uuid
  ] loop
    perform set_config('request.jwt.claim.sub', test_user::text, true);

    set local role authenticated;

    select count(*) into visible_people from public.people;
    select count(*) into visible_journeys from public.person_journeys;
    select count(*) into visible_steps from public.next_steps;
    select count(*) into leaked_person
    from public.people
    where id = '31000000-0000-4000-8000-000000000002';

    reset role;

    if visible_people <> 1 or visible_journeys <> 1 or visible_steps <> 1 then
      raise exception 'tenant A role saw an unexpected row count';
    end if;

    if leaked_person <> 0 then
      raise exception 'known UUID from tenant B leaked to tenant A';
    end if;
  end loop;

  foreach test_user in array array[
    '11000000-0000-4000-8000-000000000005'::uuid,
    '11000000-0000-4000-8000-000000000006'::uuid,
    '11000000-0000-4000-8000-000000000007'::uuid,
    '11000000-0000-4000-8000-000000000008'::uuid,
    '11000000-0000-4000-8000-000000000009'::uuid
  ] loop
    perform set_config('request.jwt.claim.sub', test_user::text, true);
    set local role authenticated;
    select count(*) into visible_people from public.people;
    select count(*) into visible_journeys from public.person_journeys;
    select count(*) into visible_steps from public.next_steps;
    reset role;

    if visible_people <> 0 or visible_journeys <> 0 or visible_steps <> 0 then
      raise exception 'ineligible user still grants tenant access: %', test_user;
    end if;
  end loop;
end;
$test$;

select public.has_church_role(
  '21000000-0000-4000-8000-000000000002',
  array['pastor']::text[]
) as pending_membership_has_access
from (
  select set_config(
    'request.jwt.claim.sub',
    '11000000-0000-4000-8000-000000000005',
    false
  )
) as configured;
