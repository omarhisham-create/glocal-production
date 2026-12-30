import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useData } from "../lib/data";
import { useI18n, type Key } from "../lib/i18n";
import { useCanEdit } from "../lib/auth";
import { STAGES, WORK_STAGES, type Brand, type Task } from "../lib/types";
import { Spinner } from "../lib/ui";
import { isDone } from "../lib/planner";
import { nowLine } from "../lib/work";
import { Avatar, STAGE_COLOR, fill, useDateLabel, useDueText } from "../components/planner";
import ShowForm from "../components/ShowForm";
import TaskDrawer from "../components/TaskDrawer";

const HEAD_BG: Record<Brand, string> = {
  glocal: "from-[#8c3a91]/85 to-[#4e1f50]/85",
  glocal_sports: "from-[#0b6b43]/85 to-[#03482c]/85",
  glocal_plus: "from-[#0a5a9c]/85 to-[#01203f]/85",
  general: "from-[#5b4a72]/85 to-[#2d2140]/85",
};

/** A program: its videos, where each one is, and what's next on it. Tap a video for its stages and steps. */
export default function ShowDetail() {
  const { id } = useParams();
  const { t } = useI18n();
  const nav = useNavigate();
  const { shows, tasks, loading, reload } = useData();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <Spinner />;
  const show = shows.find((s) => s.id === id);
  if (!show) {
    return (
      <div className="p-8 text-center">
        <p className="mb-3 text-gray-500">{t("showNotFound")}</p>
        <Link to="/network" className="btn-ghost">{t("backToNetwork")}</Link>
      </div>
    );
  }
  const all = tasks.filter((x) => x.show_id === show.id);
  const rank = (x: Task) => (x.kind === "production" ? STAGES.indexOf(x.stage) : 4);
  const open = all.filter((x) => !isDone(x)).sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || rank(a) - rank(b));
  const done = all.filter(isDone).sort((a, b) => (b.due_date ?? "").localeCompare(a.due_date ?? ""));

  async function onDelete() {
    if (!confirm(t("confirmDeleteShow"))) return;
    const r = await supabase.from("shows").delete().eq("id", show!.id);
    if (r.error) {
      setError(r.error.message);
      return;
    }
    await reload();
    nav("/network");
  }

  return (
    <div className="mx-auto max-w-4xl pb-10" data-testid="program-page">
      <Link to="/network" className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100">
        <svg viewBox="0 0 24 24" className="h-4 w-4 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 18l-6-6 6-6" /></svg>
        {t("backToNetwork")}
      </Link>
      {error && <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}

      <header className={`rounded-3xl bg-gradient-to-br ${HEAD_BG[show.brand]} p-5 text-white shadow-lg ring-1 ring-white/15`}>
        <div className="text-xs font-semibold uppercase tracking-wide opacity-80">
          {t(`brand_${show.brand}` as Key)} › {t(`format_${show.format}` as Key)} · {t(`show_${show.status}` as Key)}
        </div>
        <div className="mt-1 flex flex-wrap items-start gap-2">
          <h1 className="bidi min-w-0 flex-1 text-2xl font-bold sm:text-3xl" dir="auto" data-testid="show-title">{show.name}</h1>
          {canEdit && (
            <div className="flex gap-1.5">
              <button className="rounded-full bg-white/15 px-3 py-1.5 text-sm font-semibold ring-1 ring-white/25 hover:bg-white/25" onClick={() => setEditing(true)} data-testid="edit-show">{t("editShow")}</button>
              <button className="rounded-full bg-red-600/80 px-3 py-1.5 text-sm font-semibold hover:bg-red-600" onClick={onDelete}>{t("delete")}</button>
            </div>
          )}
        </div>
        {show.description && <p className="bidi mt-2 text-sm opacity-90" dir="auto">{show.description}</p>}
        <p className="mt-3 text-sm opacity-85">{fill(t("programCounts"), { open: open.length, done: done.length })}</p>
      </header>

      <div className="mt-5 mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{t("videosInProgram")}</h2>
        <span className="text-xs text-gray-500 dark:text-gray-400">{t("tapVideoHint")}</span>
        {canEdit && (
          <button className="btn-primary ms-auto" onClick={() => setCreating(true)} data-testid="new-video"><span aria-hidden>+</span> {t("newVideo")}</button>
        )}
      </div>

      {open.length === 0 ? (
        <div className="card border-dashed p-5 text-sm text-gray-500">{canEdit ? t("noVideosAddOne") : t("noVideosYet")}</div>
      ) : (
        <ul className="space-y-2">
          {open.map((task) => <VideoCard key={task.id} task={task} />)}
        </ul>
      )}

      {done.length > 0 && (
        <div className="mt-5">
          <button className="text-sm font-semibold text-gray-600 hover:underline dark:text-gray-300" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
            {showDone ? "▾" : "▸"} {fill(t("publishedVideos"), { n: done.length })}
          </button>
          {showDone && <ul className="mt-2 space-y-2">{done.map((task) => <VideoCard key={task.id} task={task} />)}</ul>}
        </div>
      )}

      {editing && <ShowForm show={show} onClose={() => setEditing(false)} />}
      {creating && (
        <TaskDrawer
          taskId={null}
          canEdit={canEdit}
          defaults={{ brand: show.brand, show_id: show.id, kind: "production" }}
          onClose={() => setCreating(false)}
          onCreated={(nid) => {
            setCreating(false);
            nav(`/videos/${nid}`);
          }}
        />
      )}
    </div>
  );
}

