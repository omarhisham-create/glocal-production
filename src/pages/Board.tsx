import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useData } from "../lib/data";
import { useI18n } from "../lib/i18n";
import { useCanEdit } from "../lib/auth";
import { useMedia } from "../lib/useMedia";
import { BRANDS, TASK_STATUSES, type Brand, type Task, type TaskStatus } from "../lib/types";
import { statusDot, Spinner } from "../lib/ui";
import * as act from "../lib/actions";
import TaskCard, { TaskCardBody } from "../components/TaskCard";
import TaskDrawer from "../components/TaskDrawer";

function Column({ status, count, children }: { status: TaskStatus; count: number; children: React.ReactNode }) {
  const { t } = useI18n();
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      data-testid={`column-${status}`}
      className={`flex min-h-40 flex-col rounded-2xl p-2 transition border backdrop-blur-md ${isOver ? "border-glocal-cyan/70 bg-glocal-cyan/15 dark:bg-glocal-cyan/10" : "border-white/50 bg-white/30 dark:border-white/[0.06] dark:bg-white/[0.03]"}`}
    >
      <h2 className="flex items-center gap-2 px-2 pb-2 pt-1 text-sm font-semibold">
        <span className={`h-2 w-2 rounded-full ${statusDot[status]}`} />
        {t(`status_${status}`)}
        <span className="text-gray-400 tabular-nums">{count}</span>
      </h2>
      <div className="flex flex-1 flex-col gap-2">{children}</div>
    </section>
  );
}

