import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../lib/data";
import { useI18n, type Key } from "../lib/i18n";
import {
  BRANDS,
  PRIORITIES,
  STAGES,
  TASK_STATUSES,
  WORK_STAGES,
  type Brand,
  type ChecklistItem,
  type Stage,
  type TaskKind,
  type TaskStatus,
} from "../lib/types";
import * as act from "../lib/actions";
import { BrandTag } from "../lib/ui";
import { addDays, endOfWeek, linkKind, linkLabel, todayISO } from "../lib/planner";
import { Avatar, STAGE_COLOR, useDateLabel, useDueText } from "./planner";

interface Props {
  taskId: string | null; // null = new task
  defaults?: { brand?: Brand; show_id?: string | null; stage?: Stage; kind?: TaskKind };
  canEdit: boolean;
  onClose: () => void;
  onCreated?: (id: string) => void;
}

export function Modal({ onClose, children, label }: { onClose: () => void; children: React.ReactNode; label: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-stretch" role="dialog" aria-modal="true" aria-label={label}>
      <div className="absolute inset-0 bg-[#12052b]/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/70 bg-white/85 shadow-2xl backdrop-blur-2xl backdrop-saturate-150 sm:ms-auto sm:max-h-none sm:max-w-xl sm:rounded-none sm:border-y-0 sm:border-e-0 dark:border-white/10 dark:bg-[#170833]/85 pb-[env(safe-area-inset-bottom)]">
        {children}
      </div>
    </div>
  );
}

