// Posts approved Who Did You Help? outbox rows to a Facebook Page.
// Does nothing unless wdyh.settings.fb_autopost_enabled is true.
// Approved rows stay queued (status approved) until that switch is on.
// Secrets, set in Supabase and never in the website: FB_PAGE_ID, FB_PAGE_TOKEN.
// Invoke with the service-role key from a schedule. Browser users are rejected.
// Meta no longer lets apps post to Groups. This targets a Page.

import { createClient } from "jsr:@supabase/supabase-js@2";

const GRAPH_VERSION = "v21.0";
const MAX_ATTEMPTS = 3;

type OutboxRow = {
  id: string;
  payload: { message?: string };
  attempts: number;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function jwtRole(req: Request): string {
  const header = req.headers.get("Authorization") || "";
  const token = header.replace(/^Bearer\s+/i, "");
  const part = token.split(".")[1] || "";
  if (!part) return "";
  try {
    const padded = part.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((part.length + 3) % 4);
    const payload = JSON.parse(atob(padded));
    return String(payload.role || "");
  } catch (_err) {
    return "";
  }
}

function clean(text: string, secret: string): string {
  const redacted = secret ? text.split(secret).join("[redacted]") : text;
  return redacted.slice(0, 300);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST" && req.method !== "GET") {
    return json({ ok: false, error: "Use GET or POST." }, 405);
  }
  if (jwtRole(req) !== "service_role") {
    return json({ ok: false, error: "This function is for a server schedule, not the website." }, 403);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey) {
    return json({ ok: false, error: "Missing Supabase service credentials." }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    db: { schema: "wdyh" },
  });

  const setting = await supabase.from("settings").select("value").eq("key", "fb_autopost_enabled").maybeSingle();
  const enabled = setting.data && setting.data.value === true;
  if (!enabled) {
    return json({
      ok: true,
      posted: 0,
      leftQueued: true,
      reason: "wdyh.settings fb_autopost_enabled is not true. Approved items were left unposted.",
    });
  }

  const pageId = (Deno.env.get("FB_PAGE_ID") || "").trim();
  const pageToken = Deno.env.get("FB_PAGE_TOKEN") || "";
  if (!pageId || !pageToken) {
    return json({ ok: false, error: "Missing Facebook Page id or token." }, 500);
  }

  const queued = await supabase
    .from("outbox")
    .select("id, payload, attempts")
    .eq("channel", "facebook")
    .eq("status", "approved")
    .order("created_at", { ascending: true })
    .limit(5);

  if (queued.error) return json({ ok: false, error: "Could not read the outbox." }, 500);

  const rows = (queued.data || []) as OutboxRow[];
  let posted = 0;
  let failed = 0;

  for (const row of rows) {
    const message = String((row.payload && row.payload.message) || "").trim();
    if (!message) {
      failed += 1;
      await supabase.from("outbox").update({
        status: "error",
        attempts: (row.attempts || 0) + 1,
        last_error: "Missing message.",
      }).eq("id", row.id);
      continue;
    }

    const body = new URLSearchParams();
    body.set("message", message);
    body.set("access_token", pageToken);

    let responseText = "";
    let responseOk = false;
    try {
      const response = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(pageId)}/feed`,
        { method: "POST", body },
      );
      responseText = await response.text();
      responseOk = response.ok;
    } catch (_err) {
      responseText = "Network error talking to Facebook.";
    }

    if (responseOk) {
      posted += 1;
      await supabase.from("outbox").update({
        status: "posted",
        posted_at: new Date().toISOString(),
        last_error: null,
        attempts: (row.attempts || 0) + 1,
      }).eq("id", row.id);
    } else {
      failed += 1;
      const attempts = (row.attempts || 0) + 1;
      await supabase.from("outbox").update({
        status: attempts >= MAX_ATTEMPTS ? "error" : "approved",
        attempts,
        last_error: clean(responseText || "Facebook rejected the post.", pageToken),
      }).eq("id", row.id);
    }
  }

  return json({ ok: true, posted, failed, examined: rows.length });
});
