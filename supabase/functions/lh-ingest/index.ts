// Receives one signed event from an app: POST .../lh-ingest?app=<app id>
// Header X-Signature: sha256=<hex HMAC-SHA256 of the raw body, using that app's secret>.
// Deploy with JWT verification OFF; the signature is the check.
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const enc = new TextEncoder();
const reply = (status: number, message: string) => new Response(message, { status });

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, "POST only");
  const app = new URL(req.url).searchParams.get("app") ?? "";
  const body = await req.text();
  if (body.length > 20_000) return reply(413, "too large");
  const hex = /^sha256=([0-9a-f]{64})$/.exec(req.headers.get("x-signature") ?? "")?.[1];
  if (!hex) return reply(401, "bad signature");

  const { data: row, error } = await db.from("lh_apps").select("secret").eq("id", app).maybeSingle();
  if (error) return reply(500, "try again");
  if (!row?.secret) return reply(401, "bad signature");

  const key = await crypto.subtle.importKey("raw", enc.encode(row.secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const sig = Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
  if (!await crypto.subtle.verify("HMAC", key, sig, enc.encode(body))) return reply(401, "bad signature");

  let event;
  try { event = JSON.parse(body); } catch { return reply(400, "not JSON"); }
  const res = await db.rpc("lh_ingest", { app, event });
  if (res.error) return reply(422, res.error.message);
  return reply(200, res.data);
});
