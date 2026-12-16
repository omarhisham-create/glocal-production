import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../lib/data";
import { useI18n } from "../lib/i18n";
import { BRANDS, TASK_STATUSES, type Brand, type ChecklistItem, type TaskStatus } from "../lib/types";
import * as act from "../lib/actions";
import { Progress } from "../lib/ui";

interface Props {
  taskId: string | null; // null = new task
  defaults?: { brand?: Brand; show_id?: string | null; status?: TaskStatus };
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
      <div className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/70 bg-white/85 shadow-2xl backdrop-blur-2xl backdrop-saturate-150 sm:ms-auto sm:max-h-none sm:max-w-md sm:rounded-none sm:border-y-0 sm:border-e-0 dark:border-white/10 dark:bg-[#170833]/85 pb-[env(safe-area-inset-bottom)]">
        {children}
      </div>
    </div>
  );
}

export default function TaskDrawer({ taskId, defaults, canEdit, onClose, onCreated }: Props) {
  const { t, lang } = useI18n();
  const { tasks, shows, reload, patchTask } = useData();
  const task = taskId ? tasks.find((x) => x.id === taskId) : undefined;
  const isNew = taskId === null;

  const [title, setTitle] = useState(task?.title ?? "");
  const [brand, setBrand] = useState<Brand>(task?.brand ?? defaults?.brand ?? "general");
  const [showId, setShowId] = useState<string | null>(task?.show_id ?? defaults?.show_id ?? null);
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? defaults?.status ?? "todo");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newItem, setNewItem] = useState("");
  const titleRef = useRef<HTMLTextAreaElement>(null);

  // Keep local fields in sync when someone else changes the task.
  useEffect(() => {
    if (!task) return;
    if (document.activeElement !== titleRef.current) setTitle(task.title);
    setBrand(task.brand);
    setShowId(task.show_id);
    setStatus(task.status);
  }, [task?.title, task?.brand, task?.show_id, task?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isNew) titleRef.current?.focus();
  }, [isNew]);

  const brandShows = useMemo(() => shows.filter((s) => s.brand === brand), [shows, brand]);
  const items = task?.checklist_items ?? [];

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message || t("errorGeneric"));
      await reload();
    }
  }

  async function save(patch: Parameters<typeof act.updateTask>[1]) {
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
      const id = await act.createTask({ title: title.trim(), brand, show_id: showId, status });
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
    const position = items.length ? Math.max(...items.map((i) => i.position)) + 1 : 0;
    await run(async () => {
      await act.addChecklistItem(task.id, text, position);
      await reload();
    });
  }

  async function move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (j < 0 || j >= items.length) return;
    const reordered = [...items];
    [reordered[index], reordered[j]] = [reordered[j], reordered[index]];
    const withPos = reordered.map((i, k) => ({ ...i, position: k }));
    setItems(() => withPos);
    await run(() =>
      Promise.all(
        withPos
          .filter((i) => items.find((o) => o.id === i.id)?.position !== i.position)
          .map((i) => act.updateChecklistItem(i.id, { position: i.position })),
      ),
    );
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

  async function onDelete() {
    if (!task || !confirm(t("confirmDeleteTask"))) return;
    await run(async () => {
      await act.deleteTask(task.id);
      await reload();
      onClose();
    });
  }

  if (!isNew && !task) {
    return null;
  }

  const fmt = (d: string) =>
    new Date(d).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" });
  const ro = !canEdit;

  return (
    <Modal onClose={onClose} label={isNew ? t("newTask") : task!.title}>
      <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3 dark:border-gray-800">
        <h2 className="font-semibold">{isNew ? t("newTask") : t("task")}</h2>
        {task && (
          <span className="ms-2">
            <Progress done={items.filter((i) => i.done).length} total={items.length} />
          </span>
        )}
        <button className="btn-ghost ms-auto px-2" onClick={onClose} aria-label={t("close")} data-testid="drawer-close">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}

        <div>
          <label className="label" htmlFor="task-title">{t("title")}</label>
          <textarea
            id="task-title"
            ref={titleRef}
            dir="auto"
            rows={2}
            className="input bidi resize-none text-base font-medium"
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

        <div className="grid grid-cols-2 gap-3">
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
              {BRANDS.map((b) => (
                <option key={b} value={b}>{t(`brand_${b}`)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="task-status">{t("status")}</label>
            <select
              id="task-status"
              className="input"
              value={status}
              disabled={ro}
              onChange={(e) => {
                const s = e.target.value as TaskStatus;
                setStatus(s);
                if (task) save({ status: s });
              }}
              data-testid="drawer-status"
            >
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>{t(`status_${s}`)}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="task-show">{t("show")} <span className="font-normal">({t("optional")})</span></label>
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
            {brandShows.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        {isNew ? (
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-ghost" onClick={onClose}>{t("cancel")}</button>
            <button className="btn-primary" onClick={onCreate} disabled={busy} data-testid="create-task">{t("create")}</button>
          </div>
        ) : (
          <div>
            <div className="label">{t("checklist")}</div>
            <ul className="space-y-1" data-testid="checklist">
              {items.map((item, i) => (
                <li key={item.id} className="group flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-white/60 dark:hover:bg-white/5">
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
                    className={`bidi min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-sm outline-none focus:bg-white/80 focus:ring-1 focus:ring-glocal-cyan/50 disabled:cursor-default dark:focus:bg-white/10 ${item.done ? "text-gray-400 line-through" : ""}`}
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
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  addItem();
                }}
              >
                <input
                  dir="auto"
                  className="input bidi"
                  placeholder={t("addItemPlaceholder")}
                  value={newItem}
                  onChange={(e) => setNewItem(e.target.value)}
                  data-testid="checklist-new"
                />
                <button className="btn-primary shrink-0" type="submit" disabled={!newItem.trim()} data-testid="checklist-add">
                  {t("addItem")}
                </button>
              </form>
            )}
          </div>
        )}

        {task && (
          <div className="space-y-0.5 border-t border-gray-100 pt-3 text-xs text-gray-400 dark:border-gray-800">
            <div>{t("created")}: {fmt(task.created_at)}</div>
            <div>{t("updated")}: {fmt(task.updated_at)}</div>
          </div>
        )}
      </div>

      {task && canEdit && (
        <div className="border-t border-gray-200 px-4 py-3 dark:border-gray-800">
          <button className="btn-danger" onClick={onDelete} data-testid="delete-task">{t("deleteTask")}</button>
        </div>
      )}
    </Modal>
  );
}
