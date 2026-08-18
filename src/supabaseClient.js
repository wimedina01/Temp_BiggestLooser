import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) {
  // Surfaces early if Netlify env vars weren't set at build time.
  console.warn(
    "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. " +
      "Set them in your .env (local) and in Netlify site settings."
  );
}

export const supabase = createClient(url || "http://localhost", key || "anon", {
  auth: { persistSession: false }, // we use our own PIN/token flow, not Supabase Auth
});
