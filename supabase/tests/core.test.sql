-- pgTAP tests for migration core: slot rules, displacement, focus cap, moves, carry-over, RLS, auth hook.
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

-- ── fixtures (as postgres) ──
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'nick@example.com'),
  ('22222222-2222-2222-2222-222222222222', 'other@example.com');

select is((select count(*)::int from public.entities where user_id = '11111111-1111-1111-1111-111111111111'),
          6, 'new user gets the 6 seeded entities');
select is((select kind::text from public.entities
           where user_id = '11111111-1111-1111-1111-111111111111' and slug = 'personal'),
          'personal', 'Personal is the personal-kind entity');

-- ── act as user 1 ──
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

-- weeks
select is((public.start_week('2026-11-11')).start_date, '2026-11-09'::date, 'start_week normalizes to Monday');
select is((public.start_week('2026-11-15')).id, (select id from public.weeks where start_date = '2026-11-09'),
          'start_week is idempotent within a week');

-- items: biz1, biz2, biz3 (truda), pers1, pers2 (personal)
insert into public.items (id, entity_id, title, due_date)
select v.id::uuid, (select id from public.entities where slug = v.slug), v.title, v.due::date
from (values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'truda',    'Biz one',   '2026-11-13'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'truda',    'Biz two',   null),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'theorem',  'Biz three', null),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'personal', 'Pers one',  null),
  ('aaaaaaaa-0000-0000-0000-000000000005', 'personal', 'Pers two',  null)
) as v(id, slug, title, due);