export default function TaskDrawer({ taskId, defaults, canEdit, onClose, onCreated }: Props) {
  const { t, lang } = useI18n();
  const { tasks, shows, people, reload, patchTask } = useData();
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const task = taskId ? tasks.find((x) => x.id === taskId) : undefined;
  const isNew = taskId === null;

  const [title, setTitle] = useState(task?.title ?? "");
  const [brand, setBrand] = useState<Brand>(task?.brand ?? defaults?.brand ?? "general");
  const [showId, setShowId] = useState<string | null>(task?.show_id ?? defaults?.show_id ?? null);
  const [kind, setKind] = useState<TaskKind>(task?.kind ?? defaults?.kind ?? "production");
  const [tab, setTab] = useState<Stage>(task && task.stage !== "published" ? task.stage : "pre");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newItem, setNewItem] = useState("");
  const [newLink, setNewLink] = useState("");
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  // Keep local fields in sync when someone else changes the task.
  useEffect(() => {
    if (!task) return;
    if (document.activeElement !== titleRef.current) setTitle(task.title);
    if (document.activeElement !== notesRef.current) setNotes(task.notes);
    setBrand(task.brand);
    setShowId(task.show_id);
    setKind(task.kind);
  }, [task?.title, task?.brand, task?.show_id, task?.kind, task?.notes]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isNew) titleRef.current?.focus();
  }, [isNew]);

  const brandShows = useMemo(() => shows.filter((s) => s.brand === brand), [shows, brand]);
  const allItems = task?.checklist_items ?? [];
  const items = kind === "simple" ? allItems : allItems.filter((i) => (i.stage ?? "pre") === tab);
  const ro = !canEdit;

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message || t("errorGeneric"));
      await reload();
    }
  }

  async function save(patch: act.TaskPatch) {
    if (!task) return;
    patchTask(task.id, (x) => ({ ...x, ...patch }));
    await run(() => act.updateTask(task.id, patch));
  }

  async function onCreate() {
    if (!title.trim()) {
      setError(t("titleRequired"));
      return;
    }
    setBusy(true);
    await run(async () => {
      const id = await act.createTask({ title: title.trim(), brand, show_id: showId, kind, stage: defaults?.stage ?? "pre" });
      await reload();
      onCreated?.(id);
    });
    setBusy(false);
  }

  function setItems(fn: (items: ChecklistItem[]) => ChecklistItem[]) {
    if (!task) return;
    patchTask(task.id, (x) => ({ ...x, checklist_items: fn(x.checklist_items) }));
  }

  async function toggle(item: ChecklistItem) {
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)));
    await run(() => act.updateChecklistItem(item.id, { done: !item.done }));
  }

  async function addItem() {
    const text = newItem.trim();
    if (!text || !task) return;
    setNewItem("");
    const position = allItems.length ? Math.max(...allItems.map((i) => i.position)) + 1 : 0;
    await run(async () => {
      await act.addChecklistItem(task.id, text, position, kind === "simple" ? null : tab);
      await reload();
    });
  }

  async function move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (j < 0 || j >= items.length) return;
    const a = items[index];
    const b = items[j];
    setItems((list) => list.map((i) => (i.id === a.id ? { ...i, position: b.position } : i.id === b.id ? { ...i, position: a.position } : i)).sort((x, y) => x.position - y.position));
    await run(() => Promise.all([act.updateChecklistItem(a.id, { position: b.position }), act.updateChecklistItem(b.id, { position: a.position })]));
  }

  async function removeItem(item: ChecklistItem) {
    setItems((list) => list.filter((i) => i.id !== item.id));
    await run(() => act.deleteChecklistItem(item.id));
  }

  async function renameItem(item: ChecklistItem, text: string) {
    const v = text.trim();
    if (!v || v === item.text) return;
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, text: v } : i)));
    await run(() => act.updateChecklistItem(item.id, { text: v }));
  }

  async function addLink() {
    if (!task) return;
    let url = newLink.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(url)) url = "https://" + url;
      else {
        setError(t("linkInvalid"));
        return;
      }
    }
    setNewLink("");
    const position = task.task_links.length ? Math.max(...task.task_links.map((l) => l.position)) + 1 : 0;
    await run(async () => {
      await act.addLink(task.id, url, position);
      await reload();
    });
  }

  async function removeLink(id: string) {
    if (!task) return;
    patchTask(task.id, (x) => ({ ...x, task_links: x.task_links.filter((l) => l.id !== id) }));
    await run(() => act.deleteLink(id));
  }

  async function togglePerson(profileId: string) {
    if (!task) return;
    const on = task.task_assignees.some((a) => a.profile_id === profileId);
    patchTask(task.id, (x) => ({
      ...x,
      task_assignees: on ? x.task_assignees.filter((a) => a.profile_id !== profileId) : [...x.task_assignees, { profile_id: profileId }],
    }));
    await run(() => (on ? act.removeAssignee(task.id, profileId) : act.addAssignee(task.id, profileId)));
  }

  async function onDelete() {
    if (!task || !confirm(t("confirmDeleteTask"))) return;
    await run(async () => {
      await act.deleteTask(task.id);
      await reload();
      onClose();
    });
  }

  if (!isNew && !task) return null;

  const fmt = (d: string) =>
    new Date(d).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
  const today = todayISO();
  const stageDueKey = (s: Stage) => (s === "pre" ? "pre_due" : s === "production" ? "production_due" : "post_due") as "pre_due" | "production_due" | "post_due";
  const pill = (on: boolean, tone: "orange" | "purple" | "neutral" = "purple") =>
    `rounded-full border px-3 py-1.5 text-sm font-medium transition disabled:cursor-default ${
      on
        ? tone === "orange"
          ? "border-transparent bg-sports-orange text-gray-950"
          : tone === "neutral"
            ? "border-transparent bg-gray-500 text-white dark:bg-white/25"
            : "border-transparent bg-glocal text-white dark:bg-glocal-light"
        : "border-gray-900/10 bg-white/60 hover:bg-white dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
    }`;
  const due = task ? dueText(task.due_date) : null;

  return (
    <Modal onClose={onClose} label={isNew ? t("newTask") : task!.title}>
      <div className="flex items-center gap-2 border-b border-gray-900/5 px-4 py-3 dark:border-white/10">
        {task ? <BrandTag brand={task.brand} /> : <h2 className="font-semibold">{t("newTask")}</h2>}
        {task?.show_id && <span className="bidi truncate text-sm text-gray-500 dark:text-gray-400" dir="auto">{shows.find((s) => s.id === task.show_id)?.name}</span>}
        <button className="btn-ghost ms-auto px-2" onClick={onClose} aria-label={t("close")} data-testid="drawer-close">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300" data-testid="drawer-error">{error}</div>}

        <div>
          <label className="label" htmlFor="task-title">{t("title")}</label>
          <textarea
            id="task-title"
            ref={titleRef}
            dir="auto"
            rows={2}
            className="input bidi resize-none text-lg font-semibold"
            value={title}
            disabled={ro}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (isNew) onCreate();
                else (e.target as HTMLTextAreaElement).blur();
              }
            }}
            onBlur={() => {
              if (!task) return;
              const v = title.trim();
              if (!v) {
                setTitle(task.title);
                return;
              }
              if (v !== task.title) save({ title: v });
            }}
            data-testid="task-title"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="task-brand">{t("brand")}</label>
            <select
              id="task-brand"
              className="input"
              value={brand}
              disabled={ro}
              onChange={(e) => {
                const b = e.target.value as Brand;
                setBrand(b);
                const keepShow = shows.find((s) => s.id === showId)?.brand === b;
                if (!keepShow) setShowId(null);
                if (task) save({ brand: b, ...(keepShow ? {} : { show_id: null }) });
              }}
            >
              {BRANDS.map((b) => <option key={b} value={b}>{t(`brand_${b}`)}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="task-show">{t("show")}</label>
            <select
              id="task-show"
              className="input"
              value={showId ?? ""}
              disabled={ro}
              onChange={(e) => {
                const v = e.target.value || null;
                setShowId(v);
                if (task) save({ show_id: v });
              }}
            >
              <option value="">{t("noShow")}</option>
              {brandShows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="label" htmlFor="task-kind">{t("kind")}</label>
            <select
              id="task-kind"
              className="input"
              value={kind}
              disabled={ro}
              onChange={(e) => {
                const k = e.target.value as TaskKind;
                setKind(k);
                if (task) save({ kind: k });
              }}
              data-testid="task-kind"
            >
              <option value="production">{t("kind_production")}</option>
              <option value="simple">{t("kind_simple")}</option>
            </select>
          </div>
        </div>

        {isNew ? (
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-ghost" onClick={onClose}>{t("cancel")}</button>
            <button className="btn-primary" onClick={onCreate} disabled={busy} data-testid="create-task">{t("create")}</button>
          </div>
        ) : (
          task && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="card p-3">
                  <div className="label">{t("priority")}</div>
                  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("priority")}>
                    {PRIORITIES.map((p) => (
                      <button
                        key={p}
                        role="radio"
                        aria-checked={task.priority === p}
                        className={pill(task.priority === p, p === "now" ? "orange" : p === "later" ? "neutral" : "purple")}
                        disabled={ro}
                        onClick={() => save({ priority: p })}
                        data-testid={`priority-${p}`}
                      >
                        {t(`priority_${p}`)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="card p-3">
                  <div className="label flex items-center gap-1">
                    <span>{t("due")}</span>
                    {task.due_date && (
                      <span className={`font-semibold ${due?.tone === "late" || due?.tone === "hot" ? "text-orange-600 dark:text-orange-300" : "text-gray-700 dark:text-gray-200"}`} data-testid="due-label">
                        · {dateLabel(task.due_date)} · {due?.text}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!ro && (
                      <>
                        <button className={pill(task.due_date === addDays(today, 1))} onClick={() => save({ due_date: addDays(today, 1) })} data-testid="due-tomorrow">{t("quickTomorrow")}</button>
                        <button className={pill(task.due_date === endOfWeek(today))} onClick={() => save({ due_date: endOfWeek(today) })}>{t("quickEndOfWeek")}</button>
                        <button className={pill(task.due_date === addDays(today, 7))} onClick={() => save({ due_date: addDays(today, 7) })}>{t("quickNextWeek")}</button>
                      </>
                    )}
                    <input
                      type="date"
                      className="input w-auto py-1.5"
                      value={task.due_date ?? ""}
                      disabled={ro}
                      onChange={(e) => save({ due_date: e.target.value || null })}
                      aria-label={t("due")}
                      data-testid="due-input"
                    />
                    {!ro && task.due_date && (
                      <button className="btn-ghost px-2 py-1 text-xs" onClick={() => save({ due_date: null })}>{t("clearDate")}</button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <div className="label">{t("people")}</div>
                <div className="flex flex-wrap gap-1.5" data-testid="people">
                  {people.map((p) => {
                    const on = task.task_assignees.some((a) => a.profile_id === p.id);
                    const name = p.full_name || p.email.split("@")[0];
                    if (ro && !on) return null;
                    return (
                      <button
                        key={p.id}
                        className={`flex items-center gap-1.5 rounded-full border py-1 pe-3 ps-1 text-sm transition disabled:cursor-default ${on ? "border-glocal-cyan/70 bg-glocal-cyan/20" : "border-gray-900/10 bg-white/50 opacity-70 hover:opacity-100 dark:border-white/10 dark:bg-white/5"}`}
                        aria-pressed={on}
                        disabled={ro}
                        onClick={() => togglePerson(p.id)}
                        data-testid="person-toggle"
                      >
                        <Avatar person={p} size={24} />
                        <span className="bidi" dir="auto">{name}</span>
                      </button>
                    );
                  })}
                  {ro && task.task_assignees.length === 0 && <span className="text-sm text-gray-500">{t("nobodyYet")}</span>}
                </div>
              </div>

              {kind === "production" ? (
                <div>
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="label mb-0">{t("stage")}</span>
                    <select
                      className="input w-auto py-1.5"
                      value={task.stage}
                      disabled={ro}
                      onChange={(e) => {
                        const s = e.target.value as Stage;
                        save({ stage: s });
                        if (s !== "published") setTab(s);
                      }}
                      data-testid="drawer-stage"
                    >
                      {STAGES.map((s) => <option key={s} value={s}>{t(`stage_${s}` as Key)}</option>)}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2" role="tablist">
                    {WORK_STAGES.map((s) => {
                      const list = allItems.filter((i) => (i.stage ?? "pre") === s);
                      const done = list.filter((i) => i.done).length;
                      const on = tab === s;
                      const d = task[stageDueKey(s)];
                      return (
                        <button
                          key={s}
                          role="tab"
                          aria-selected={on}
                          onClick={() => setTab(s)}
                          className={`flex flex-col items-start gap-1.5 rounded-2xl border p-2.5 text-start transition ${on ? "border-glocal-cyan/70 bg-glocal-cyan/15" : "border-gray-900/10 bg-white/40 hover:bg-white/70 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"}`}
                          data-testid={`stage-tab-${s}`}
                        >
                          <span className="flex w-full items-center justify-between gap-1">
                            <span className="text-[13px] font-semibold leading-tight">{t(`stage_${s}` as Key)}</span>
                            <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400">{done}/{list.length}</span>
                          </span>
                          <span className="block h-1.5 w-full overflow-hidden rounded-full bg-gray-900/10 dark:bg-white/10">
                            <span className="block h-full rounded-full" style={{ width: `${list.length ? (100 * done) / list.length : 0}%`, background: STAGE_COLOR[s] }} />
                          </span>
                          <span className="text-[11px] text-gray-500 dark:text-gray-400">{d ? dateLabel(d) : "—"}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 flex items-center gap-2 text-sm">
                    <label className="text-xs text-gray-500 dark:text-gray-400" htmlFor="stage-date">{t("stageDate")}</label>
                    <input
                      id="stage-date"
                      type="date"
                      className="input w-auto py-1"
                      value={task[stageDueKey(tab as Exclude<Stage, "published">)] ?? ""}
                      disabled={ro}
                      onChange={(e) => save({ [stageDueKey(tab)]: e.target.value || null })}
                      data-testid="stage-date"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <label className="label mb-0" htmlFor="task-status">{t("status")}</label>
                  <select
                    id="task-status"
                    className="input w-auto py-1.5"
                    value={task.status}
                    disabled={ro}
                    onChange={(e) => save({ status: e.target.value as TaskStatus })}
                    data-testid="drawer-status"
                  >
                    {TASK_STATUSES.map((s) => <option key={s} value={s}>{t(`status_${s}`)}</option>)}
                  </select>
                </div>
              )}

              <div className="card p-2">
                <ul className="space-y-0.5" data-testid="checklist">
                  {items.map((item, i) => (
                    <li key={item.id} className="group flex items-center gap-2 rounded-xl px-1.5 py-1 hover:bg-white/60 dark:hover:bg-white/5">
                      <input
                        type="checkbox"
                        className="h-5 w-5 shrink-0 accent-glocal dark:accent-glocal-cyan"
                        checked={item.done}
                        disabled={ro}
                        onChange={() => toggle(item)}
                        aria-label={item.text}
                        data-testid="checklist-checkbox"
                      />
                      <input
                        key={item.text}
                        dir="auto"
                        className={`bidi min-w-0 flex-1 rounded bg-transparent px-1 py-1 text-[15px] outline-none focus:bg-white/80 focus:ring-1 focus:ring-glocal-cyan/50 disabled:cursor-default dark:focus:bg-white/10 ${item.done ? "text-gray-400 line-through" : ""}`}
                        defaultValue={item.text}
                        disabled={ro}
                        onBlur={(e) => renameItem(item, e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                        data-testid="checklist-text"
                      />
                      {!ro && (
                        <div className="flex shrink-0 items-center">
                          <button className="btn-ghost p-1" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t("moveUp")} title={t("moveUp")}>
                            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 15l6-6 6 6" /></svg>
                          </button>
                          <button className="btn-ghost p-1" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t("moveDown")} title={t("moveDown")}>
                            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 9l6 6 6-6" /></svg>
                          </button>
                          <button className="btn-ghost p-1 text-gray-400 hover:text-red-600" onClick={() => removeItem(item)} aria-label={t("delete")} title={t("delete")} data-testid="checklist-delete">
                            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {!ro && (
                  <form
                    className="mt-1 flex gap-2 p-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addItem();
                    }}
                  >
                    <input dir="auto" className="input bidi" placeholder={t("addStep")} value={newItem} onChange={(e) => setNewItem(e.target.value)} data-testid="checklist-new" />
                    <button className="btn-primary shrink-0" type="submit" disabled={!newItem.trim()} data-testid="checklist-add">{t("addItem")}</button>
                  </form>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="card flex flex-col p-3">
                  <label className="label" htmlFor="task-notes">{t("notes")}</label>
                  <textarea
                    id="task-notes"
                    ref={notesRef}
                    dir="auto"
                    rows={6}
                    className="input bidi flex-1 resize-y leading-relaxed"
                    placeholder={ro ? "" : t("notesPlaceholder")}
                    value={notes}
                    disabled={ro}
                    onChange={(e) => setNotes(e.target.value)}
                    onBlur={() => notes !== task.notes && save({ notes })}
                    data-testid="task-notes"
                  />
                </div>
                <div className="card flex flex-col gap-2 p-3">
                  <div className="label mb-0">{t("links")}</div>
                  <ul className="space-y-1.5" data-testid="links">
                    {task.task_links.map((l) => {
                      const k = linkKind(l.url);
                      return (
                        <li key={l.id} className="flex items-center gap-2 rounded-xl bg-white/60 p-1.5 dark:bg-white/[0.07]">
                          <span className={`w-14 shrink-0 rounded-lg py-1 text-center text-[10px] font-bold text-gray-950 ${k === "video" ? "bg-pink-300" : k === "doc" ? "bg-plus-teal" : k === "post" ? "bg-sports-orange" : k === "design" ? "bg-violet-300" : "bg-glocal-cyan"}`}>
                            {t(`linkKind_${k}` as Key)}
                          </span>
                          <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-sm underline-offset-2 hover:underline" dir="ltr" data-testid="link-item">
                            {l.title || linkLabel(l.url)}
                          </a>
                          {!ro && (
                            <button className="btn-ghost shrink-0 p-1 text-gray-400 hover:text-red-600" onClick={() => removeLink(l.id)} aria-label={t("removeLink")} title={t("removeLink")}>
                              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {!ro && (
                    <form
                      className="mt-auto flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        addLink();
                      }}
                    >
                      <input dir="ltr" className="input" placeholder={t("pasteLink")} value={newLink} onChange={(e) => setNewLink(e.target.value)} data-testid="link-new" inputMode="url" />
                      <button className="btn-primary shrink-0" type="submit" disabled={!newLink.trim()} data-testid="link-add">{t("addLink")}</button>
                    </form>
                  )}
                </div>
              </div>

              <div className="space-y-0.5 border-t border-gray-900/5 pt-3 text-xs text-gray-400 dark:border-white/10">
                <div>{t("created")}: {fmt(task.created_at)}</div>
                <div>{t("updated")}: {fmt(task.updated_at)}</div>
              </div>
            </>
          )
        )}
      </div>

      {task && canEdit && (
        <div className="border-t border-gray-900/5 px-4 py-3 dark:border-white/10">
          <button className="btn-danger" onClick={onDelete} data-testid="delete-task">{t("deleteTask")}</button>
        </div>
      )}
    </Modal>
  );
}
