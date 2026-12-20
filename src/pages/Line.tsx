import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useCanEdit } from "../lib/auth";
import { useData } from "../lib/data";
import { useI18n, type Key } from "../lib/i18n";
import { byUrgency, focusDate, nextStep, todayISO, daysUntil } from "../lib/planner";
import { BRANDS, STAGES, TASK_STATUSES, type Brand, type Stage, type Task, type TaskStatus } from "../lib/types";
import { BrandTag, Spinner, statusDot } from "../lib/ui";
import { useMedia } from "../lib/useMedia";
import TaskDrawer from "../components/TaskDrawer";
import { PeopleStack, STAGE_COLOR, StepBars, useDateLabel, useTaskMoves } from "../components/planner";
import * as act from "../lib/actions";

function isHot(task: Task) {
  const d = focusDate(task);
  return task.stage !== "published" && !!d && daysUntil(d, todayISO()) <= 3;
}

function Station({ stage, count, children }: { stage: Stage; count: number; children: React.ReactNode }) {
  const { t } = useI18n();
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <section className="relative flex min-w-0 flex-col gap-3" data-testid={`station-${stage}`}>
      <div className="flex flex-col items-center gap-1.5">
        <div
          className="relative z-10 flex h-11 w-11 items-center justify-center rounded-full text-[15px] font-bold"
          style={{ background: STAGE_COLOR[stage], color: stage === "production" ? "#fff" : "#0e0326", boxShadow: `0 0 22px ${STAGE_COLOR[stage]}` }}
        >
          {count}
        </div>
        <div className="text-center">
          <h2 className="text-[15px] font-semibold">{t(`stage_${stage}` as Key)}</h2>
          <div className="text-xs text-gray-500 dark:text-gray-400">{t(`stageHint_${stage}` as Key)}</div>
        </div>
      </div>
      <div
        ref={setNodeRef}
        className={`flex min-h-64 flex-1 flex-col gap-2.5 rounded-3xl border p-2.5 backdrop-blur-md transition ${isOver ? "border-glocal-cyan/70 bg-glocal-cyan/15" : "border-white/50 bg-white/30 dark:border-white/[0.07] dark:bg-white/[0.03]"}`}
      >
        {children}
      </div>
    </section>
  );
}

