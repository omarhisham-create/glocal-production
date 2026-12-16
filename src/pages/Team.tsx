import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { ROLES, type Profile, type Role } from "../lib/types";
import { Spinner } from "../lib/ui";

async function callAdmin(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("admin-users", { body });
  if (error) {
    // Pull the server's message out of the error response if there is one.
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx) msg = (await ctx.json()).error ?? msg;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return data;
}

// Catch common typos like name@company.con before creating an account nobody can use.
const TYPO = /\.(con|cmo|ocm|comm|nte|ogr|rog)$|@(gmial|gmai|gamil|gnail|hotmial|yaho|outlok)\./i;

export default function Team() {
  const { t } = useI18n();
  const { profile } = useAuth();
  const [people, setPeople] = useState<Profile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [method, setMethod] = useState<"invite" | "create">("create");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("profiles").select("*").order("created_at");
    if (error) setError(error.message);
    else setPeople(data as Profile[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (profile?.role !== "admin") return <div className="p-8 text-center text-gray-500">{t("adminsOnly")}</div>;
  if (!people) return <Spinner />;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setShare(null);
    setCopied(false);
    if (TYPO.test(email.trim())) {
      setError(`${t("emailTypo")}: ${email.trim()}`);
      setBusy(false);
      return;
    }
    try {
      await callAdmin({
        action: method,
        email,
        role,
        full_name: name,
        password: method === "create" ? password : undefined,
        redirect_to: window.location.origin,
      });
      setNotice(method === "invite" ? t("inviteSent") : t("userCreated"));
      if (method === "create")
        setShare(
          t("shareText")
            .replace("{url}", window.location.origin)
            .replace("{email}", email.trim().toLowerCase())
            .replace("{password}", password),
        );
      setEmail("");
      setName("");
      setPassword("");
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function changeRole(p: Profile, r: Role) {
    setError(null);
    setNotice(null);
    const { error } = await supabase.from("profiles").update({ role: r }).eq("id", p.id);
    if (error) setError(error.message);
    await load();
  }

  async function remove(p: Profile) {
    if (!confirm(t("confirmRemove"))) return;
    setError(null);
    setNotice(null);
    try {
      await callAdmin({ action: "remove", user_id: p.id });
    } catch (err) {
      setError((err as Error).message);
    }
    await load();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-xl font-semibold">{t("team")}</h1>
      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300" data-testid="team-error">{error}</div>}
      {notice && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" data-testid="team-notice">{notice}</div>}
      {share && (
        <div className="card space-y-2 p-4" data-testid="team-share">
          <div className="text-sm font-medium">{t("shareTitle")}</div>
          <pre className="bidi whitespace-pre-wrap rounded-lg bg-white/60 p-3 font-sans text-sm dark:bg-white/5" dir="auto">{share}</pre>
          <button
            type="button"
            className="btn-primary"
            onClick={async () => {
              await navigator.clipboard.writeText(share);
              setCopied(true);
            }}
          >
            {copied ? t("copied") : t("copy")}
          </button>
        </div>
      )}

      <ul className="card divide-y divide-gray-100 dark:divide-gray-800">
        {people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid="member">
            <div className="min-w-0 flex-1">
              <div className="bidi truncate font-medium" dir="auto">
                {p.full_name || p.email.split("@")[0]}
                {p.id === profile.id && <span className="ms-1 text-xs font-normal text-gray-400">({t("you")})</span>}
              </div>
              <div className="truncate text-xs text-gray-500" dir="ltr">{p.email}</div>
            </div>
            <select
              className="input w-auto"
              value={p.role}
              onChange={(e) => changeRole(p, e.target.value as Role)}
              disabled={p.id === profile.id}
              aria-label={t("role")}
              data-testid="member-role"
            >
              {ROLES.map((r) => <option key={r} value={r}>{t(`role_${r}`)}</option>)}
            </select>
            {p.id !== profile.id && (
              <button className="btn-danger" onClick={() => remove(p)} data-testid="member-remove">{t("remove")}</button>
            )}
          </li>
        ))}
      </ul>

      <form onSubmit={add} className="card space-y-4 p-4">
        <h2 className="font-semibold">{t("invite")}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="inv-email">{t("email")}</label>
            <input id="inv-email" type="email" dir="ltr" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="invite-email" />
          </div>
          <div>
            <label className="label" htmlFor="inv-name">{t("fullName")} <span className="font-normal">({t("optional")})</span></label>
            <input id="inv-name" dir="auto" className="input bidi" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <fieldset>
          <legend className="label">{t("role")}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {ROLES.map((r) => (
              <label key={r} className={`card flex cursor-pointer gap-2 p-3 text-sm ${role === r ? "border-glocal ring-1 ring-glocal dark:border-glocal-cyan dark:ring-glocal-cyan" : ""}`}>
                <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="mt-0.5" data-testid={`invite-role-${r}`} />
                <span>
                  <span className="block font-medium">{t(`role_${r}`)}</span>
                  <span className="text-xs text-gray-500">{t(`roleHelp_${r}`)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2 text-sm">
          <legend className="label">{t("howToAdd")}</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="method" checked={method === "create"} onChange={() => setMethod("create")} data-testid="method-create" />
            {t("setTempPassword")}
          </label>
          {method === "create" && (
            <input type="text" dir="ltr" className="input ms-6 max-w-xs" placeholder={t("passwordMin")} value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required autoComplete="off" aria-label={t("tempPassword")} data-testid="invite-password" />
          )}
          <label className="flex items-center gap-2">
            <input type="radio" name="method" checked={method === "invite"} onChange={() => setMethod("invite")} data-testid="method-invite" />
            {t("sendInvite")}
          </label>
          {method === "invite" && <p className="ms-6 text-xs text-amber-700 dark:text-amber-300">{t("inviteNeedsEmail")}</p>}
        </fieldset>
        <div className="flex justify-end">
          <button className="btn-primary" disabled={busy} data-testid="invite-submit">{t("add")}</button>
        </div>
      </form>
    </div>
  );
}
