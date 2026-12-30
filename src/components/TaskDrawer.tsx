import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../lib/data";
import { useAuth } from "../lib/auth";
import { Burst } from "./Burst";
import { useI18n, type Key } from "../lib/i18n";
import {
  BRANDS,
  PRIORITIES,
  STAGES,
  TASK_STATUSES,
  WORK_STAGES,
  type Brand,
  type ChecklistItem,
  type Person,
  type Stage,
  type TaskKind,
  type TaskStatus,
} from "../lib/types";
import * as act from "../lib/actions";
import { BrandTag } from "../lib/ui";
import { addDays, endOfWeek, linkKind, linkLabel, stageAfterStep, todayISO } from "../lib/planner";
import TaskImages from "./TaskImages";
import { Avatar, STAGE_COLOR, fill, stepPerson, taskPeople, useDateLabel, useDueText } from "./planner";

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
  const { tasks, shows, everyone, templates, reload, patchTask } = useData();
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const task = taskId ? tasks.find((x) => x.id === taskId) : undefined;
  const isNew = taskId === null;

  const [title, setTitle] = useState(task?.title ?? "");
  const [brand, setBrand] = useState<Brand>(task?.brand ?? defaults?.brand ?? "general");
  const [showId, setShowId] = useState<string | null>(task?.show_id ?? defaults?.show_id ?? null);
  const [kind, setKind] = useState<TaskKind>(task?.kind ?? defaults?.kind ?? "production");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // New-step text per stage ("all" for simple tasks).
  const [newItems, setNewItems] = useState<Record<string, string>>({});
  const [newLink, setNewLink] = useState("");
  const [newPerson, setNewPerson] = useState("");
  // New task only: start from a template, and a due date to count step dates back from.
  const [templateId, setTemplateId] = useState<string>("");
  const [templateTouched, setTemplateTouched] = useState(false);
  const [newDue, setNewDue] = useState<string | null>(null);
  const [party, setParty] = useState(0);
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
  const stepsOf = (s: Stage | null) => (s === null ? allItems : allItems.filter((i) => (i.stage ?? "pre") === s));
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

  // Suggest the template that matches the show's format, until someone picks one by hand.
  const suggestedTemplate = useMemo(() => {
    const f = shows.find((s) => s.id === showId)?.format;
    return f ? templates.find((x) => x.format === f) : undefined;
  }, [shows, showId, templates]);
  useEffect(() => {
    if (isNew && !templateTouched) setTemplateId(suggestedTemplate?.id ?? "");
  }, [isNew, templateTouched, suggestedTemplate]);
  const chosenTemplate = kind === "production" ? templates.find((x) => x.id === templateId) : undefined;

  async function onCreate() {
    if (!title.trim()) {
      setError(t("titleRequired"));
      return;
    }
    setBusy(true);
    await run(async () => {
      const id = await act.createTask({ title: title.trim(), brand, show_id: showId, kind, stage: defaults?.stage ?? "pre", due_date: newDue });
      if (chosenTemplate) await act.applyTemplate(id, chosenTemplate, newDue);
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
    if (!task) return;
    const done = !item.done;
    if (done) setParty((n) => n + 1);
    // Steps drive the stage: finishing a stage moves the task on, unticking an earlier step brings it back.
    const to = stageAfterStep(task, item, done);
    patchTask(task.id, (x) => ({ ...x, ...(to ? { stage: to } : {}), checklist_items: x.checklist_items.map((i) => (i.id === item.id ? { ...i, done } : i)) }));
    await run(async () => {
      await act.updateChecklistItem(item.id, { done });
      if (to) await act.updateTask(task.id, { stage: to });
    });
  }

  async function assignStep(item: ChecklistItem, personId: string, newName?: string) {
    if (!task) return;
    let p = everyone.find((x) => x.id === personId);
    if (newName) {
      // Someone new, without an account: added to the team's crew list.
      try {
        const c = await act.addCrew(newName);
        p = { id: c.id, name: c.name, crew: true };
      } catch (e) {
        setError((e as Error).message);
        return;
      }
    }
    const patch = { assignee_profile_id: p && !p.crew ? p.id : null, assignee_crew_id: p && p.crew ? p.id : null };
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, ...patch } : i)));
    await run(() => act.updateChecklistItem(item.id, patch));
    // Whoever does a step is on the task too.
    if (p && !isOn(p)) await togglePerson(p);
  }

  async function setApproval(item: ChecklistItem, needs_approval: boolean) {
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, needs_approval, approval: needs_approval && i.done ? "waiting" : null } : i)));
    await run(() => act.updateChecklistItem(item.id, { needs_approval }));
  }

  async function setStepDate(item: ChecklistItem, due_date: string | null) {
    // A date picked by hand no longer follows the task's due date.
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, due_date, days_before_due: null } : i)));
    await run(() => act.updateChecklistItem(item.id, { due_date, days_before_due: null }));
  }

  async function addItem(stage: Stage | null) {
    const k = stage ?? "all";
    const text = (newItems[k] ?? "").trim();
    if (!text || !task) return;
    setNewItems((m) => ({ ...m, [k]: "" }));
    const position = allItems.length ? Math.max(...allItems.map((i) => i.position)) + 1 : 0;
    await run(async () => {
      await act.addChecklistItem(task.id, text, position, stage);
      // A new open step in an earlier stage means that stage isn't finished after all.
      if (stage && task.kind === "production" && STAGES.indexOf(stage) < STAGES.indexOf(task.stage)) {
        await act.updateTask(task.id, { stage });
      }
      await reload();
    });
  }

  async function move(items: ChecklistItem[], index: number, dir: -1 | 1) {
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

  function isOn(p: Person) {
    if (!task) return false;
    return p.crew ? task.task_crew.some((c) => c.crew_id === p.id) : task.task_assignees.some((a) => a.profile_id === p.id);
  }

  async function togglePerson(p: Person) {
    if (!task) return;
    const on = isOn(p);
    if (p.crew) {
      patchTask(task.id, (x) => ({
        ...x,
        task_crew: on ? x.task_crew.filter((c) => c.crew_id !== p.id) : [...x.task_crew, { crew_id: p.id }],
      }));
      await run(() => (on ? act.removeCrewFromTask(task.id, p.id) : act.addCrewToTask(task.id, p.id)));
    } else {
      patchTask(task.id, (x) => ({
        ...x,
        task_assignees: on ? x.task_assignees.filter((a) => a.profile_id !== p.id) : [...x.task_assignees, { profile_id: p.id }],
      }));
      await run(() => (on ? act.removeAssignee(task.id, p.id) : act.addAssignee(task.id, p.id)));
    }
  }

  async function addPerson() {
    const name = newPerson.trim();
    if (!task || !name) return;
    setNewPerson("");
    // A team member with that name: just put them on the task.
    const known = everyone.find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
    if (known) {
      if (!isOn(known)) await togglePerson(known);
      return;
    }
    await run(async () => {
      const c = await act.addCrew(name);
      if (!task.task_crew.some((x) => x.crew_id === c.id)) await act.addCrewToTask(task.id, c.id);
      await reload();
    });
  }

  async function forgetCrew(p: Person) {
    if (!confirm(fill(t("confirmForgetCrew"), { name: p.name }))) return;
    await run(async () => {
      await act.deleteCrew(p.id);
      await reload();
    });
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
  function renderSteps(items: ChecklistItem[], stage: Stage | null) {
    const k = stage ?? "all";
    return (
      <>
        <ul className="space-y-0.5" data-testid="checklist">
          {items.length === 0 && ro && <li className="px-2 py-1 text-sm text-gray-400">{t("noStepsYet")}</li>}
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
              <StepDate item={item} ro={ro} onPick={(d) => setStepDate(item, d)} />
              <StepPerson item={item} ro={ro} onPick={(id, name) => assignStep(item, id, name)} />
              <StepApproval item={item} ro={ro} onChange={(needs_approval) => setApproval(item, needs_approval)} onDecided={reload} />
              {!ro && (
                <div className="flex shrink-0 items-center">
                  <button className="btn-ghost p-1" onClick={() => move(items, i, -1)} disabled={i === 0} aria-label={t("moveUp")} title={t("moveUp")}>
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 15l6-6 6 6" /></svg>
                  </button>
                  <button className="btn-ghost p-1" onClick={() => move(items, i, 1)} disabled={i === items.length - 1} aria-label={t("moveDown")} title={t("moveDown")}>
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
              addItem(stage);
            }}
          >
            <input dir="auto" className="input bidi py-1.5" placeholder={t("addStep")} value={newItems[k] ?? ""} onChange={(e) => setNewItems((m) => ({ ...m, [k]: e.target.value }))} data-testid="checklist-new" />
            <button className="btn-primary shrink-0 py-1.5" type="submit" disabled={!(newItems[k] ?? "").trim()} data-testid="checklist-add">{t("addItem")}</button>
          </form>
        )}
      </>
    );
  }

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
      {party > 0 && <Burst key={party} />}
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
          <>
            {kind === "production" && (
              <div>
                <div className="label">{t("startFrom")}</div>
                <div className="space-y-2" role="radiogroup" aria-label={t("startFrom")}>
                  {[...templates, null].map((tpl) => {
                    const on = (tpl?.id ?? "") === templateId;
                    const counts = tpl ? WORK_STAGES.map((s) => tpl.template_steps.filter((x) => x.stage === s).length).join(" + ") : "";
                    return (
                      <button
                        key={tpl?.id ?? "empty"}
                        role="radio"
                        aria-checked={on}
                        className={`block w-full rounded-2xl border p-3 text-start transition ${on ? "border-2 border-glocal-cyan bg-glocal-cyan/10" : "border-gray-900/10 bg-white/60 hover:bg-white/90 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"}`}
                        onClick={() => {
                          setTemplateTouched(true);
                          setTemplateId(tpl?.id ?? "");
                        }}
                        data-testid="template-option"
                        data-name={tpl?.name ?? ""}
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="bidi font-semibold" dir="auto">{tpl ? tpl.name : t("templateEmpty")}</span>
                          {tpl && tpl.id === suggestedTemplate?.id && <span className="rounded-md bg-glocal-cyan px-1.5 py-0.5 text-[11px] font-bold text-gray-950">{t("suggestedForShow")}</span>}
                        </span>
                        <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
                          {tpl ? fill(t("templateCounts"), { counts }) : t("templateEmptyHint")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div>
              <div className="label">{t("due")}</div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button className={pill(newDue === addDays(today, 1))} onClick={() => setNewDue(addDays(today, 1))}>{t("quickTomorrow")}</button>
                <button className={pill(newDue === endOfWeek(today))} onClick={() => setNewDue(endOfWeek(today))}>{t("quickEndOfWeek")}</button>
                <button className={pill(newDue === addDays(today, 7))} onClick={() => setNewDue(addDays(today, 7))} data-testid="new-due-nextweek">{t("quickNextWeek")}</button>
                <input type="date" className="input w-auto py-1.5" value={newDue ?? ""} onChange={(e) => setNewDue(e.target.value || null)} aria-label={t("due")} data-testid="new-due" />
              </div>
              {chosenTemplate && !newDue && <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">{t("templateNeedsDue")}</p>}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn-ghost" onClick={onClose}>{t("cancel")}</button>
              <button className="btn-primary" onClick={onCreate} disabled={busy} data-testid="create-task">
                {chosenTemplate ? fill(t("createWithSteps"), { n: chosenTemplate.template_steps.length }) : t("create")}
              </button>
            </div>
          </>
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
                  {everyone.map((p) => {
                    const on = isOn(p);
                    if (ro && !on) return null;
                    return (
                      <span key={p.id} className="flex items-center">
                        <button
                          className={`flex items-center gap-1.5 rounded-full border py-1 pe-3 ps-1 text-sm transition disabled:cursor-default ${on ? "border-glocal-cyan/70 bg-glocal-cyan/20" : "border-gray-900/10 bg-white/50 opacity-70 hover:opacity-100 dark:border-white/10 dark:bg-white/5"} ${p.crew ? "border-dashed" : ""}`}
                          aria-pressed={on}
                          disabled={ro}
                          onClick={() => togglePerson(p)}
                          title={p.crew ? t("noAccount") : undefined}
                          data-testid={p.crew ? "crew-toggle" : "person-toggle"}
                          data-name={p.name}
                        >
                          <Avatar person={p} size={24} />
                          <span className="bidi" dir="auto">{p.name}</span>
                        </button>
                        {p.crew && !ro && !on && (
                          <button
                            className="ms-0.5 rounded-full p-1 text-gray-400 hover:text-red-600"
                            onClick={() => forgetCrew(p)}
                            aria-label={fill(t("forgetCrew"), { name: p.name })}
                            title={fill(t("forgetCrew"), { name: p.name })}
                            data-testid="crew-forget"
                          >
                            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                          </button>
                        )}
                      </span>
                    );
                  })}
                  {ro && task.task_assignees.length + task.task_crew.length === 0 && <span className="text-sm text-gray-500">{t("nobodyYet")}</span>}
                </div>
                {!ro && (
                  <form
                    className="mt-2 flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addPerson();
                    }}
                  >
                    <input className="input" dir="auto" maxLength={80} placeholder={t("addPersonPlaceholder")} value={newPerson} onChange={(e) => setNewPerson(e.target.value)} data-testid="person-new" />
                    <button className="btn-ghost shrink-0 border border-gray-900/10 dark:border-white/10" type="submit" disabled={!newPerson.trim()} data-testid="person-add">{t("addPerson")}</button>
                  </form>
                )}
              </div>

              {kind === "production" ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="label mb-0">{t("stage")}</span>
                    <select
                      className="input w-auto py-1.5"
                      value={task.stage}
                      disabled={ro}
                      onChange={(e) => save({ stage: e.target.value as Stage })}
                      data-testid="drawer-stage"
                    >
                      {STAGES.map((s) => <option key={s} value={s}>{t(`stage_${s}` as Key)}</option>)}
                    </select>
                    <span className="text-xs text-gray-500 dark:text-gray-400">{t("stageAutoHint")}</span>
                  </div>
                  {WORK_STAGES.map((s) => {
                    const list = stepsOf(s);
                    const done = list.filter((i) => i.done).length;
                    const cur = task.stage === s;
                    const past = STAGES.indexOf(task.stage) > STAGES.indexOf(s);
                    const d = task[stageDueKey(s)];
                    return (
                      <section
                        key={s}
                        className={`card overflow-hidden p-0 transition ${cur ? "ring-2" : past ? "opacity-80" : ""}`}
                        style={cur ? ({ "--tw-ring-color": STAGE_COLOR[s] } as React.CSSProperties) : undefined}
                        data-testid={`stage-section-${s}`}
                        data-current={cur}
                      >
                        <header className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-2.5">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STAGE_COLOR[s] }} />
                          <h3 className="text-sm font-semibold">{t(`stage_${s}` as Key)}</h3>
                          {cur && <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-gray-950" style={{ background: STAGE_COLOR[s] }} data-testid="stage-current">{t("stageNow")}</span>}
                          {past && <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">✓ {t("stageDone")}</span>}
                          <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400" data-testid={`stage-count-${s}`}>{done}/{list.length}</span>
                          <input
                            type="date"
                            className="input ms-auto w-auto py-0.5 text-xs"
                            value={d ?? ""}
                            disabled={ro}
                            aria-label={`${t("stageDate")}: ${t(`stage_${s}` as Key)}`}
                            onChange={(e) => save({ [stageDueKey(s)]: e.target.value || null })}
                            data-testid={`stage-date-${s}`}
                          />
                        </header>
                        <span className="mx-3 mt-2 block h-1 overflow-hidden rounded-full bg-gray-900/10 dark:bg-white/10">
                          <span className="block h-full rounded-full transition-all" style={{ width: `${list.length ? (100 * done) / list.length : 0}%`, background: STAGE_COLOR[s] }} />
                        </span>
                        <div className="p-1.5">{renderSteps(list, s)}</div>
                        <TaskImages task={task} stage={s} ro={ro} />
                      </section>
                    );
                  })}
                  {(!ro || task.task_images.some((i) => i.stage === "published")) && (
                    <section className={`card overflow-hidden p-0 ${task.stage === "published" ? "ring-2" : ""}`} style={task.stage === "published" ? ({ "--tw-ring-color": STAGE_COLOR.published } as React.CSSProperties) : undefined} data-testid="stage-section-published">
                      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-2.5 pb-2">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STAGE_COLOR.published }} />
                        <h3 className="text-sm font-semibold">{t("stage_published")}</h3>
                        <span className="text-xs text-gray-500 dark:text-gray-400">{t("publishedPicturesHint")}</span>
                      </header>
                      <TaskImages task={task} stage="published" ro={ro} />
                    </section>
                  )}
                </div>
              ) : (
                <>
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
                  <div className="card p-2">
                    {renderSteps(allItems, null)}
                    <TaskImages task={task} stage={null} ro={ro} />
                  </div>
                </>
              )}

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

/** Who does this step: a small picker (team first, then people without an account). */
function StepPerson({ item, ro, onPick }: { item: ChecklistItem; ro: boolean; onPick: (personId: string, newName?: string) => void }) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const { everyone, tasks } = useData();
  const task = tasks.find((x) => x.id === item.task_id);
  const who = stepPerson(item, everyone);
  if (ro) {
    return who ? (
      <span className="flex shrink-0 items-center gap-1 text-xs text-gray-500" title={who.name} data-testid="step-person">
        <Avatar person={who} size={20} />
        <span className="bidi hidden max-w-24 truncate sm:inline" dir="auto">{who.name}</span>
      </span>
    ) : null;
  }
  // People already on the task come first.
  const onTask = new Set(task ? taskPeople(task, everyone).map((p) => p.id) : []);
  const ordered = [...everyone.filter((p) => onTask.has(p.id)), ...everyone.filter((p) => !onTask.has(p.id))];
  if (adding)
    return (
      <form
        className="flex shrink-0 items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onPick("", name.trim());
          setAdding(false);
          setName("");
        }}
      >
        <input autoFocus dir="auto" className="input bidi w-28 py-0.5 text-xs" placeholder={t("theirName")} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => !name.trim() && setAdding(false)} aria-label={t("someoneNew")} data-testid="step-person-new" />
        <button className="btn-primary px-2 py-0.5 text-xs" type="submit">{t("add")}</button>
      </form>
    );
  return (
    <label className="relative flex shrink-0 items-center" title={who ? who.name : t("stepWho")}>
      {who ? (
        <Avatar person={who} size={22} />
      ) : (
        <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border border-dashed border-gray-400 text-gray-400">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
        </span>
      )}
      <select
        className="absolute inset-0 cursor-pointer opacity-0"
        value={item.assignee_profile_id ?? item.assignee_crew_id ?? ""}
        onChange={(e) => (e.target.value === "__new" ? setAdding(true) : onPick(e.target.value))}
        aria-label={`${t("stepWho")}: ${item.text}`}
        data-testid="step-person-select"
      >
        <option value="">{t("stepNobody")}</option>
        {ordered.map((p) => (
          <option key={p.id} value={p.id}>{p.name}{p.crew ? ` (${t("noAccountShort")})` : ""}</option>
        ))}
        <option value="__new">+ {t("someoneNew")}</option>
      </select>
    </label>
  );
}

/** When this step should be done: a small chip that opens the date picker. */
function StepDate({ item, ro, onPick }: { item: ChecklistItem; ro: boolean; onPick: (iso: string | null) => void }) {
  const { t } = useI18n();
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const ref = useRef<HTMLInputElement>(null);
  const d = item.due_date;
  const tone = d && !item.done ? dueText(d).tone : "none";
  const color =
    tone === "late" ? "bg-red-500/15 text-red-700 dark:text-red-300" : tone === "hot" ? "bg-sports-orange/20 text-orange-800 dark:text-orange-200" : "bg-gray-900/5 text-gray-600 dark:bg-white/10 dark:text-gray-300";
  if (ro) return d ? <span className={`shrink-0 rounded-lg px-2 py-0.5 text-xs ${color}`} data-testid="step-date-label">{dateLabel(d, false)}</span> : null;
  return (
    <span className="relative shrink-0">
      <button
        type="button"
        className={`rounded-lg px-2 py-0.5 text-xs ${d ? color : "text-gray-400 hover:bg-gray-900/5 dark:hover:bg-white/10"}`}
        onClick={() => {
          const el = ref.current;
          if (!el) return;
          try {
            el.showPicker();
          } catch {
            el.focus();
          }
        }}
        title={d ? `${dateLabel(d)} · ${dueText(d).text}` : t("stepDateAdd")}
        aria-label={`${t("stepDateAdd")}: ${item.text}`}
        data-testid="step-date-btn"
      >
        {d ? dateLabel(d, false) : (
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
        )}
      </button>
      <input
        ref={ref}
        type="date"
        tabIndex={-1}
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        value={d ?? ""}
        onChange={(e) => onPick(e.target.value || null)}
        data-testid="step-date"
      />
    </span>
  );
}

/** The approving manager's OK on a step: a switch for editors, yes / ask for a change for the approver. */
export function StepApproval({ item, ro, onChange, onDecided }: { item: ChecklistItem; ro: boolean; onChange: (on: boolean) => void; onDecided: () => void }) {
  const { t } = useI18n();
  const { profile } = useAuth();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const approver = profile?.access === "approve";
  if (!item.needs_approval && ro) return null;
  const chip =
    !item.needs_approval ? null : item.approval === "waiting" ? (
      <span className="rounded-full bg-sports-orange/90 px-2 py-0.5 text-[11px] font-bold text-gray-950" data-testid="step-ok-waiting">{t("okWaiting")}</span>
    ) : item.approval === "yes" ? (
      <span className="rounded-full bg-plus-teal/25 px-2 py-0.5 text-[11px] font-bold text-teal-800 dark:text-plus-teal" data-testid="step-ok-yes">{t("okYes")}</span>
    ) : item.approval === "change" ? (
      <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:text-red-300" title={item.approval_note ?? ""} data-testid="step-ok-change">{t("okChange")}</span>
    ) : (
      <span className="rounded-full bg-gray-900/5 px-2 py-0.5 text-[11px] text-gray-600 dark:bg-white/10 dark:text-gray-300">{t("okNeeded")}</span>
    );
  async function decide(d: "yes" | "change") {
    setErr(null);
    try {
      await act.decideStep(item.id, d, note);
      setAsking(false);
      setNote("");
      onDecided();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <span className="flex shrink-0 flex-wrap items-center gap-1">
      {chip}
      {!ro && (
        <button
          type="button"
          className={`rounded-lg px-1.5 py-0.5 text-[11px] font-semibold ${item.needs_approval ? "text-glocal dark:text-glocal-cyan" : "text-gray-400 hover:bg-gray-900/5 dark:hover:bg-white/10"}`}
          aria-pressed={item.needs_approval}
          onClick={() => onChange(!item.needs_approval)}
          title={t("okToggle")}
          data-testid="step-ok-toggle"
        >
          {item.needs_approval ? "✓ OK" : "+ OK"}
        </button>
      )}
      {approver && item.approval === "waiting" && !asking && (
        <>
          <button type="button" className="btn-primary px-2 py-0.5 text-xs" onClick={() => decide("yes")} data-testid="step-approve">{t("approve")}</button>
          <button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => setAsking(true)} data-testid="step-ask-change">{t("askChange")}</button>
        </>
      )}
      {asking && (
        <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); decide("change"); }}>
          <input autoFocus dir="auto" className="input bidi w-40 py-0.5 text-xs" placeholder={t("whatToChange")} value={note} onChange={(e) => setNote(e.target.value)} data-testid="step-change-note" />
          <button className="btn-primary px-2 py-0.5 text-xs" type="submit">{t("send")}</button>
        </form>
      )}
      {err && <span className="text-xs text-red-600">{err}</span>}
    </span>
  );
}
