-- Command Center — Phase 1 core schema.
-- Entities, weeks, focus areas, items, A slots, item audit log.
-- Invariants live here (constraints + triggers) so every writer — app, RPC, future MCP server — obeys them.

-- ───────────────────────── types ─────────────────────────
create type public.entity_kind as enum ('business', 'personal');
create type public.item_tier   as enum ('a', 'b', 'c');
create type public.item_status as enum ('open', 'done', 'dropped');

-- ───────────────────────── allowlist (auth hook) ─────────────────────────
create table public.allowed_emails (
  email text primary key check (email = lower(email))
);
alter table public.allowed_emails enable row level security;
-- Only the auth hook (supabase_auth_admin) and the service role read it.
create policy auth_admin_read on public.allowed_emails for select to supabase_auth_admin using (true);

-- Supabase "before user created" hook. Wired up in config.toml in build step 4.
create function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.allowed_emails
    where email = lower(event -> 'user' ->> 'email')
  ) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object(
    'error', jsonb_build_object('http_code', 403, 'message', 'This account is not allowed to sign in.')
  );
end;
$$;
grant usage on schema public to supabase_auth_admin;
grant select on public.allowed_emails to supabase_auth_admin;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;

-- ───────────────────────── tables ─────────────────────────
create table public.entities (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slug        text not null check (slug ~ '^[a-z0-9-]+$'),
  name        text not null check (length(trim(name)) > 0),
  kind        public.entity_kind not null,
  color       text not null default '#888888',
  sort        int  not null default 0,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, slug),
  unique (id, user_id)
);

create table public.weeks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  start_date date not null check (extract(isodow from start_date) = 1), -- Monday
  created_at timestamptz not null default now(),
  unique (user_id, start_date),
  unique (id, user_id)
);

create table public.focus_areas (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid(),
  week_id    uuid not null,
  position   smallint not null check (position between 1 and 3), -- max 3 per week
  name       text not null check (length(trim(name)) > 0),
  entity_id  uuid,
  created_at timestamptz not null default now(),
  unique (week_id, position),
  unique (id, user_id),
  foreign key (week_id, user_id)   references public.weeks (id, user_id) on delete cascade,
  foreign key (entity_id, user_id) references public.entities (id, user_id) on delete set null (entity_id)
);

create table public.items (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid(),
  entity_id     uuid not null,
  title         text not null check (length(trim(title)) > 0),
  detail        text,
  notes         text,
  tier          public.item_tier   not null default 'c',
  focus_area_id uuid,
  due_date      date,
  status        public.item_status not null default 'open',
  sort_key      text collate "C" not null default 'a0', -- fractional index; ties broken by created_at
  move_count    int  not null default 0 check (move_count >= 0),
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, user_id),
  check (focus_area_id is null or tier = 'b'),
  foreign key (entity_id, user_id)     references public.entities (id, user_id),
  foreign key (focus_area_id, user_id) references public.focus_areas (id, user_id) on delete set null (focus_area_id)
);
create index items_board_idx  on public.items (user_id, status, tier, sort_key);
create index items_entity_idx on public.items (entity_id);
create index items_focus_idx  on public.items (focus_area_id) where focus_area_id is not null;

create table public.week_a_slots (
  week_id    uuid not null,
  slot       smallint not null check (slot between 1 and 4), -- 1–2 business, 3–4 personal
  item_id    uuid not null,
  user_id    uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (week_id, slot),
  unique (week_id, item_id),
  foreign key (week_id, user_id) references public.weeks (id, user_id) on delete cascade,
  foreign key (item_id, user_id) references public.items (id, user_id) on delete cascade
);
create index week_a_slots_item_idx on public.week_a_slots (item_id);

create table public.item_events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null,
  item_id    uuid not null,
  kind       text not null check (kind in (
               'created', 'due_moved', 'due_changed', 'tier_changed',
               'entity_changed', 'status_changed', 'focus_changed')),
  from_value jsonb,
  to_value   jsonb,
  at         timestamptz not null default now(),
  foreign key (item_id, user_id) references public.items (id, user_id) on delete cascade
);
create index item_events_item_idx on public.item_events (item_id, at);

-- ───────────────────────── RLS ─────────────────────────
alter table public.entities     enable row level security;
alter table public.weeks        enable row level security;
alter table public.focus_areas  enable row level security;
alter table public.items        enable row level security;
alter table public.week_a_slots enable row level security;
alter table public.item_events  enable row level security;

create policy own_rows on public.entities     for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.weeks        for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.focus_areas  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.items        for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_rows on public.week_a_slots for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Audit log is read-only for clients; rows are written by a security-definer trigger.
create policy own_rows_read on public.item_events for select to authenticated using (user_id = (select auth.uid()));

