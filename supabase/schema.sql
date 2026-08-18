-- ============================================================================
-- SHRED — BMI biggest-loser challenge
-- Supabase / Postgres schema  (v2: PIN-only login + avatars)
--
-- Run this once in the Supabase SQL editor (Dashboard -> SQL -> New query).
-- Safe to re-run; it upgrades a v1 install in place.
--
-- Security model:
--   * Tables have RLS enabled with NO policies -> the public "anon" role has no
--     direct access. Everything goes through the SECURITY DEFINER RPCs below.
--   * PINs are bcrypt-hashed (pgcrypto). The plaintext PIN is never stored or
--     returned, and PINs are unique so a PIN alone identifies one player.
--   * Login/register hand back a rotating session token; the browser stores only
--     that token, never the PIN.
--   * Avatars are small base64 JPEGs stored on the player row (no bucket needed).
-- ============================================================================

-- Supabase installs extensions into the "extensions" schema, so every
-- SECURITY DEFINER function below sets search_path = public, extensions;
-- otherwise crypt()/gen_salt() are invisible inside them.
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists players (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,                   -- display name (not unique)
  pin_hash      text not null,                   -- bcrypt hash, never returned
  avatar        text,                            -- small base64 JPEG data URL, or null
  session_token uuid,                            -- rotates on each login
  created_at    timestamptz not null default now()
);

-- Upgrade path from v1 (adds avatar, drops the old unique handle if present).
alter table players add column if not exists avatar text;
alter table players drop column if exists handle;

create table if not exists entries (
  id         uuid primary key default gen_random_uuid(),
  player_id  uuid not null references players(id) on delete cascade,
  entry_date date not null,
  weight     numeric(6,1) not null check (weight > 0),
  bmi        numeric(5,1) not null check (bmi > 0 and bmi < 100),
  created_at timestamptz not null default now(),
  unique (player_id, entry_date)                 -- one weigh-in per day per player
);

create index if not exists idx_players_token on players(session_token);
create index if not exists idx_entries_player on entries(player_id, entry_date);

alter table players enable row level security;
alter table entries enable row level security;

-- ---------------------------------------------------------------------------
-- Drop v1 function signatures that changed, so we can recreate cleanly
-- ---------------------------------------------------------------------------
drop function if exists register_player(text, text);
drop function if exists login_player(text, text);

-- ---------------------------------------------------------------------------
-- Internal helper (not granted to anon)
-- ---------------------------------------------------------------------------
create or replace function _player_from_token(p_token uuid)
returns uuid language sql security definer set search_path = public, extensions stable as $$
  select id from players where session_token = p_token;
$$;

-- ---------------------------------------------------------------------------
-- Auth: register (unique PIN) + login by PIN only
-- ---------------------------------------------------------------------------
create or replace function register_player(p_name text, p_pin text, p_avatar text)
returns table (id uuid, name text, token uuid, avatar text)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_token uuid := gen_random_uuid();
  v_id    uuid;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then
    raise exception 'Name needs at least 2 characters';
  end if;
  if p_pin !~ '^\d{4}$' then
    raise exception 'PIN must be exactly 4 digits';
  end if;
  -- PIN must be unique so a PIN alone can log in.
  if exists (
    select 1 from players
    where players.pin_hash like '$2%'
      and players.pin_hash = crypt(p_pin, players.pin_hash)
  ) then
    raise exception 'That PIN is taken - pick another';
  end if;

  insert into players (name, pin_hash, avatar, session_token)
  values (trim(p_name), crypt(p_pin, gen_salt('bf')), p_avatar, v_token)
  returning players.id into v_id;

  return query select v_id, trim(p_name), v_token, p_avatar;
end;
$$;

create or replace function login_by_pin(p_pin text)
returns table (id uuid, name text, token uuid, avatar text)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_player players%rowtype;
  v_token  uuid := gen_random_uuid();
