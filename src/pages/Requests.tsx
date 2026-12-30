import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { useAuth, useCanEdit } from "../lib/auth";
import { useData } from "../lib/data";
import { useI18n } from "../lib/i18n";
import * as act from "../lib/actions";
import { todayISO } from "../lib/planner";
import type { VideoRequest } from "../lib/types";
import { BrandTag, Spinner } from "../lib/ui";
import { fill, useDateLabel } from "../components/planner";
import { Burst } from "../components/Burst";
import TaskDrawer from "../components/TaskDrawer";

/** Requests from platform managers (Omar and Shahenda say yes), and what's waiting for Galal's OK. */
export default function Requests() {
  const { t } = useI18n();
  const { profile } = useAuth();
  const canEdit = useCanEdit();
  const { requests, people, shows, tasks, templates, loading, reload } = useData();
  const dateLabel = useDateLabel();
  const [error, setError] = useState<string | null>(null);
  const [party, setParty] = useState(0);
  // The last yes / not now, so it can be undone right away.
  const [last, setLast] = useState<{ id: string; title: string; kind: "yes" | "later" } | null>(null);
  const [openId, setDrawer] = useState<string | undefined>(undefined);
  const goTo = useNavigate();
  // A video opens on its own page; the drawer is only for making a new one.
  const setOpenId = (id: string | null | undefined) => (typeof id === "string" ? goTo(`/videos/${id}`) : setDrawer(id as never));
  if (loading) return <Spinner />;
  const today = todayISO();
  const waiting = requests.filter((r) => r.status === "waiting" || (r.status === "not_now" && (r.back_on ?? "") <= today));
  const later = requests.filter((r) => r.status === "not_now" && (r.back_on ?? "") > today);
  const added = requests.filter((r) => r.status === "accepted").slice(-5).reverse();
  const galal = tasks.flatMap((task) => task.checklist_items.filter((i) => i.needs_approval && i.approval && i.approval !== "yes").map((i) => ({ task, item: i })));
  const who = (id: string) => {
    const p = people.find((x) => x.id === id);
    return p ? p.full_name || p.email.split("@")[0] : "";
  };

  async function run(fn: () => Promise<unknown>, celebrate = false) {
    setError(null);
    try {
      await fn();
      if (celebrate) setParty((n) => n + 1);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function Card({ r, actions }: { r: VideoRequest; actions: boolean }) {
    const show = shows.find((s) => s.id === r.show_id);
    return (
      <li className="card flex flex-wrap items-center gap-3 p-4" data-testid="request-card">
        <span className="w-1 self-stretch rounded-full bg-sports-orange" />
        <div className="min-w-[14rem] flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
            <BrandTag brand={r.brand} />
            <span className="bidi" dir="auto">{show ? show.name : t("standaloneVideo")} · {t(`format_${r.format}`)} · {t("from")} {who(r.requested_by)}</span>
          </div>
          <div className="bidi mt-1 text-lg font-bold" dir="auto">{r.title}</div>
          <div className="mt-1 flex flex-wrap gap-x-4 text-sm text-gray-600 dark:text-gray-300">
            <span>{t("shootDay")} <b>{r.shoot_date ? dateLabel(r.shoot_date, false) : "–"}</b></span>
            <span>{t("publishDay")} <b>{r.publish_date ? dateLabel(r.publish_date, false) : "–"}</b></span>
            <FileLink path={r.script_path} label={t("script")} />
            <FileLink path={r.questions_path} label={t("questions")} />
            {!r.script_path && !r.questions_path && <span className="text-gray-400">{t("noFiles")}</span>}
          </div>
          {r.notes && <p className="bidi mt-1 text-sm text-gray-500" dir="auto">{r.notes}</p>}
          {r.status === "not_now" && r.back_on && <p className="mt-1 text-xs text-gray-500">{fill(t("backOn"), { day: dateLabel(r.back_on, false) })}</p>}
        </div>
        {actions && canEdit && (
          <div className="flex gap-2">
            {r.status === "waiting" && <button className="btn-ghost" onClick={() => run(async () => { await act.notNowRequest(r.id); setLast({ id: r.id, title: r.title, kind: "later" }); })} data-testid="request-not-now">{t("notNow")}</button>}
            <button className="btn-primary" onClick={() => run(async () => {
              const taskId = await act.acceptRequest(r.id);
              // Start it with the steps for its format (Long or Short), counted back from the publish day.
              const tpl = templates.find((x) => x.format === r.format);
              if (tpl) await act.applyTemplate(taskId, tpl, r.publish_date);
              setLast({ id: r.id, title: r.title, kind: "yes" });
            }, true)} data-testid="request-yes">{t("yesAddToPlan")}</button>
          </div>
        )}
      </li>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      {party > 0 && <Burst key={party} />}
      <section className="min-w-0 space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-sports-orange">{t("fromPlatformHeads")}</div>
        <h1 className="text-3xl font-extrabold" data-testid="requests-title">{waiting.length ? fill(t("requestsWaiting"), { n: waiting.length }) : t("requestsNone")}</h1>
        <p className="text-sm text-gray-500">{t("requestsRule")}</p>
        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}
        {last && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-plus-teal/15 px-4 py-3 text-sm ring-1 ring-plus-teal/40" role="status" data-testid="request-undo-bar">
            <span className="bidi min-w-0 flex-1" dir="auto">{fill(t(last.kind === "yes" ? "undoAdded" : "undoLater"), { title: last.title })}</span>
            <button className="btn-ghost border border-gray-900/10 py-1 dark:border-white/15" onClick={() => run(async () => { await act.undoRequest(last.id); setLast(null); })} data-testid="request-undo">{t("undo")}</button>
            <button className="btn-ghost px-2 py-1" onClick={() => setLast(null)} aria-label={t("close")}>✕</button>
          </div>
        )}
        <ul className="space-y-2">{waiting.map((r) => <Card key={r.id} r={r} actions />)}</ul>
        {later.length > 0 && (
          <>
            <h2 className="pt-2 font-bold">{t("comingBackLater")}</h2>
            <ul className="space-y-2">{later.map((r) => <Card key={r.id} r={r} actions />)}</ul>
          </>
        )}
        {added.length > 0 && (
          <>
            <h2 className="pt-2 font-bold">{t("recentlyAdded")}</h2>
            <ul className="space-y-1 text-sm">
              {added.map((r) => (
                <li key={r.id} className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-plus-teal" />
                  <button className="bidi hover:underline" dir="auto" onClick={() => r.task_id && setOpenId(r.task_id)}>{r.title}</button>
                  <span className="text-xs text-gray-500">· {who(r.requested_by)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <aside className="space-y-3">
        <section className="card p-4" data-testid="galal-list">
          <h2 className="font-bold">{profile?.access === "approve" ? t("waitingYourOk") : t("askedOfGalal")}</h2>
          <p className="mb-2 text-xs text-gray-500">{t("galalRule")}</p>
          {galal.length === 0 ? (
            <p className="text-sm text-gray-500">{t("nothingWaiting")}</p>
          ) : (
            <ul className="space-y-1.5">
              {galal.map(({ task, item }) => (
                <li key={item.id}>
                  <button className="flex w-full items-center gap-2 text-start text-sm hover:underline" onClick={() => setOpenId(task.id)} data-testid="galal-row">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${item.approval === "change" ? "bg-red-500" : "bg-sports-orange"}`} />
                    <span className="bidi min-w-0 flex-1 truncate" dir="auto">{item.text} · {task.title}</span>
                    <span className="shrink-0 text-xs text-gray-500">{item.approval === "change" ? t("okChange") : t("okWaiting")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
      {openId && <TaskDrawer taskId={openId} canEdit={canEdit} onClose={() => setDrawer(undefined as never)} />}
    </div>
  );
}

function FileLink({ path, label }: { path: string | null; label: string }) {
  const [err, setErr] = useState(false);
  if (!path) return null;
  return (
    <button
      type="button"
      className={`underline ${err ? "text-red-600" : "text-glocal dark:text-glocal-cyan"}`}
      onClick={async () => {
        try {
          window.open(await act.requestFileUrl(path), "_blank", "noopener");
        } catch {
          setErr(true);
        }
      }}
    >
      {label}
    </button>
  );
}
