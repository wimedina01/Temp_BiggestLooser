-- ============================================================================
-- SHRED — repair script for PIN register / login
--
-- Symptom this fixes:
--   Logging in or registering fails, and the browser console / network tab
--   shows a Postgres error like:
--       code 42883 — function crypt(text, text) does not exist
--       code 42883 — function gen_salt(text) does not exist
--
-- Cause:
--   PIN hashing needs the pgcrypto extension. On Supabase, extensions are
--   installed into the "extensions" schema, but register_player() and
--   login_by_pin() were created with `set search_path = public`. Inside a
--   SECURITY DEFINER function that search_path is authoritative, so crypt()
--   and gen_salt() were invisible even though pgcrypto was installed.
--
-- What this does:
--   1. Makes sure pgcrypto is installed.
--   2. Recreates the two PIN functions with `search_path = public, extensions`
--      so the crypto functions resolve wherever pgcrypto happens to live.
--   3. Re-applies the execute grants.
--   4. Prints a self-check row at the end.
--
-- How to run:
--   Supabase Dashboard -> SQL Editor -> New query -> paste this whole file
--   -> Run. Safe to re-run. No player data or weigh-ins are touched.
-- ============================================================================

-- 1. pgcrypto -----------------------------------------------------------------
-- No-op if it is already installed (in either public or extensions).
create extension if not exists pgcrypto;

-- 2. Recreate the PIN functions with a search_path that can see pgcrypto ------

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
  -- The like '$2%' guard skips any row whose hash predates bcrypt, which would
  -- otherwise make crypt() raise "invalid salt" and mask the real result.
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

-- 3. Grants -------------------------------------------------------------------
grant execute on function register_player(text, text, text) to anon, authenticated;
grant execute on function login_by_pin(text)                to anon, authenticated;

-- 4. Self-check ---------------------------------------------------------------
-- Expect: crypt_visible = true, and one row per function.
select
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.proname = 'crypt' and n.nspname in ('public', 'extensions')
  ) as crypt_visible,
  p.proname                            as function_name,
  array_to_string(p.proconfig, ', ')   as search_path_setting
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('register_player', 'login_by_pin')
order by p.proname;
