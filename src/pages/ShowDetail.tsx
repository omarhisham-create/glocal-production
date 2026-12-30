import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useData } from "../lib/data";
import { useI18n } from "../lib/i18n";
import { useCanEdit } from "../lib/auth";
import { STAGES } from "../lib/types";
import { BrandTag, Progress, Spinner } from "../lib/ui";
import { isDone, focusDate } from "../lib/planner";
import { PeopleStack, STAGE_COLOR, useDateLabel } from "../components/planner";
import type { Key } from "../lib/i18n";
import ShowForm from "../components/ShowForm";
import TaskDrawer from "../components/TaskDrawer";

export default function ShowDetail() {
  const { id } = useParams();
  const { t } = useI18n();
  const nav = useNavigate();
  const { shows, tasks, loading, reload } = useData();
  const dateLabel = useDateLabel();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <Spinner />;
  const show = shows.find((s) => s.id === id);
  if (!show) {
    return (
      <div className="p-8 text-center">
        <p className="mb-3 text-gray-500">{t("showNotFound")}</p>
        <Link to="/network" className="btn-ghost">{t("backToShows")}</Link>
      </div>
    );
  }
  const showTasks = tasks.filter((x) => x.show_id === show.id);
  const rank = (x: (typeof showTasks)[number]) => (isDone(x) ? 9 : x.kind === "production" ? STAGES.indexOf(x.stage) : 4);
  showTasks.sort((a, b) => rank(a) - rank(b) || a.created_at.localeCompare(b.created_at));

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
    <div className="mx-auto max-w-3xl">
      <Link to="/network" className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900 dark:hover:text-gray-100">
        <svg viewBox="0 0 24 24" className="h-4 w-4 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 18l-6-6 6-6" /></svg>
        {t("backToShows")}
      </Link>
      {error && <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}
      <div className="card p-4">
        <div className="flex flex-wrap items-start gap-2">
          <h1 className="bidi text-xl font-semibold" dir="auto" data-testid="show-title">{show.name}</h1>
          {canEdit && (
            <div className="ms-auto flex gap-1">
              <button className="btn-ghost" onClick={() => setEditing(true)} data-testid="edit-show">{t("editShow")}</button>
              <button className="btn-danger" onClick={onDelete}>{t("delete")}</button>
            </div>
          )}
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div><dt className="label">{t("brand")}</dt><dd><BrandTag brand={show.brand} /></dd></div>
          <div><dt className="label">{t("format")}</dt><dd>{t(`format_${show.format}`)}</dd></div>
          <div><dt className="label">{t("status")}</dt><dd>{t(`show_${show.status}`)}</dd></div>
        </dl>
        {show.description && <p className="bidi mt-3 text-sm text-gray-600 dark:text-gray-300" dir="auto">{show.description}</p>}
      </div>

      <div className="mt-6 mb-2 flex items-center">
        <h2 className="font-semibold">{t("tasks")} <span className="text-gray-400">{showTasks.length}</span></h2>
        {canEdit && (
          <button className="btn-primary ms-auto" onClick={() => setOpenId(null)}><span aria-hidden>+</span> {t("newTask")}</button>
        )}
      </div>
      {showTasks.length === 0 ? (
        <div className="card border-dashed p-4 text-sm text-gray-400">{t("noTasks")}</div>
      ) : (
        <ul className="card divide-y divide-gray-900/5 dark:divide-white/10">
          {showTasks.map((task) => (
            <li key={task.id}>
              <button className="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-white/50 dark:hover:bg-white/5" onClick={() => setOpenId(task.id)} data-testid="show-task">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: task.kind === "production" ? STAGE_COLOR[task.stage] : "#9d8fb0" }} />
                <span className="bidi min-w-0 flex-1 truncate" dir="auto">{task.title}</span>
                <PeopleStack task={task} max={2} />
                {focusDate(task) && <span className="shrink-0 text-xs text-gray-500">{dateLabel(focusDate(task)!)}</span>}
                <span className="shrink-0 text-xs text-gray-500">{task.kind === "production" ? t(`stage_${task.stage}` as Key) : t(`status_${task.status}`)}</span>
                <span className="w-10 shrink-0 text-end">
                  <Progress done={task.checklist_items.filter((i) => i.done).length} total={task.checklist_items.length} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <ShowForm show={show} onClose={() => setEditing(false)} />}
      {openId !== undefined && (
        <TaskDrawer
          taskId={openId}
          canEdit={canEdit}
          defaults={{ brand: show.brand, show_id: show.id }}
          onClose={() => setOpenId(undefined)}
          onCreated={(nid) => setOpenId(nid)}
        />
      )}
    </div>
  );
}