export default function Board() {
  const { t } = useI18n();
  const { tasks, shows, loading, error, reload, patchTask } = useData();
  const canEdit = useCanEdit();
  const wide = useMedia("(min-width: 768px)");
  const coarse = useMedia("(pointer: coarse)");
  const [params, setParams] = useSearchParams();
  const brand = (params.get("brand") as Brand | null) ?? "";
  const showId = params.get("show") ?? "";
  const q = params.get("q") ?? "";
  const [mobileCol, setMobileCol] = useState<TaskStatus>("todo");
  const [openId, setOpenId] = useState<string | null | undefined>(undefined); // undefined = closed, null = new
  const [dragId, setDragId] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  const showById = useMemo(() => new Map(shows.map((s) => [s.id, s])), [shows]);
  const filterShows = useMemo(() => (brand ? shows.filter((s) => s.brand === brand) : shows), [shows, brand]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    return tasks.filter(
      (task) =>
        (!brand || task.brand === brand) &&
        (!showId || task.show_id === showId) &&
        (!needle || task.title.toLocaleLowerCase().includes(needle)),
    );
  }, [tasks, brand, showId, q]);

  const byStatus = useMemo(() => {
    const m: Record<TaskStatus, Task[]> = { todo: [], in_progress: [], done: [] };
    for (const task of filtered) m[task.status].push(task);
    return m;
  }, [filtered]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  async function setStatus(task: Task, status: TaskStatus) {
    if (task.status === status) return;
    setMoveError(null);
    patchTask(task.id, (x) => ({ ...x, status }));
    try {
      await act.updateTask(task.id, { status });
    } catch (e) {
      setMoveError((e as Error).message);
      await reload();
    }
  }

  function onDragStart(e: DragStartEvent) {
    setDragId(String(e.active.id));
  }
  function onDragEnd(e: DragEndEvent) {
    setDragId(null);
    const task = tasks.find((x) => x.id === e.active.id);
    const to = e.over?.id as TaskStatus | undefined;
    if (task && to && TASK_STATUSES.includes(to)) setStatus(task, to);
  }

  if (loading) return <Spinner />;

  const dragTask = dragId ? tasks.find((x) => x.id === dragId) : undefined;
  const hasFilters = !!(brand || showId || q);
  const renderCards = (list: Task[]) =>
    list.length === 0 ? (
      <div className="px-2 py-6 text-center text-xs text-gray-400">{t("emptyColumn")}</div>
    ) : (
      list.map((task) => (
        <TaskCard
          key={task.id}
          task={task}
          show={task.show_id ? showById.get(task.show_id) : undefined}
          canEdit={canEdit}
          draggable={wide}
          showStatusMenu={!wide || coarse}
          onOpen={() => setOpenId(task.id)}
          onStatus={(s) => setStatus(task, s)}
        />
      ))
    );

  return (
    <div>
      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:basis-60">
          <svg viewBox="0 0 24 24" className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            type="search"
            dir="auto"
            className="input bidi ps-9"
            placeholder={t("search")}
            value={q}
            onChange={(e) => setParam("q", e.target.value)}
            data-testid="search"
          />
        </div>
        <select
          className="input w-auto flex-1 sm:flex-none"
          value={brand}
          onChange={(e) => {
            const p = new URLSearchParams(params);
            if (e.target.value) p.set("brand", e.target.value);
            else p.delete("brand");
            const sh = showById.get(showId);
            if (sh && e.target.value && sh.brand !== e.target.value) p.delete("show");
            setParams(p, { replace: true });
          }}
          aria-label={t("brand")}
          data-testid="filter-brand"
        >
          <option value="">{t("allBrands")}</option>
          {BRANDS.map((b) => (
            <option key={b} value={b}>{t(`brand_${b}`)}</option>
          ))}
        </select>
        <select
          className="input w-auto flex-1 sm:flex-none sm:max-w-56"
          value={showId}
          onChange={(e) => setParam("show", e.target.value)}
          aria-label={t("show")}
          data-testid="filter-show"
        >
          <option value="">{t("allShows")}</option>
          {filterShows.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        {hasFilters && (
          <button className="btn-ghost" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
            {t("clearFilters")}
          </button>
        )}
        {canEdit && (
          <button className="btn-primary ms-auto" onClick={() => setOpenId(null)} data-testid="new-task">
            <span aria-hidden>+</span> {t("newTask")}
          </button>
        )}
      </div>

      {(error || moveError) && (
        <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{moveError || error}</div>
      )}

      {wide ? (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
          <div className="grid grid-cols-3 gap-3">
            {TASK_STATUSES.map((s) => (
              <Column key={s} status={s} count={byStatus[s].length}>
                {renderCards(byStatus[s])}
              </Column>
            ))}
          </div>
          <DragOverlay dropAnimation={null}>
            {dragTask ? (
              <div className="card rotate-1 cursor-grabbing p-3 shadow-xl">
                <TaskCardBody
                  task={dragTask}
                  show={dragTask.show_id ? showById.get(dragTask.show_id) : undefined}
                  canEdit={canEdit}
                  showStatusMenu={false}
                  onStatus={() => {}}
                />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : (
        <div>
          <div className="mb-3 grid grid-cols-3 gap-1 glass rounded-xl p-1" role="tablist">
            {TASK_STATUSES.map((s) => (
              <button
                key={s}
                role="tab"
                aria-selected={mobileCol === s}
                onClick={() => setMobileCol(s)}
                data-testid={`tab-${s}`}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium ${mobileCol === s ? "bg-glocal text-white shadow-sm dark:bg-white/15" : "text-gray-500"}`}
              >
                {t(`status_${s}`)}
                <span className="text-xs text-gray-400 tabular-nums">{byStatus[s].length}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2" data-testid={`mobile-column-${mobileCol}`}>
            {renderCards(byStatus[mobileCol])}
          </div>
        </div>
      )}

      {openId !== undefined && (
        <TaskDrawer
          taskId={openId}
          canEdit={canEdit}
          defaults={{ brand: brand || showById.get(showId)?.brand || undefined, show_id: showId || null, status: wide ? "todo" : mobileCol }}
          onClose={() => setOpenId(undefined)}
          onCreated={(id) => setOpenId(id)}
        />
      )}
    </div>
  );
}
