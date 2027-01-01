// Lives in the Booking App Supabase project. Returns the meetup RSVPs to the LightHouse owner only.
// The caller sends their LightHouse (MindVault) sign-in token; MindVault itself says whether it is the owner.
// Deploy with JWT verification off: the token belongs to another project, so it is checked below.
import { createClient } from "npm:@supabase/supabase-js@2";

const HUB_URL = "https://ruzjwnacqewwupohlhmq.supabase.co";
const HUB_KEY = "sb_publishable_rPW5sFIsVbE5cbed4PGh2g_H9tvB_LD"; // publishable, already public in index.html

const cors = { "Access-Control-Allow-Origin": "https://maanndoza-png.github.io", "Access-Control-Allow-Headers": "authorization", "Access-Control-Allow-Methods": "GET, OPTIONS" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ error: "method" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return json({ error: "Sign in first." }, 401);
  try {
    const r = await fetch(`${HUB_URL}/rest/v1/rpc/is_app_admin`, {
      method: "POST", headers: { apikey: HUB_KEY, Authorization: auth, "Content-Type": "application/json" }, body: "{}",
    });
    if (!r.ok || (await r.json()) !== true) return json({ error: "This account is not the owner." }, 403);

    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data, error } = await db.from("meetup_rsvps")
      .select("created_at, event, ref, full_name, email, mobile, business, status").order("created_at", { ascending: false }).limit(1000);
    if (error) throw error;
    return json({ rsvps: data });
  } catch (e) { console.error(e); return json({ error: "Could not load the RSVPs." }, 500); }
});