-- ───────────────────────── helpers ─────────────────────────
-- The user's most recent week = the "current" week for slot ↔ tier syncing.
create function public.latest_week_id(p_user uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select id from public.weeks where user_id = p_user order by start_date desc limit 1;
$$;

create function public.assert_slot_kind(p_slot smallint, p_entity uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_kind     public.entity_kind;
  v_expected public.entity_kind := case when p_slot <= 2 then 'business' else 'personal' end;
begin
  select kind into v_kind from public.entities where id = p_entity;
  if v_kind is distinct from v_expected then
    raise exception 'A% is a % slot; this item''s entity is %', p_slot, v_expected, v_kind
      using errcode = 'check_violation';
  end if;
end;
$$;

-- ───────────────────────── items triggers ─────────────────────────
create function public.items_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_slot smallint;
begin
  -- Focus areas only apply to tier B.
  if new.tier <> 'b' then
    new.focus_area_id := null;
  end if;

  -- Tier A is only entered through an A slot (assign_a_slot / week_a_slots insert).
  if new.tier = 'a'
     and (tg_op = 'INSERT' or old.tier <> 'a')
     and coalesce(current_setting('cc.slot_sync', true), '') <> 'on' then
    raise exception 'Items enter tier A through an A slot — use assign_a_slot()'
      using errcode = 'check_violation';
  end if;

  -- Completion timestamp.
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_at := null;
  end if;

  if tg_op = 'UPDATE' then
    -- Moves: pushing a due date later counts.
    if old.due_date is not null and new.due_date is not null and new.due_date > old.due_date then
      new.move_count := old.move_count + 1;
    end if;

    -- An item sitting in a current-week A slot can't switch to an entity of the wrong kind.
    if new.entity_id <> old.entity_id and new.tier = 'a' then
      select slot into v_slot from public.week_a_slots
      where item_id = new.id and week_id = public.latest_week_id(new.user_id);
      if v_slot is not null then
        perform public.assert_slot_kind(v_slot, new.entity_id);
      end if;
    end if;

    new.updated_at := now();
  end if;

  return new;
end;
$$;

create trigger items_before_write
before insert or update on public.items
for each row execute function public.items_before_write();

-- Leaving tier A frees the item's slot in the current week (past weeks keep their record).
create function public.items_after_tier_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.tier = 'a' and new.tier <> 'a' then
    delete from public.week_a_slots
    where item_id = new.id and week_id = public.latest_week_id(new.user_id);
  end if;
  return null;
end;
$$;

create trigger items_after_tier_change
after update of tier on public.items
for each row execute function public.items_after_tier_change();

-- Audit log.
create function public.items_log_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.item_events (user_id, item_id, kind, to_value)
    values (new.user_id, new.id, 'created',
            jsonb_build_object('tier', new.tier, 'entity_id', new.entity_id, 'due_date', new.due_date));
    return null;
  end if;

  if new.due_date is distinct from old.due_date then
    insert into public.item_events (user_id, item_id, kind, from_value, to_value)
    values (new.user_id, new.id,
            case when old.due_date is not null and new.due_date > old.due_date then 'due_moved' else 'due_changed' end,
            to_jsonb(old.due_date), to_jsonb(new.due_date));
  end if;
  if new.tier is distinct from old.tier then
    insert into public.item_events (user_id, item_id, kind, from_value, to_value)
    values (new.user_id, new.id, 'tier_changed', to_jsonb(old.tier), to_jsonb(new.tier));
  end if;
  if new.entity_id is distinct from old.entity_id then
    insert into public.item_events (user_id, item_id, kind, from_value, to_value)
    values (new.user_id, new.id, 'entity_changed', to_jsonb(old.entity_id), to_jsonb(new.entity_id));
  end if;
  if new.status is distinct from old.status then
    insert into public.item_events (user_id, item_id, kind, from_value, to_value)
    values (new.user_id, new.id, 'status_changed', to_jsonb(old.status), to_jsonb(new.status));
  end if;
  if new.focus_area_id is distinct from old.focus_area_id then
    insert into public.item_events (user_id, item_id, kind, from_value, to_value)
    values (new.user_id, new.id, 'focus_changed', to_jsonb(old.focus_area_id), to_jsonb(new.focus_area_id));
  end if;
  return null;
end;
$$;
revoke execute on function public.items_log_events() from public, anon, authenticated;

create trigger items_log_events
after insert or update on public.items
for each row execute function public.items_log_events();

-- ───────────────────────── A slot triggers ─────────────────────────
create function public.week_a_slots_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_entity uuid;
begin
  select entity_id into v_entity from public.items where id = new.item_id;
  perform public.assert_slot_kind(new.slot, v_entity);
  return new;
end;
$$;

create trigger week_a_slots_before_write
before insert or update on public.week_a_slots
for each row execute function public.week_a_slots_before_write();

-- Keep items.tier in sync with current-week slots.
create function public.week_a_slots_sync_tier()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    -- The old item left a current-week slot and isn't in another one → back to B.
    if old.week_id = public.latest_week_id(old.user_id)
       and not exists (select 1 from public.week_a_slots
                       where week_id = old.week_id and item_id = old.item_id) then
      update public.items set tier = 'b' where id = old.item_id and tier = 'a';
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    perform set_config('cc.slot_sync', 'on', true);
    update public.items set tier = 'a' where id = new.item_id and tier <> 'a';
    perform set_config('cc.slot_sync', 'off', true);
  end if;

  return null;
end;
$$;

create trigger week_a_slots_sync_tier
after insert or update or delete on public.week_a_slots
for each row execute function public.week_a_slots_sync_tier();

-- ───────────────────────── RPCs ─────────────────────────
-- Create (idempotently) the week containing p_date. When it's a new latest week,
-- carry the previous week's open A items into the same slots.
create function public.start_week(p_date date default current_date)
returns public.weeks
language plpgsql
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_start  date := date_trunc('week', p_date)::date;
  v_prev   public.weeks;
  v_week   public.weeks;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_week from public.weeks where user_id = v_user and start_date = v_start;
  if found then
    return v_week;
  end if;

  select * into v_prev from public.weeks
  where user_id = v_user and start_date < v_start
  order by start_date desc limit 1;

  insert into public.weeks (user_id, start_date) values (v_user, v_start)
  returning * into v_week;

  if v_prev.id is not null and v_week.id = public.latest_week_id(v_user) then
    insert into public.week_a_slots (week_id, slot, item_id, user_id)
    select v_week.id, s.slot, s.item_id, v_user
    from public.week_a_slots s
    join public.items i on i.id = s.item_id
    where s.week_id = v_prev.id and i.status = 'open';
  end if;

  return v_week;
end;
$$;

-- Put an item into an A slot of a week (default: the current/latest week).
-- p_slot null → first free slot of the right kind. An occupant is displaced to tier B;
-- if the item already sits in another slot that week, it moves.
create function public.assign_a_slot(p_item uuid, p_slot smallint default null, p_week uuid default null)
returns smallint
language plpgsql
set search_path = ''
as $$
declare
  v_user     uuid := auth.uid();
  v_week     uuid := coalesce(p_week, public.latest_week_id(v_user));
  v_kind     public.entity_kind;
  v_slot     smallint := p_slot;
  v_current  smallint;
  v_occupant uuid;
begin
  if v_week is null then
    v_week := (public.start_week(current_date)).id;
  end if;

  select e.kind into v_kind
  from public.items i join public.entities e on e.id = i.entity_id
  where i.id = p_item;
  if not found then
    raise exception 'Item not found' using errcode = 'no_data_found';
  end if;

  select slot into v_current from public.week_a_slots where week_id = v_week and item_id = p_item;

  if v_slot is null then
    if v_current is not null then
      return v_current;
    end if;
    select s into v_slot
    from generate_series(case when v_kind = 'business' then 1 else 3 end,
                         case when v_kind = 'business' then 2 else 4 end) s
    where not exists (select 1 from public.week_a_slots where week_id = v_week and slot = s)
    order by s limit 1;
    if v_slot is null then
      raise exception 'No free % A slot this week', v_kind using errcode = 'check_violation';
    end if;
  end if;

  if v_current = v_slot then
    return v_slot;
  end if;

  select item_id into v_occupant from public.week_a_slots where week_id = v_week and slot = v_slot;
  if v_occupant is not null then
    delete from public.week_a_slots where week_id = v_week and slot = v_slot; -- occupant → B
  end if;

  if v_current is not null then
    update public.week_a_slots set slot = v_slot where week_id = v_week and item_id = p_item;
  else
    insert into public.week_a_slots (week_id, slot, item_id, user_id) values (v_week, v_slot, p_item, v_user);
  end if;

  return v_slot;
end;
$$;

-- Empty a slot; its item returns to tier B.
create function public.clear_a_slot(p_slot smallint, p_week uuid default null)
returns void
language sql
set search_path = ''
as $$
  delete from public.week_a_slots
  where week_id = coalesce(p_week, public.latest_week_id(auth.uid())) and slot = p_slot;
$$;

-- ───────────────────────── new-user bootstrap ─────────────────────────
create function public.seed_user_entities()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.entities (user_id, slug, name, kind, color, sort) values
    (new.id, 'truda',    'Truda',              'business', '#6366F1', 1),
    (new.id, 'theorem',  'Theorem Industrial', 'business', '#0EA5E9', 2),
    (new.id, 'arena',    'The Arena Project',  'business', '#F59E0B', 3),
    (new.id, 'hd',       'HD Ventures',        'business', '#10B981', 4),
    (new.id, 'personal', 'Personal',           'personal', '#EC4899', 5),
    (new.id, 'paintjet', 'PaintJet',           'business', '#94A3B8', 6);
  return new;
end;
$$;
revoke execute on function public.seed_user_entities() from public, anon, authenticated;

create trigger on_auth_user_created_seed_entities
after insert on auth.users
for each row execute function public.seed_user_entities();

-- Realtime for cross-device sync.
alter publication supabase_realtime add table public.items, public.week_a_slots, public.focus_areas, public.weeks;
