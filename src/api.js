import { supabase } from "./supabaseClient";

// Postgres/PostgREST can return numeric as string; coerce so charts + math work.
const num = (v) => (v === null || v === undefined ? null : Number(v));

function clean(message) {
  return (message || "Something went wrong").replace(/^.*?:\s*/, "");
}

// Postgres/PostgREST errors that mean "the database was never set up correctly"
// rather than "the player did something wrong". These would otherwise surface as
// raw SQL noise, so map them to an instruction the user can act on.
const SETUP_HINT =
  "Database setup is incomplete. Run supabase/fix-pin-login.sql in the " +
  "Supabase SQL editor, then try again.";
const SCHEMA_HINT =
  "Database setup is incomplete. Run supabase/schema.sql in the " +
  "Supabase SQL editor, then try again.";

function setupProblem(error) {
  const message = error.message || "";
  // 42883 = undefined function. When it names crypt/gen_salt, pgcrypto is
  // installed but not on the PIN functions' search_path.
  if (error.code === "42883" && /\b(crypt|gen_salt)\b/.test(message)) return SETUP_HINT;
  // The PIN functions themselves are missing, or the tables are.
  if (error.code === "PGRST202" || error.code === "42P01" || error.code === "42883") {
    return SCHEMA_HINT;
  }
  return null;
}

async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    const hint = setupProblem(error);
    // Keep the underlying cause in the console for whoever runs the fix.
    if (hint) console.error(`Supabase RPC ${fn} failed:`, error);
    throw new Error(hint || clean(error.message));
  }
  return data;
}

/* ------------------------------- auth ------------------------------------- */

export async function register(name, pin, avatar) {
  const rows = await rpc("register_player", { p_name: name, p_pin: pin, p_avatar: avatar || null });
  return rows[0]; // { id, name, token, avatar }
}

export async function loginByPin(pin) {
  const rows = await rpc("login_by_pin", { p_pin: pin });
  return rows[0]; // { id, name, token, avatar }
}

export async function setAvatar(token, avatar) {
  await rpc("set_avatar", { p_token: token, p_avatar: avatar || null });
}

/* ------------------------------ entries ----------------------------------- */

export async function addEntry(token, date, weight, bmi) {
  await rpc("add_entry", {
    p_token: token, p_date: date, p_weight: Number(weight), p_bmi: Number(bmi),
  });
}

export async function deleteEntry(token, entryId) {
  await rpc("delete_entry", { p_token: token, p_entry_id: entryId });
}

export async function myEntries(token) {
  const rows = await rpc("my_entries", { p_token: token });
  return rows.map((r) => ({ id: r.id, date: r.entry_date, weight: num(r.weight), bmi: num(r.bmi) }));
}

/* --------------------------- public reads --------------------------------- */

export async function getLeaderboard() {
  const rows = await rpc("leaderboard");
  return rows.map((r) => ({
    id: r.player_id, name: r.name,
    startBmi: num(r.start_bmi), currentBmi: num(r.current_bmi), drop: num(r.bmi_drop),
    count: r.entry_count, latestDate: r.latest_date,
  }));
}

export async function getRoster() {
  const rows = await rpc("roster");
  return rows.map((r) => ({ id: r.player_id, name: r.name, avatar: r.avatar || null }));
}

export async function getPublicTrends() {
  const rows = await rpc("public_trends");
  return rows.map((r) => ({ name: r.name, date: r.entry_date, bmi: num(r.bmi) }));
}