function VideoCard({ task }: { task: Task }) {
  const { t } = useI18n();
  const { everyone } = useData();
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const now = nowLine(task, everyone);
  const due = dueText(task.due_date);
  const staged = task.kind === "production";
  const cur = STAGES.indexOf(task.stage);
  return (
    <li>
      <Link to={`/videos/${task.id}`} className="card block p-4 transition hover:-translate-y-0.5 hover:shadow-lg" data-testid="show-task">
        <div className="flex flex-wrap items-center gap-2">
          <span className="bidi min-w-0 flex-1 text-base font-bold" dir="auto">{task.title}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${due.tone === "late" && !isDone(task) ? "bg-sports-orange text-gray-950" : "bg-gray-900/5 dark:bg-white/10"}`}>
            {task.due_date ? `${t("goesOut")} ${dateLabel(task.due_date)}` : t("noPublishDate")}
          </span>
        </div>
        {staged && (
          <div className="mt-3 grid grid-cols-3 gap-1.5" aria-label={t(`stage_${task.stage}` as Key)}>
            {WORK_STAGES.map((s, i) => {
              const items = s === "pre" ? task.checklist_items.filter((x) => (x.stage ?? "pre") === s) : [];
              const n = items.filter((x) => x.done).length;
              return (
                <div key={s}>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-gray-900/10 dark:bg-white/10">
                    <span className="block h-full rounded-full" style={{ width: i < cur ? "100%" : i === cur ? `${items.length ? (100 * n) / items.length : 15}%` : "0%", background: STAGE_COLOR[s] }} />
                  </span>
                  <span className={`mt-1 block truncate text-[11px] ${i === cur ? "font-bold" : "text-gray-500 dark:text-gray-400"}`}>{t(`stage_${s}` as Key)}</span>
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {now.kind ? (
            <>
              <span className="text-gray-500 dark:text-gray-400">{t("nextLabel")}</span>
              <span className="bidi font-medium" dir="auto">{now.kind === "step" ? now.text : t(now.kind === "shoot" ? "stage_production" : "stage_post")}</span>
              <span className="flex items-center gap-1">{now.people.length ? now.people.map((p) => <span key={p.id} className="flex items-center gap-1"><Avatar person={p} size={20} /><span className="bidi" dir="auto">{p.name}</span></span>) : <span className="text-gray-400">{t("nobodyYet")}</span>}</span>
              <span className={now.date && dueText(now.date).tone === "late" ? "font-semibold text-red-600 dark:text-red-400" : "text-gray-600 dark:text-gray-300"}>{now.date ? dateLabel(now.date) : t("noDate")}</span>
            </>
          ) : (
            <span className="text-gray-500 dark:text-gray-400">{isDone(task) ? `✓ ${t("videoDone")}` : t("noStepsInStage")}</span>
          )}
        </div>
      </Link>
    </li>
  );
}