select is((select tier::text from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'c', 'default tier is C');
select is((select count(*)::int from public.item_events where kind = 'created'), 5, 'created events logged');

-- tier A only via slots
select throws_ok($$ update public.items set tier = 'a' where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
                 '23514', null, 'cannot set tier A directly');
select throws_ok($$ insert into public.items (entity_id, title, tier)
                    values ((select id from public.entities where slug = 'truda'), 'x', 'a') $$,
                 '23514', null, 'cannot insert straight into tier A');

-- slot kind rules
select is(public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000001', 1::smallint), 1::smallint, 'business item into A1');
select is((select tier::text from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'a', 'slotted item becomes tier A');
select throws_ok($$ select public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000004', 2::smallint) $$,
                 '23514', null, 'personal item rejected from A2');
select throws_ok($$ select public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000002', 3::smallint) $$,
                 '23514', null, 'business item rejected from A3');
select throws_ok($$ insert into public.week_a_slots (week_id, slot, item_id)
                    values (public.latest_week_id(auth.uid()), 4, 'aaaaaaaa-0000-0000-0000-000000000003') $$,
                 '23514', null, 'kind rule also holds for direct slot inserts');

-- auto slot pick
select is(public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000004'), 3::smallint, 'personal item auto-picks A3');
select is(public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000002'), 2::smallint, 'business item auto-picks A2');
select throws_ok($$ select public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000003') $$,
                 '23514', null, 'no free business slot → error');

-- displacement: biz3 into A1 displaces biz1 to B
select is(public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000003', 1::smallint), 1::smallint, 'biz3 takes A1');
select is((select tier::text from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'b', 'displaced item drops to B');
select is((select item_id from public.week_a_slots where slot = 1), 'aaaaaaaa-0000-0000-0000-000000000003'::uuid, 'A1 holds biz3');

-- moving within slots: biz2 A2 → A1 displaces biz3
select is(public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000002', 1::smallint), 1::smallint, 'biz2 moves A2 → A1');
select is((select count(*)::int from public.week_a_slots where item_id = 'aaaaaaaa-0000-0000-0000-000000000002'), 1,
          'moved item occupies exactly one slot');
select is((select tier::text from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'b', 'biz3 displaced to B');

-- clear slot / leave tier A directly
select lives_ok($$ select public.clear_a_slot(3::smallint) $$, 'clear_a_slot runs');
select is((select tier::text from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000004'), 'b', 'clear_a_slot returns item to B');
update public.items set tier = 'c' where id = 'aaaaaaaa-0000-0000-0000-000000000002';
select is((select count(*)::int from public.week_a_slots where item_id = 'aaaaaaaa-0000-0000-0000-000000000002'), 0,
          'leaving tier A frees the slot');

-- entity change can't break slot kind
select lives_ok($$ select public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000003', 1::smallint) $$, 'biz3 back into A1');
select throws_ok($$ update public.items set entity_id = (select id from public.entities where slug = 'personal')
                    where id = 'aaaaaaaa-0000-0000-0000-000000000003' $$,
                 '23514', null, 'A1 item cannot switch to a personal entity');

-- focus areas: max 3, B only
insert into public.focus_areas (week_id, position, name)
select public.latest_week_id(auth.uid()), p, 'Focus ' || p from generate_series(1, 3) p;
select throws_ok($$ insert into public.focus_areas (week_id, position, name)
                    values (public.latest_week_id(auth.uid()), 4, 'Fourth') $$,
                 '23514', null, 'fourth focus area rejected');
select throws_ok($$ insert into public.focus_areas (week_id, position, name)
                    values (public.latest_week_id(auth.uid()), 1, 'Dup') $$,
                 '23505', null, 'focus position unique per week');
update public.items set focus_area_id = (select id from public.focus_areas where position = 1)
where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select isnt((select focus_area_id from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null, 'B item takes a focus area');
update public.items set tier = 'c' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select focus_area_id from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000001'), null,
          'leaving B clears focus area');

-- moves
update public.items set due_date = '2026-11-14' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
update public.items set due_date = '2026-11-12' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
update public.items set due_date = '2026-11-20' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select move_count from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 2,
          'only later due dates count as moves');
select is((select count(*)::int from public.item_events
           where item_id = 'aaaaaaaa-0000-0000-0000-000000000001' and kind = 'due_moved'), 2, 'due_moved events logged');

-- completion
update public.items set status = 'done' where id = 'aaaaaaaa-0000-0000-0000-000000000005';
select isnt((select completed_at from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000005'), null, 'done sets completed_at');

-- carry-over: A1 = biz3 (open), A3 = pers2 (done) → only biz3 carries
update public.items set status = 'open' where id = 'aaaaaaaa-0000-0000-0000-000000000005';
select lives_ok($$ select public.assign_a_slot('aaaaaaaa-0000-0000-0000-000000000005', 3::smallint) $$, 'pers2 into A3');
update public.items set status = 'done' where id = 'aaaaaaaa-0000-0000-0000-000000000005';
select lives_ok($$ select public.start_week('2026-11-16') $$, 'next week starts');
select results_eq(
  $$ select slot::int, item_id from public.week_a_slots
     where week_id = (select id from public.weeks where start_date = '2026-11-16') order by slot $$,
  $$ values (1, 'aaaaaaaa-0000-0000-0000-000000000003'::uuid) $$,
  'start_week carries only open A items forward');
select is((select count(*)::int from public.week_a_slots
           where week_id = (select id from public.weeks where start_date = '2026-11-09')), 2,
          'previous week keeps its A record');

-- audit log is read-only for clients
select throws_ok($$ insert into public.item_events (user_id, item_id, kind)
                    values (auth.uid(), 'aaaaaaaa-0000-0000-0000-000000000001', 'created') $$,
                 '42501', null, 'clients cannot write item_events');

-- ── act as user 2: RLS ──
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select is((select count(*)::int from public.items), 0, 'other user sees no items');
select is((select count(*)::int from public.entities), 6, 'other user sees only their own 6 entities');
update public.items set title = 'hacked' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select throws_ok($$ insert into public.items (entity_id, title, user_id)
                    values ((select id from public.entities e where e.slug = 'truda'), 'sneaky',
                            '11111111-1111-1111-1111-111111111111') $$,
                 '42501', null, 'cannot insert rows for another user');

-- ── back to postgres: verify + auth hook ──
reset role;
select is((select title from public.items where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'Biz one',
          'other user''s update touched nothing');
insert into public.allowed_emails (email) values ('allowed@example.com') on conflict do nothing;
select is(public.hook_before_user_created('{"user":{"email":"Allowed@Example.com"}}'), '{}'::jsonb,
          'hook allows allowlisted email (case-insensitive)');
select is((public.hook_before_user_created('{"user":{"email":"stranger@example.com"}}') -> 'error' ->> 'http_code'),
          '403', 'hook rejects other emails');

select * from finish();
rollback;
