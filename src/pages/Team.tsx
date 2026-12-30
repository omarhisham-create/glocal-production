import { useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useData } from "../lib/data";
import { useI18n, type Key } from "../lib/i18n";
import * as act from "../lib/actions";
import { PLATFORMS, type Access, type Crew, type Platform, type Profile } from "../lib/types";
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

type Kind = "team" | "head" | "crew" | "hire";
const TEAM_ACCESS: Exclude<Access, "head">[] = ["admin", "edit", "approve", "suggest"];

interface Draft {
  ref: { type: "profile"; p: Profile } | { type: "crew"; c: Crew } | null;
  name: string;
  email: string;
  title: string;
  kind: Kind;
  access: Exclude<Access, "head">;
  platform: Platform;
  password: string;
}

const blank = (): Draft => ({ ref: null, name: "", email: "", title: "", kind: "team", access: "suggest", platform: "glocal_sports", password: "" });

/** Random, readable temporary password (they choose their own at first sign-in). */
function tempPassword() {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";
  const b = new Uint32Array(10);
  crypto.getRandomValues(b);
  return Array.from(b, (n) => a[n % a.length]).join("");
}

export default function Team() {
  const { t } = useI18n();
  const { profile } = useAuth();
  const { people, crew, loading, reload } = useData();
  const [d, setD] = useState<Draft>(blank);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [share, setShare] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  if (profile?.role !== "admin") return <div className="p-8 text-center text-gray-500">{t("adminsOnly")}</div>;
  if (loading) return <Spinner />;

  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const nameOf = (p: Profile) => p.full_name || p.email.split("@")[0];

  function openProfile(p: Profile) {
    setError(null);
    setNotice(null);
    setShare(null);
    setD({ ref: { type: "profile", p }, name: nameOf(p), email: p.email, title: p.title ?? "", kind: p.access === "head" ? "head" : "team", access: p.access === "head" ? "suggest" : p.access, platform: p.platform ?? "glocal_sports", password: "" });
  }
  function openCrew(c: Crew) {
    setError(null);
    setNotice(null);
    setShare(null);
    setD({ ref: { type: "crew", c }, name: c.name, email: "", title: c.title ?? "", kind: c.hiring ? "hire" : "crew", access: "suggest", platform: "glocal_sports", password: tempPassword() });
  }
  function startNew() {
    setError(null);
    setNotice(null);
    setShare(null);
    setD({ ...blank(), password: tempPassword() });
  }

  const isProfile = d.ref?.type === "profile";
  // An email turns a crew member or an open role into an account.
  const makesAccount = !isProfile && d.email.trim() !== "";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setShare(null);
    setCopied(false);
    const name = d.name.trim();
    if (!name) return;
    setBusy(true);
    try {
      const title = d.title.trim() || null;
      if (d.ref?.type === "profile") {
        const access: Access = d.kind === "head" ? "head" : d.access;
        await act.updateProfile(d.ref.p.id, { full_name: name, title, access, platform: access === "head" ? d.platform : null });
        setNotice(t("teamSaved"));
      } else if (makesAccount) {
        const email = d.email.trim().toLowerCase();
        if (TYPO.test(email)) throw new Error(`${t("emailTypo")}: ${email}`);
        if (d.kind === "crew" || d.kind === "hire") throw new Error(t("teamPickWho"));
        await callAdmin({
          action: "create",
          email,
          full_name: name,
          title,
          access: d.kind === "head" ? "head" : d.access,
          platform: d.kind === "head" ? d.platform : undefined,
          password: d.password,
        });
        if (d.ref?.type === "crew") await act.deleteCrew(d.ref.c.id);
        setShare(t("shareText").replace("{url}", window.location.origin).replace("{email}", email).replace("{password}", d.password));
        setNotice(t("userCreated"));
      } else if (d.kind === "crew" || d.kind === "hire") {
        if (d.ref?.type === "crew") await act.updateCrew(d.ref.c.id, { name, title, hiring: d.kind === "hire" });
        else await act.addCrew(name, { title, hiring: d.kind === "hire" });
        setNotice(t("teamSaved"));
      } else {
        throw new Error(t("teamNeedsEmail"));
      }
      await reload();
      if (!d.ref) setD(blank());
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function remove() {
    if (!d.ref || !confirm(t("confirmRemove"))) return;
    setError(null);
    try {
      if (d.ref.type === "profile") await callAdmin({ action: "remove", user_id: d.ref.p.id });
      else await act.deleteCrew(d.ref.c.id);
      await reload();
      setD(blank());
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const canText = (p: Profile) => (p.access === "head" ? t("accessHeadOf").replace("{p}", t(`brand_${p.platform ?? "glocal"}`)) : t(`access_${p.access}` as Key));
  const groups: { key: Kind; label: Key; hint: Key; rows: { id: string; name: string; title: string; mail: string; can: string; status: Key; open: () => void }[] }[] = [
    { key: "team", label: "teamGroupTeam", hint: "teamGroupTeamHint", rows: people.filter((p) => p.access !== "head").map((p) => ({ id: p.id, name: nameOf(p), title: p.title ?? "", mail: p.email, can: canText(p), status: "teamHasAccount", open: () => openProfile(p) })) },
    { key: "head", label: "teamGroupHeads", hint: "teamGroupHeadsHint", rows: people.filter((p) => p.access === "head").map((p) => ({ id: p.id, name: nameOf(p), title: p.title ?? "", mail: p.email, can: canText(p), status: "teamHasAccount", open: () => openProfile(p) })) },
    { key: "crew", label: "teamGroupCrew", hint: "teamGroupCrewHint", rows: crew.filter((c) => !c.hiring).map((c) => ({ id: c.id, name: c.name, title: c.title ?? "", mail: "", can: t("teamCrewCan"), status: "noAccountShort", open: () => openCrew(c) })) },
    { key: "hire", label: "teamGroupHire", hint: "teamGroupHireHint", rows: crew.filter((c) => c.hiring).map((c) => ({ id: c.id, name: c.name, title: c.title ?? "", mail: "", can: "", status: "teamNotHired", open: () => openCrew(c) })) },
  ];
  const selId = d.ref?.type === "profile" ? d.ref.p.id : d.ref?.type === "crew" ? d.ref.c.id : null;
  const explain: Key = d.kind === "head" ? "explainHead" : d.kind === "crew" ? "explainCrew" : d.kind === "hire" ? "explainHire" : (`explain_${d.access}` as Key);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <h1 className="text-2xl font-bold">{t("team")}</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">{t("teamIntro")}</p>
          </div>
          <button className="btn-primary ms-auto" onClick={startNew} data-testid="team-add">+ {t("teamAddPerson")}</button>
        </div>
        {groups.map((g) =>
          g.rows.length === 0 && g.key !== "team" ? null : (
            <div key={g.key} data-testid={`team-group-${g.key}`}>
              <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-glocal dark:text-glocal-cyan">
                {t(g.label)} <span className="font-normal normal-case tracking-normal text-gray-500">· {t(g.hint)}</span>
              </div>
              <ul className="card divide-y divide-gray-900/5 dark:divide-white/10">
                {g.rows.map((r) => (
                  <li key={r.id}>
                    <button className={`flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-start hover:bg-white/50 dark:hover:bg-white/5 ${selId === r.id ? "bg-white/60 dark:bg-white/10" : ""}`} onClick={r.open} data-testid="member">
                      <span className="min-w-[9rem] flex-1">
                        <span className="bidi block font-semibold" dir="auto">{r.name}{r.id === profile.id && <span className="ms-1 text-xs font-normal text-gray-400">({t("you")})</span>}</span>
                        {r.title && <span className="bidi block text-xs text-gray-500" dir="auto">{r.title}</span>}
                      </span>
                      <span className="hidden min-w-0 flex-1 truncate text-sm text-gray-500 sm:block" dir="ltr">{r.mail}</span>
                      <span className="text-xs text-gray-600 dark:text-gray-300">{r.can}</span>
                      <span className="rounded-full bg-gray-900/5 px-2 py-0.5 text-[11px] font-semibold text-gray-600 dark:bg-white/10 dark:text-gray-300">{t(r.status)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ),
        )}
      </section>

      <aside className="space-y-3">
        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300" data-testid="team-error">{error}</div>}
        {notice && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" data-testid="team-notice">{notice}</div>}
        {share && (
          <div className="card space-y-2 p-4" data-testid="team-share">
            <div className="text-sm font-medium">{t("shareTitle")}</div>
            <pre className="bidi whitespace-pre-wrap rounded-lg bg-white/60 p-3 font-sans text-sm dark:bg-white/5" dir="auto">{share}</pre>
            <button type="button" className="btn-primary" onClick={async () => { await navigator.clipboard.writeText(share); setCopied(true); }}>
              {copied ? t("copied") : t("copy")}
            </button>
          </div>
        )}
        <form onSubmit={save} className="card space-y-3 p-4 lg:sticky lg:top-20" data-testid="team-form">
          <div className="text-xs font-bold uppercase tracking-wide text-glocal dark:text-glocal-cyan">{d.ref ? `${t("teamEdit")} ${d.name}` : t("teamAddPerson")}</div>
          <div>
            <label className="label" htmlFor="tm-name">{t("fullName")}</label>
            <input id="tm-name" dir="auto" className="input bidi" value={d.name} onChange={(e) => set({ name: e.target.value })} required data-testid="team-name" />
          </div>
          <div>
            <label className="label" htmlFor="tm-email">{t("email")} {!isProfile && <span className="font-normal">({t("teamEmailHint")})</span>}</label>
            <input id="tm-email" type="email" dir="ltr" className="input" value={d.email} onChange={(e) => set({ email: e.target.value })} disabled={isProfile} data-testid="team-email" />
          </div>
          <div>
            <label className="label" htmlFor="tm-title">{t("jobTitle")}</label>
            <input id="tm-title" dir="auto" className="input bidi" value={d.title} onChange={(e) => set({ title: e.target.value })} data-testid="team-title" />
          </div>
          <div>
            <label className="label" htmlFor="tm-kind">{t("theyAre")}</label>
            <select id="tm-kind" className="input" value={d.kind} onChange={(e) => set({ kind: e.target.value as Kind })} data-testid="team-kind">
              <option value="team">{t("teamGroupTeam")}</option>
              <option value="head">{t("kindHead")}</option>
              {!isProfile && <option value="crew">{t("teamGroupCrew")}</option>}
              {!isProfile && <option value="hire">{t("teamGroupHire")}</option>}
            </select>
          </div>
          {d.kind === "head" && (
            <div>
              <label className="label" htmlFor="tm-plat">{t("platform")}</label>
              <select id="tm-plat" className="input" value={d.platform} onChange={(e) => set({ platform: e.target.value as Platform })} data-testid="team-platform">
                {PLATFORMS.map((p) => <option key={p} value={p}>{t(`brand_${p}`)}</option>)}
              </select>
            </div>
          )}
          {d.kind === "team" && (
            <div>
              <label className="label" htmlFor="tm-access">{t("inThePlan")}</label>
              <select id="tm-access" className="input" value={d.access} onChange={(e) => set({ access: e.target.value as Exclude<Access, "head"> })} disabled={d.ref?.type === "profile" && d.ref.p.id === profile.id} data-testid="team-access">
                {TEAM_ACCESS.map((a) => <option key={a} value={a}>{t(`accessPick_${a}` as Key)}</option>)}
              </select>
            </div>
          )}
          {makesAccount && (
            <div>
              <label className="label" htmlFor="tm-pw">{t("tempPassword")}</label>
              <input id="tm-pw" dir="ltr" className="input" value={d.password} onChange={(e) => set({ password: e.target.value })} minLength={8} required autoComplete="off" data-testid="team-password" />
            </div>
          )}
          <p className="rounded-xl bg-gray-900/5 px-3 py-2 text-sm text-gray-700 dark:bg-white/5 dark:text-gray-300" data-testid="team-explain">{t(explain)}</p>
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={busy} data-testid="team-save">{makesAccount ? t("teamAddAccount") : t("save")}</button>
            {d.ref && !(d.ref.type === "profile" && d.ref.p.id === profile.id) && (
              <button type="button" className="btn-danger" onClick={remove} data-testid="member-remove">{t("remove")}</button>
            )}
          </div>
        </form>
      </aside>
    </div>
  );
}