begin
  if p_pin !~ '^\d{4}$' then
    raise exception 'PIN must be exactly 4 digits';
  end if;

  select * into v_player
  from players
  where players.pin_hash like '$2%'
    and players.pin_hash = crypt(p_pin, players.pin_hash)
  limit 1;

  if not found then
    raise exception 'No account with that PIN';
  end if;

  update players set session_token = v_token where players.id = v_player.id;
  return query select v_player.id, v_player.name, v_token, v_player.avatar;
end;
$$;

create or replace function set_avatar(p_token uuid, p_avatar text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_pid uuid;
begin
  v_pid := _player_from_token(p_token);
  if v_pid is null then raise exception 'Not signed in'; end if;
  update players set avatar = p_avatar where id = v_pid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Entries
-- ---------------------------------------------------------------------------
create or replace function add_entry(p_token uuid, p_date date, p_weight numeric, p_bmi numeric)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_pid uuid;
begin
  v_pid := _player_from_token(p_token);
  if v_pid is null then raise exception 'Not signed in'; end if;

  insert into entries (player_id, entry_date, weight, bmi)
  values (v_pid, p_date, round(p_weight, 1), round(p_bmi, 1))
  on conflict (player_id, entry_date)
  do update set weight = excluded.weight, bmi = excluded.bmi;
end;
$$;

create or replace function delete_entry(p_token uuid, p_entry_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_pid uuid;
begin
  v_pid := _player_from_token(p_token);
  if v_pid is null then raise exception 'Not signed in'; end if;
  delete from entries where id = p_entry_id and player_id = v_pid;
end;
$$;

create or replace function my_entries(p_token uuid)
returns table (id uuid, entry_date date, weight numeric, bmi numeric)
language plpgsql security definer set search_path = public, extensions as $$
declare v_pid uuid;
begin
  v_pid := _player_from_token(p_token);
  if v_pid is null then raise exception 'Not signed in'; end if;
  return query
    select e.id, e.entry_date, e.weight, e.bmi
    from entries e where e.player_id = v_pid
    order by e.entry_date;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public reads (name + avatar + BMI only; weight stays private)
-- ---------------------------------------------------------------------------
create or replace function leaderboard()
returns table (
  player_id uuid, name text,
  start_bmi numeric, current_bmi numeric, bmi_drop numeric,
  entry_count int, latest_date date
)
language sql security definer set search_path = public, extensions stable as $$
  with agg as (
    select
      e.player_id,
      (array_agg(e.bmi order by e.entry_date))[1]        as start_bmi,
      (array_agg(e.bmi order by e.entry_date desc))[1]   as current_bmi,
      count(*)::int                                       as entry_count,
      max(e.entry_date)                                   as latest_date
    from entries e
    group by e.player_id
  )
  select p.id, p.name,
         a.start_bmi, a.current_bmi,
         round(a.start_bmi - a.current_bmi, 1) as bmi_drop,
         a.entry_count, a.latest_date
  from agg a join players p on p.id = a.player_id
  order by bmi_drop desc, a.entry_count desc, p.name;
$$;

create or replace function roster()
returns table (player_id uuid, name text, avatar text)
language sql security definer set search_path = public, extensions stable as $$
  select id, name, avatar from players order by name;
$$;

create or replace function public_trends()
returns table (name text, entry_date date, bmi numeric)
language sql security definer set search_path = public, extensions stable as $$
  select p.name, e.entry_date, e.bmi
  from entries e join players p on p.id = e.player_id
  order by e.entry_date;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
grant execute on function register_player(text, text, text)       to anon, authenticated;
grant execute on function login_by_pin(text)                      to anon, authenticated;
grant execute on function set_avatar(uuid, text)                  to anon, authenticated;
grant execute on function add_entry(uuid, date, numeric, numeric) to anon, authenticated;
grant execute on function delete_entry(uuid, uuid)                to anon, authenticated;
grant execute on function my_entries(uuid)                        to anon, authenticated;
grant execute on function leaderboard()                           to anon, authenticated;
grant execute on function roster()                                to anon, authenticated;
grant execute on function public_trends()                         to anon, authenticated;
