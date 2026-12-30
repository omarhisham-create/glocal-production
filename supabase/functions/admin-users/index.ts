// Admin-only actions that need the server's secret key:
//   invite  - email an invite link (needs custom SMTP in production)
//   create  - create an account with a temporary password (no email needed);
//             the person is asked to choose their own password at first sign-in
//   remove  - delete a user
// The caller's role is checked against the database on every request.
// No external imports: talks to Supabase's Auth and database APIs directly.
const URL_ = Deno.env.get("SUPABASE_URL")!;
// Prefer the new secret key (SUPABASE_SECRET_KEYS, a JSON dictionary); fall back to the legacy service_role key.
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const k = keys.default ?? Object.values(keys)[0];
    if (typeof k === "string" && k) return k;
  } catch {
    /* fall through */
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const SERVICE_KEY = secretKey();

function serviceHeaders(extra: Record<string, string> = {}) {
  const h: Record<string, string> = { apikey: SERVICE_KEY, "Content-Type": "application/json", ...extra };
  // Legacy service_role keys are JWTs and also go in Authorization; new sb_secret_ keys go in apikey only.
  if (SERVICE_KEY.startsWith("eyJ")) h.Authorization = `Bearer ${SERVICE_KEY}`;
  return h;
}

async function api(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const res = await fetch(`${URL_}${path}`, { ...init, headers: serviceHeaders(init.headers ?? {}) });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const msg = body?.msg ?? body?.message ?? body?.error_description ?? body?.error ?? `HTTP ${res.status}`;
    throw new Error(String(msg));
  }
  return body;
}

async function getCaller(token: string): Promise<string | null> {
  const res = await fetch(`${URL_}/auth/v1/user`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const u = await res.json();
  return u?.id ?? null;
}

async function getRole(id: string): Promise<string | null> {
  const rows = await api(`/rest/v1/profiles?id=eq.${encodeURIComponent(id)}&select=role`);
  return rows?.[0]?.role ?? null;
}

async function setProfile(id: string, fields: Record<string, unknown>) {
  await api(`/rest/v1/profiles?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(fields),
  });
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const ACCESS = ["admin", "edit", "approve", "suggest", "head"];
const PLATFORMS = ["glocal", "glocal_sports", "glocal_plus"];
const FROM_ROLE: Record<string, string> = { admin: "admin", editor: "edit", viewer: "suggest" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    // Who is calling?
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const callerId = token ? await getCaller(token) : null;
    if (!callerId) return json({ error: "Not signed in" }, 401);
    if ((await getRole(callerId)) !== "admin") return json({ error: "Only admins can manage users" }, 403);

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Bad request" }, 400);
    }
    const action = body.action;

    if (action === "invite" || action === "create") {
      const email = String(body.email ?? "").trim().toLowerCase();
      // "who they are": access (+ platform for platform managers) and job title.
      const access = String(body.access ?? FROM_ROLE[String(body.role ?? "viewer")] ?? "");
      const platform = access === "head" ? String(body.platform ?? "") : null;
      const title = String(body.title ?? "").trim().slice(0, 80) || null;
      const fullName = String(body.full_name ?? "").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Invalid email" }, 400);
      if (!ACCESS.includes(access)) return json({ error: "Invalid access" }, 400);
      if (access === "head" && !PLATFORMS.includes(platform ?? "")) return json({ error: "Pick a platform" }, 400);
      const meta = { access, platform, title };

      let userId: string;
      if (action === "invite") {
        const redirect = typeof body.redirect_to === "string" ? `?redirect_to=${encodeURIComponent(body.redirect_to)}` : "";
        const u = await api(`/auth/v1/invite${redirect}`, {
          method: "POST",
          body: JSON.stringify({ email, data: { full_name: fullName } }),
        });
        userId = u.id;
        // Role is stored where users can't edit it.
        await api(`/auth/v1/admin/users/${userId}`, { method: "PUT", body: JSON.stringify({ app_metadata: meta }) });
      } else {
        const password = String(body.password ?? "");
        if (password.length < 8) return json({ error: "Password must be at least 8 characters" }, 400);
        const u = await api(`/auth/v1/admin/users`, {
          method: "POST",
          body: JSON.stringify({ email, password, email_confirm: true, app_metadata: meta, user_metadata: { full_name: fullName, must_set_password: true } }),
        });
        userId = u.id;
      }
      await setProfile(userId, { access, platform, title, ...(fullName ? { full_name: fullName } : {}) });
      return json({ ok: true, id: userId });
    }

    if (action === "remove") {
      const id = String(body.user_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Missing user" }, 400);
      if (id === callerId) return json({ error: "You can't remove yourself" }, 400);
      if (!(await getRole(id))) return json({ error: "User not found" }, 404);
      await api(`/auth/v1/admin/users/${id}`, { method: "DELETE" });
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