function Tile({ task, draggable, onOpen }: { task: Task; draggable: boolean; onOpen: () => void }) {
  const { t } = useI18n();
  const canEdit = useCanEdit();
  const moves = useTaskMoves();
  const { shows } = useData();
  const dateLabel = useDateLabel();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id, disabled: !draggable || !canEdit });
  const d = focusDate(task);
  const hot = isHot(task);
  const i = STAGES.indexOf(task.stage);
  const step = nextStep(task);
  const show = shows.find((s) => s.id === task.show_id);
  return (
    <div
      ref={setNodeRef}
      {...(draggable && canEdit ? { ...attributes, ...listeners } : {})}
      className={`card backdrop-filter-none flex cursor-pointer flex-col gap-2 bg-white/75 p-3 transition hover:-translate-y-px dark:bg-white/[0.09] ${hot ? "glow-hot border-sports-orange/70" : ""} ${isDragging ? "opacity-40" : ""}`}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      role="button"
      tabIndex={0}
      data-testid="tile"
      data-task-title={task.title}
    >
      <div className="flex items-center gap-1.5">
        <BrandTag brand={task.brand} />
        {show && <span className="bidi min-w-0 truncate text-xs text-gray-500 dark:text-gray-400" dir="auto">{show.name}</span>}
        {d && <span className={`ms-auto shrink-0 text-xs font-semibold ${hot ? "text-orange-600 dark:text-orange-300" : "text-gray-500 dark:text-gray-400"}`}>{dateLabel(d)}</span>}
      </div>
      <div className="bidi text-sm font-semibold leading-snug" dir="auto">{task.title}</div>
      <StepBars task={task} />
      <div className="flex items-center gap-1">
        {canEdit && (
          <button
            className="btn-ghost h-9 w-9 shrink-0 p-0 disabled:opacity-20"
            disabled={i === 0}
            onClick={(e) => {
              e.stopPropagation();
              moves.setStage(task, STAGES[i - 1]);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label={t("moveBack")}
            title={t("moveBack")}
            data-testid="tile-back"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 6l-6 6 6 6" /></svg>
          </button>
        )}
        <span className="bidi min-w-0 flex-1 truncate text-center text-[11px] text-gray-500 dark:text-gray-400" dir="auto">
          {task.stage === "published" ? t("stage_published") : step ? step.text : ""}
        </span>
        <PeopleStack task={task} max={2} />
        {canEdit && (
          <button
            className="btn-ghost h-9 w-9 shrink-0 p-0 disabled:opacity-20"
            disabled={i === STAGES.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              moves.setStage(task, STAGES[i + 1]);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label={t("moveForward")}
            title={t("moveForward")}
            data-testid="tile-forward"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        )}
      </div>
    </div>
  );
}

export default function Line() {
  const { t } = useI18n();
  const { tasks, shows, everyone, loading, error, patchTask, reload } = useData();
  const canEdit = useCanEdit();
  const wide = useMedia("(min-width: 900px)");
  const moves = useTaskMoves();
  const [params, setParams] = useSearchParams();
  const brand = (params.get("brand") as Brand | null) ?? "";
  const showId = params.get("show") ?? "";
  const person = params.get("person") ?? "";
  const q = params.get("q") ?? "";
  const [mobileStage, setMobileStage] = useState<Stage>("pre");
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const [newKind, setNewKind] = useState<"production" | "simple">("production");
  const [dragId, setDragId] = useState<string | null>(null);

  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    return tasks
      .filter(
        (x) =>
          (!brand || x.brand === brand) &&
          (!showId || x.show_id === showId) &&
          (!person || x.task_assignees.some((a) => a.profile_id === person) || x.task_crew.some((c) => c.crew_id === person)) &&
          (!needle || x.title.toLocaleLowerCase().includes(needle)),
      )
      .sort(byUrgency());
  }, [tasks, brand, showId, person, q]);

  const production = filtered.filter((x) => x.kind === "production");
  const simple = filtered.filter((x) => x.kind === "simple");
  const byStage = (s: Stage) => production.filter((x) => x.stage === s);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  function onDragEnd(e: DragEndEvent) {
    setDragId(null);
    const task = tasks.find((x) => x.id === e.active.id);
    const to = e.over?.id as Stage | undefined;
    if (task && to && STAGES.includes(to)) moves.setStage(task, to);
  }

  async function setSimpleStatus(task: Task, status: TaskStatus) {
    patchTask(task.id, (x) => ({ ...x, status }));
    try {
      await act.updateTask(task.id, { status });
    } catch {
      await reload();
    }
  }

  if (loading) return <Spinner />;
  const filterShows = brand ? shows.filter((s) => s.brand === brand) : shows;
  const hasFilters = !!(brand || showId || q || person);
  const dragTask = dragId ? tasks.find((x) => x.id === dragId) : undefined;
  const empty = <div className="m-auto px-2 py-6 text-center text-xs text-gray-400">{t("emptyStage")}</div>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{t("line")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-gray-500 dark:text-gray-400">{t("lineIntro")}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:basis-56">
          <svg viewBox="0 0 24 24" className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input type="search" dir="auto" className="input bidi ps-9" placeholder={t("search")} value={q} onChange={(e) => setParam("q", e.target.value)} data-testid="search" />
        </div>
        <select
          className="input w-auto flex-1 sm:flex-none"
          value={brand}
          onChange={(e) => {
            const p = new URLSearchParams(params);
            if (e.target.value) p.set("brand", e.target.value);
            else p.delete("brand");
            const sh = shows.find((s) => s.id === showId);
            if (sh && e.target.value && sh.brand !== e.target.value) p.delete("show");
            setParams(p, { replace: true });
          }}
          aria-label={t("brand")}
          data-testid="filter-brand"
        >
          <option value="">{t("allBrands")}</option>
          {BRANDS.map((b) => <option key={b} value={b}>{t(`brand_${b}`)}</option>)}
        </select>
        <select className="input w-auto flex-1 sm:flex-none sm:max-w-52" value={showId} onChange={(e) => setParam("show", e.target.value)} aria-label={t("show")} data-testid="filter-show">
          <option value="">{t("allShows")}</option>
          {filterShows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select className="input w-auto flex-1 sm:flex-none sm:max-w-52" value={person} onChange={(e) => setParam("person", e.target.value)} aria-label={t("people")} data-testid="filter-person">
          <option value="">{t("everyone")}</option>
          {everyone.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {hasFilters && <button className="btn-ghost" onClick={() => setParams(new URLSearchParams(), { replace: true })}>{t("clearFilters")}</button>}
        {canEdit && (
          <button
            className="btn-primary ms-auto"
            onClick={() => {
              setNewKind("production");
              setOpenId(null);
            }}
            data-testid="new-task"
          >
            <span aria-hidden>+</span> {t("newTask")}
          </button>
        )}
      </div>

      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}

      {wide ? (
        <DndContext sensors={sensors} onDragStart={(e) => setDragId(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
          <div className="relative grid grid-cols-4 gap-3">
            <div aria-hidden className="absolute inset-x-[12%] top-[21px] h-[3px] rounded-full bg-gradient-to-r from-glocal-cyan via-glocal-light to-plus-teal opacity-70 rtl:bg-gradient-to-l" />
            {STAGES.map((s) => (
              <Station key={s} stage={s} count={byStage(s).length}>
                {byStage(s).length === 0 ? empty : byStage(s).map((x) => <Tile key={x.id} task={x} draggable onOpen={() => setOpenId(x.id)} />)}
              </Station>
            ))}
          </div>
          <DragOverlay dropAnimation={null}>
            {dragTask ? <div className="card rotate-1 p-3 text-sm font-semibold shadow-xl"><span className="bidi" dir="auto">{dragTask.title}</span></div> : null}
          </DragOverlay>
        </DndContext>
      ) : (
        <div>
          <div className="glass mb-3 grid grid-cols-4 gap-1 rounded-2xl p-1" role="tablist">
            {STAGES.map((s) => (
              <button
                key={s}
                role="tab"
                aria-selected={mobileStage === s}
                onClick={() => setMobileStage(s)}
                className={`flex flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-[11px] font-medium leading-tight ${mobileStage === s ? "bg-glocal text-white dark:bg-white/15" : "text-gray-600 dark:text-gray-300"}`}
                data-testid={`stage-tab-m-${s}`}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: STAGE_COLOR[s] }} />
                <span className="text-center">{t(`stage_${s}` as Key)}</span>
                <span className="tabular-nums opacity-70">{byStage(s).length}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2.5" data-testid={`mobile-station-${mobileStage}`}>
            {byStage(mobileStage).length === 0 ? empty : byStage(mobileStage).map((x) => <Tile key={x.id} task={x} draggable={false} onOpen={() => setOpenId(x.id)} />)}
          </div>
        </div>
      )}

      <section className="space-y-2" data-testid="other-tasks">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold">{t("otherTasks")}</h2>
          <span className="text-xs text-gray-500">{t("kind_simple")}</span>
          {canEdit && (
            <button
              className="btn-ghost ms-auto text-sm"
              onClick={() => {
                setNewKind("simple");
                setOpenId(null);
              }}
              data-testid="new-simple-task"
            >
              + {t("newTask")}
            </button>
          )}
        </div>
        {simple.length === 0 ? (
          <div className="card p-4 text-center text-sm text-gray-500">{t("emptyStage")}</div>
        ) : (
          <ul className="card divide-y divide-gray-900/5 dark:divide-white/10">
            {simple.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5" data-testid="simple-task">
                <span className={`h-2 w-2 shrink-0 rounded-full ${statusDot[x.status]}`} />
                <button className="bidi min-w-0 flex-1 truncate text-start font-medium hover:underline" dir="auto" onClick={() => setOpenId(x.id)}>{x.title}</button>
                <StepBarsInline task={x} />
                <PeopleStack task={x} max={2} />
                <select
                  className="input w-auto py-1 text-xs"
                  value={x.status}
                  disabled={!canEdit}
                  onChange={(e) => setSimpleStatus(x, e.target.value as TaskStatus)}
                  aria-label={t("status")}
                  data-testid="simple-status"
                >
                  {TASK_STATUSES.map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
                </select>
              </li>
            ))}
          </ul>
        )}
      </section>

      {openId !== undefined && (
        <TaskDrawer
          taskId={openId}
          canEdit={canEdit}
          defaults={{
            brand: brand || shows.find((s) => s.id === showId)?.brand || undefined,
            show_id: showId || null,
            kind: newKind,
            stage: wide ? "pre" : mobileStage,
          }}
          onClose={() => setOpenId(undefined)}
          onCreated={(id) => setOpenId(id)}
        />
      )}
    </div>
  );
}

function StepBarsInline({ task }: { task: Task }) {
  if (!task.checklist_items.length) return null;
  return (
    <span className="hidden w-24 sm:block">
      <StepBars task={task} />
    </span>
  );
}
