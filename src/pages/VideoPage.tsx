import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useData } from "../lib/data";
import { useCanEdit } from "../lib/auth";
import { useI18n, type Key, localTitle } from "../lib/i18n";
import * as act from "../lib/actions";
import { BRANDS, PRIORITIES, STAGES, WORK_STAGES, type Brand, type ChecklistItem, type Person, type Stage, type Task } from "../lib/types";
import { Spinner } from "../lib/ui";
import { linkKind, linkLabel, skipsPre, stageAfterStep } from "../lib/planner";
import { Avatar, STAGE_COLOR, fill, stepPeople, useDateLabel, useDueText } from "../components/planner";
import { StepApproval } from "../components/TaskDrawer";
import TaskImages from "../components/TaskImages";
import { Burst } from "../components/Burst";
import { stagePeople } from "../lib/work";
import { SuggestNote, SuggestStep, SuggestStepChange, SuggestionList, useCanSuggest } from "../components/Suggest";

const HEAD_BG: Record<Brand, string> = {
  glocal: "from-[#8c3a91]/85 to-[#4e1f50]/85",
  glocal_sports: "from-[#0b6b43]/85 to-[#03482c]/85",
  glocal_plus: "from-[#0a5a9c]/85 to-[#01203f]/85",
  general: "from-[#5b4a72]/85 to-[#2d2140]/85",
};

/** One video: its four stages first, then the steps of the stage you pick, each with who and when. */
export default function VideoPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { t } = useI18n();
  const { tasks, shows, everyone, suggestions, loading, reload, patchTask } = useData();
  const canSuggest = useCanSuggest();
  const canEdit = useCanEdit();
  const ro = !canEdit;
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const task = tasks.find((x) => x.id === id);
  const [stage, setStage] = useState<Stage | null>(null);
  const [stepId, setStepId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [party, setParty] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);

  const [search] = useSearchParams();
  // Open on the step we were sent to, or on the stage the video is in now.
  useEffect(() => {
    if (!task || stage !== null) return;
    const want = task.checklist_items.find((i) => i.id === search.get("step"));
    if (want) {
      setStage(task.kind === "production" ? (want.stage ?? "pre") : null);
      setStepId(want.id);
    } else setStage(task.kind === "production" ? (task.stage === "published" ? "post" : task.stage) : null);
  }, [task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <Spinner />;
  if (!task) {
    return (
      <div className="p-8 text-center">
        <p className="mb-3 text-gray-500">{t("videoNotFound")}</p>
        <Link to="/network" className="btn-ghost">{t("backToNetwork")}</Link>
      </div>
    );
  }
  const T: Task = task;
  const show = shows.find((s) => s.id === T.show_id);
  const staged = T.kind === "production";
  const noPre = skipsPre(T, show?.ongoing);
  const shown: Stage | null = staged ? (stage ?? T.stage) : null;
  const stepsOf = (s: Stage | null) => (s === null ? T.checklist_items : T.checklist_items.filter((i) => (i.stage ?? "pre") === s));
  const steps = stepsOf(shown);
  const step = T.checklist_items.find((i) => i.id === stepId) ?? null;
  const due = dueText(T.due_date);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message || t("errorGeneric"));
      await reload();
    }
  }
  function setItems(fn: (items: ChecklistItem[]) => ChecklistItem[]) {
    patchTask(T.id, (x) => ({ ...x, checklist_items: fn(x.checklist_items) }));
  }
  async function save(patch: act.TaskPatch) {
    patchTask(T.id, (x) => ({ ...x, ...patch }));
    await run(() => act.updateTask(T.id, patch));
  }
  async function patchStep(item: ChecklistItem, patch: Parameters<typeof act.updateChecklistItem>[1]) {
    setItems((l) => l.map((i) => (i.id === item.id ? { ...i, ...patch } : i)));
    await run(() => act.updateChecklistItem(item.id, patch));
  }
  async function toggle(item: ChecklistItem) {
    const done = !item.done;
    if (done) setParty((n) => n + 1);
    const to = stageAfterStep(T, item, done);
    patchTask(T.id, (x) => ({ ...x, ...(to ? { stage: to } : {}), checklist_items: x.checklist_items.map((i) => (i.id === item.id ? { ...i, done } : i)) }));
    await run(async () => {
      await act.updateChecklistItem(item.id, { done });
      if (to) await act.updateTask(T.id, { stage: to });
    });
  }
  async function personFor(value: string, newName?: string): Promise<Person | undefined> {
    if (newName) {
      const c = await act.addCrew(newName);
      return { id: c.id, name: c.name, crew: true };
    }
    return everyone.find((p) => p.id === value);
  }
  async function putOnTask(p: Person | undefined) {
    if (!p) return;
    if (p.crew ? T.task_crew.some((c) => c.crew_id === p.id) : T.task_assignees.some((a) => a.profile_id === p.id)) return;
    await (p.crew ? act.addCrewToTask(T.id, p.id) : act.addAssignee(T.id, p.id));
  }
  // Add someone to a step (a step can have several people).
  async function assign(item: ChecklistItem, value: string, newName?: string) {
    await run(async () => {
      const p = await personFor(value, newName);
      if (!p || (item.step_people ?? []).some((x) => (x.profile_id ?? x.crew_id) === p.id)) return;
      await act.addStepPerson(T.id, item.id, p);
      await putOnTask(p);
      await reload();
    });
  }
  async function unassign(rowId: string) {
    await run(async () => {
      await act.removeStepPerson(rowId);
      await reload();
    });
  }
  async function addStep(text: string, who: string, whoNew: string, date: string) {
    const position = T.checklist_items.length ? Math.max(...T.checklist_items.map((i) => i.position)) + 1 : 0;
    await run(async () => {
      const p = who || whoNew ? await personFor(who, whoNew || undefined) : undefined;
      const newId = await act.addChecklistItem(T.id, text, position, staged ? "pre" : null, date ? { due_date: date } : {});
      if (p) await act.addStepPerson(T.id, newId, p);
      await putOnTask(p);
      // A new open step in an earlier stage means that stage isn't finished after all.
      if (shown && staged && STAGES.indexOf(shown) < STAGES.indexOf(T.stage)) await act.updateTask(T.id, { stage: shown });
      await reload();
    });
  }
  async function removeStep(item: ChecklistItem) {
    if (!confirm(fill(t("confirmDeleteStep"), { name: item.text }))) return;
    setStepId(null);
    setItems((l) => l.filter((i) => i.id !== item.id));
    await run(() => act.deleteChecklistItem(item.id));
  }
  async function move(item: ChecklistItem, dir: -1 | 1) {
    const list = stepsOf(shown);
    const i = list.findIndex((x) => x.id === item.id);
    const other = list[i + dir];
    if (!other) return;
    setItems((l) => l.map((x) => (x.id === item.id ? { ...x, position: other.position } : x.id === other.id ? { ...x, position: item.position } : x)).sort((a, b) => a.position - b.position));
    await run(() => Promise.all([act.updateChecklistItem(item.id, { position: other.position }), act.updateChecklistItem(other.id, { position: item.position })]));
  }
  async function onDelete() {
    if (!confirm(t("confirmDeleteTask"))) return;
    await run(async () => {
      await act.deleteTask(T.id);
      await reload();
      nav(show ? `/shows/${show.id}` : "/network");
    });
  }
  function openStep(item: ChecklistItem) {
    setStepId(item.id === stepId ? null : item.id);
    // On a phone the details sit under the list: bring them into view.
    setTimeout(() => window.innerWidth < 1024 && panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  const crumbs = [t(`brand_${T.brand}` as Key), show ? t(`format_${show.format}` as Key) : t("standaloneVideo"), show?.name].filter(Boolean) as string[];

  return (
    <div className="mx-auto max-w-6xl pb-10" data-testid="video-page">
      {party > 0 && <Burst key={party} />}
      <Link to={show ? `/shows/${show.id}` : "/network"} className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100">
        <svg viewBox="0 0 24 24" className="h-4 w-4 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 18l-6-6 6-6" /></svg>
        {show ? show.name : t("backToNetwork")}
      </Link>

      {error && <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300" data-testid="page-error">{error}</div>}

      {/* Header */}
      <header className={`rounded-3xl bg-gradient-to-br ${HEAD_BG[T.brand]} p-5 text-white shadow-lg ring-1 ring-white/15`}>
        <div className="bidi text-xs font-semibold uppercase tracking-wide opacity-80" dir="auto">{crumbs.join(" › ")}</div>
        <div className="mt-1 flex flex-wrap items-start gap-3">
          <h1 className="bidi min-w-0 flex-1 text-2xl font-bold sm:text-3xl" dir="auto" data-testid="video-title">{localTitle(T.title, t)}</h1>
          {canEdit && (
            <button className="rounded-full bg-white/15 px-3 py-1.5 text-sm font-semibold ring-1 ring-white/25 hover:bg-white/25" onClick={() => setEditing((v) => !v)} aria-expanded={editing} data-testid="edit-video">
              {editing ? t("doneEditing") : t("editDetails")}
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {T.is_setup ? (
            <span className="rounded-full bg-white/15 px-3 py-1 font-semibold">{t("setupBadge")}</span>
          ) : (
            <span className={`rounded-full px-3 py-1 font-semibold ${due.tone === "late" ? "bg-sports-orange text-gray-950" : "bg-white/15"}`} data-testid="goes-out">
              {T.due_date ? `${t("goesOut")} ${dateLabel(T.due_date)} · ${due.text}` : t("noPublishDate")}
            </span>
          )}
          {T.production_due && <span className="rounded-full bg-white/10 px-3 py-1">{t("shootDay")} {dateLabel(T.production_due)}</span>}
          <span className="rounded-full bg-white/10 px-3 py-1">{t(`priority_${T.priority}` as Key)}</span>
          {T.kind === "production" && T.stage === "published" && <span className="rounded-full bg-plus-teal px-3 py-1 font-bold text-gray-950" data-testid="video-done">✓ {t("videoDone")}</span>}
        </div>
        {editing && <EditDetails task={T} onSave={save} onDelete={onDelete} />}
      </header>

      {/* Stages (a program's setup has only its steps) */}
      {staged && !T.is_setup && (
        <div className={`mt-4 grid gap-2 ${noPre ? "grid-cols-2" : "grid-cols-3"}`} role="tablist" aria-label={t("stage")}>
          {WORK_STAGES.filter((s) => !(noPre && s === "pre")).map((s) => {
            const list = stepsOf(s);
            const done = list.filter((i) => i.done).length;
            const cur = T.stage === s;
            const past = STAGES.indexOf(T.stage) > STAGES.indexOf(s);
            const on = shown === s;
            const who = s === "pre" ? [] : stagePeople(T, s, everyone);
            const d = s === "production" ? T.production_due : s === "post" ? T.post_due : null;
            return (
              <button
                key={s}
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setStage(s);
                  setStepId(null);
                }}
                className={`rounded-2xl p-3 text-start transition ${on ? "bg-white shadow-lg ring-2 dark:bg-white/15" : "bg-white/55 ring-1 ring-gray-900/5 hover:bg-white/80 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-white/10"}`}
                style={on ? ({ "--tw-ring-color": STAGE_COLOR[s] } as React.CSSProperties) : undefined}
                data-testid={`stage-tile-${s}`}
              >
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: STAGE_COLOR[s] }} />
                  <span className="font-semibold">{t(`stage_${s}` as Key)}</span>
                </span>
                <span className="mt-1 block text-xs text-gray-600 dark:text-gray-300">
                  {cur ? <b style={{ color: STAGE_COLOR[s] }}>{t("stageNow")}</b> : past ? `✓ ${t("stageDone")}` : t("stageLater")}
                  {s === "pre" ? ` · ${fill(t("stepsDoneOf"), { done, n: list.length })}` : d ? ` · ${dateLabel(d)}` : ""}
                </span>
                {s === "pre" ? (
                  <span className="mt-2 block h-1 overflow-hidden rounded-full bg-gray-900/10 dark:bg-white/10">
                    <span className="block h-full rounded-full" style={{ width: `${list.length ? (100 * done) / list.length : 0}%`, background: STAGE_COLOR[s] }} />
                  </span>
                ) : (
                  <span className="mt-1.5 flex min-h-[22px] items-center gap-1">
                    {who.length ? who.slice(0, 5).map((p) => <Avatar key={p.id} person={p} size={22} />) : <span className="text-xs text-gray-400">{t("nobodyYet")}</span>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        {staged && (shown === "production" || shown === "post") ? (
          <StageCard task={T} stage={shown} ro={ro} onSave={save} onError={setError} onParty={() => setParty((n) => n + 1)} />
        ) : (
        <section className="card p-3 sm:p-4" data-testid="steps-card">
          <div className="mb-2 flex flex-wrap items-baseline gap-2 px-1">
            <h2 className="text-lg font-bold">{shown ? fill(t("stageSteps"), { stage: t(`stage_${shown}` as Key) }) : t("steps")}</h2>
            <span className="text-xs text-gray-500 dark:text-gray-400">{t("tapStepHint")}</span>
            {staged && shown === T.stage && shown !== "published" && <span className="ms-auto text-[11px] text-gray-500 dark:text-gray-400">{t("stageAutoHint")}</span>}
          </div>
          {shown === "published" && steps.length === 0 && <p className="px-1 pb-2 text-sm text-gray-500 dark:text-gray-400">{t("publishedHint")}</p>}
          <ul className="space-y-1.5" data-testid="checklist">
            {steps.length === 0 && shown !== "published" && <li className="rounded-xl border border-dashed border-gray-400/50 px-3 py-3 text-sm text-gray-500">{ro ? t("noStepsYet") : t("noStepsAddOne")}</li>}
            {steps.map((item) => {
              const who = stepPeople(item, everyone);
              const d = item.due_date ? dueText(item.due_date) : null;
              const late = d && !item.done && d.tone === "late";
              const nFiles = T.task_images.filter((x) => x.item_id === item.id).length + (T.task_files ?? []).filter((x) => x.item_id === item.id).length;
              const sel = item.id === stepId;
              return (
                <li key={item.id} className={`flex items-center gap-2 rounded-2xl px-2 py-2 ring-1 transition sm:gap-3 sm:px-3 ${sel ? "bg-glocal-cyan/15 ring-glocal-cyan" : "bg-white/60 ring-gray-900/5 hover:bg-white dark:bg-white/[0.06] dark:ring-white/10 dark:hover:bg-white/10"}`} data-testid="step-row">
                  <input type="checkbox" className="h-5 w-5 shrink-0 accent-glocal dark:accent-glocal-cyan" checked={item.done} disabled={ro} onChange={() => toggle(item)} aria-label={item.text} data-testid="checklist-checkbox" />
                  <button type="button" className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-start" onClick={() => openStep(item)} data-testid="step-open">
                    <span className={`bidi min-w-0 flex-1 basis-40 font-medium ${item.done ? "text-gray-400 line-through" : ""}`} dir="auto" data-testid="checklist-text">{item.text}</span>
                    <span className="flex items-center gap-1.5 text-sm" data-testid="step-who">
                      {who.length ? (
                        <span className="flex -space-x-1.5 rtl:space-x-reverse">{who.slice(0, 3).map((p) => <Avatar key={p.id} person={p} size={22} />)}</span>
                      ) : (
                        <span className="inline-block h-[22px] w-[22px] rounded-full border border-dashed border-gray-400" />
                      )}
                      <span className={`bidi max-w-40 truncate ${who.length ? "" : "text-gray-400"}`} dir="auto">{who.length ? who.map((p) => p.name).join(", ") : t("nobodyYet")}</span>
                    </span>
                    <span className={`w-24 shrink-0 text-end text-sm font-semibold ${late ? "text-red-600 dark:text-red-400" : item.due_date ? "" : "font-normal text-gray-400"}`} data-testid="step-due">
                      {item.due_date ? dateLabel(item.due_date) : t("noDate")}
                    </span>
                    {(item.needs_approval || nFiles > 0 || item.note) && (
                      <span className="flex items-center gap-1 text-[11px]">
                        {item.needs_approval && (
                          <span className={`rounded-full px-2 py-0.5 font-bold ${item.approval === "yes" ? "bg-plus-teal/25 text-teal-800 dark:text-plus-teal" : item.approval === "waiting" ? "bg-sports-orange/90 text-gray-950" : item.approval === "change" ? "bg-red-500/15 text-red-700 dark:text-red-300" : "bg-gray-900/5 text-gray-600 dark:bg-white/10 dark:text-gray-300"}`}>
                            {item.approval === "yes" ? t("okYes") : item.approval === "waiting" ? t("okWaiting") : item.approval === "change" ? t("okChange") : t("okNeeded")}
                          </span>
                        )}
                        {nFiles > 0 && <span className="rounded-full bg-gray-900/5 px-2 py-0.5 text-gray-600 dark:bg-white/10 dark:text-gray-300" title={t("files")}>📎 {nFiles}</span>}
                        {item.note && <span className="rounded-full bg-gray-900/5 px-2 py-0.5 text-gray-600 dark:bg-white/10 dark:text-gray-300" title={t("stepDetails")}>✎</span>}
                      </span>
                    )}
                  </button>
                  <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 text-gray-400 transition rtl:-scale-x-100 ${sel ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>
                </li>
              );
            })}
          </ul>
          {!ro && shown !== "published" && <AddStep onAdd={addStep} />}
          {canSuggest && (!staged || shown === "pre") && <SuggestStep task={T} />}

          {/* Photos and files for the whole stage */}
          <div className="mt-4 border-t border-gray-900/5 pt-3 dark:border-white/10">
            <h3 className="mb-1 px-1 text-sm font-semibold">{shown ? fill(t("stageFiles"), { stage: t(`stage_${shown}` as Key) }) : t("filesTitle")}</h3>
            <p className="mb-2 px-1 text-xs text-gray-500 dark:text-gray-400">{t("filesHint")}</p>
            <TaskImages task={T} stage={shown} ro={ro} />
            {ro && T.task_images.filter((x) => !x.item_id && x.stage === shown).length + (T.task_files ?? []).filter((x) => !x.item_id && x.stage === shown).length === 0 && <p className="px-1 text-sm text-gray-400">{t("noFilesYet")}</p>}
          </div>
        </section>

        )}

        {/* The chosen step, or the video's details */}
        <div ref={panelRef} className="space-y-4">
          {staged && shown !== "pre" ? null : step ? (
            <>
            <StepPanel
              key={step.id}
              task={T}
              item={step}
              ro={ro}
              first={stepsOf(shown)[0]?.id === step.id}
              last={stepsOf(shown).at(-1)?.id === step.id}
              onClose={() => setStepId(null)}
              onPatch={(p) => patchStep(step, p)}
              onAssign={(v, n) => assign(step, v, n)}
              onUnassign={unassign}
              onMove={(d) => move(step, d)}
              onDelete={() => removeStep(step)}
              onDecided={reload}
            />
            {canSuggest && <SuggestStepChange key={`s-${step.id}`} item={step} />}
            </>
          ) : (
            <div className="card p-4 text-sm text-gray-500 dark:text-gray-400" data-testid="step-panel-empty">{t("pickAStep")}</div>
          )}
          <SuggestionList list={suggestions.filter((s) => s.task_id === T.id)} title={t("suggestionsHere")} showWhere={false} />
          {canSuggest && <SuggestNote taskId={T.id} />}
          <AboutVideo task={T} ro={ro} onSave={save} onError={setError} />
        </div>
      </div>
    </div>
  );
}

function PersonSelect({ value, onPick, id, testid, placeholder }: { value: string; onPick: (v: string, newName?: string) => void; id?: string; testid?: string; placeholder?: string }) {
  const { t } = useI18n();
  const { everyone } = useData();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const submit = () => {
    if (name.trim()) onPick("", name.trim());
    setAdding(false);
    setName("");
  };
  // Not a <form>: this sits inside the add-step form, and forms can't nest.
  if (adding)
    return (
      <div className="flex gap-2">
        <input
          autoFocus
          dir="auto"
          className="input bidi"
          placeholder={t("theirName")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape") setAdding(false);
          }}
          aria-label={t("someoneNew")}
          data-testid="step-person-new"
        />
        <button className="btn-primary shrink-0" type="button" onClick={submit} disabled={!name.trim()}>{t("add")}</button>
        <button className="btn-ghost shrink-0" type="button" onClick={() => setAdding(false)}>{t("cancel")}</button>
      </div>
    );
  const team = everyone.filter((p) => !p.crew);
  const crew = everyone.filter((p) => p.crew);
  return (
    <select id={id} className="input" value={value} onChange={(e) => (e.target.value === "__new" ? setAdding(true) : onPick(e.target.value))} data-testid={testid ?? "step-person-select"}>
      <option value="">{placeholder ?? t("stepNobody")}</option>
      <optgroup label={t("withAccount")}>
        {team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </optgroup>
      {crew.length > 0 && (
        <optgroup label={t("noAccount")}>
          {crew.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </optgroup>
      )}
      <option value="__new">+ {t("someoneNew")}</option>
    </select>
  );
}

function AddStep({ onAdd }: { onAdd: (text: string, who: string, whoNew: string, date: string) => Promise<void> }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [who, setWho] = useState("");
  const [whoNew, setWhoNew] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const { everyone } = useData();
  const whoLabel = whoNew || everyone.find((p) => p.id === who)?.name;
  return (
    <form
      className="mt-3 grid gap-2 rounded-2xl border border-dashed border-gray-400/50 p-2 sm:grid-cols-[minmax(0,1fr)_170px_150px_auto]"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim()) return;
        setBusy(true);
        await onAdd(text.trim(), who, whoNew, date);
        setBusy(false);
        setText("");
        setWho("");
        setWhoNew("");
        setDate("");
      }}
      data-testid="add-step"
    >
      <input dir="auto" className="input bidi" placeholder={t("newStepPlaceholder")} value={text} onChange={(e) => setText(e.target.value)} aria-label={t("addStep")} data-testid="checklist-new" />
      {whoNew ? (
        <button type="button" className="input truncate text-start" onClick={() => setWhoNew("")} title={t("change")}>{whoLabel} ✕</button>
      ) : (
        <PersonSelect value={who} onPick={(v, n) => (n ? (setWhoNew(n), setWho("")) : setWho(v))} testid="add-step-who" />
      )}
      <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} aria-label={t("stepDue")} data-testid="add-step-due" />
      <button className="btn-primary" type="submit" disabled={!text.trim() || busy} data-testid="checklist-add">{t("addItem")}</button>
    </form>
  );
}

function StepPanel({
  task,
  item,
  ro,
  first,
  last,
  onClose,
  onPatch,
  onAssign,
  onUnassign,
  onMove,
  onDelete,
  onDecided,
}: {
  task: Task;
  item: ChecklistItem;
  ro: boolean;
  first: boolean;
  last: boolean;
  onClose: () => void;
  onPatch: (p: Parameters<typeof act.updateChecklistItem>[1]) => Promise<void>;
  onAssign: (v: string, newName?: string) => Promise<void>;
  onUnassign: (rowId: string) => Promise<void>;
  onMove: (d: -1 | 1) => void;
  onDelete: () => void;
  onDecided: () => void;
}) {
  const { t } = useI18n();
  const { everyone } = useData();
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const [text, setText] = useState(item.text);
  const [note, setNote] = useState(item.note ?? "");
  useEffect(() => setNote(item.note ?? ""), [item.note]);
  const who = stepPeople(item, everyone);
  const d = item.due_date ? dueText(item.due_date) : null;
  return (
    <section className="card p-4" data-testid="step-panel">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {item.stage && task.kind === "production" ? `${t(`stage_${item.stage}` as Key)} · ${t("stepWord")}` : t("stepWord")}
          </div>
          {ro ? (
            <h3 className="bidi text-lg font-bold" dir="auto">{item.text}</h3>
          ) : (
            <input
              dir="auto"
              className="bidi -mx-1 w-full rounded-lg bg-transparent px-1 text-lg font-bold outline-none focus:bg-white/80 focus:ring-1 focus:ring-glocal-cyan/50 dark:focus:bg-white/10"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => text.trim() && text.trim() !== item.text ? onPatch({ text: text.trim() }) : setText(item.text)}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              aria-label={t("title")}
              data-testid="step-title"
            />
          )}
        </div>
        <button className="btn-ghost px-2" onClick={onClose} aria-label={t("close")}>
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="step-who">{t("stepWho")}</label>
          <ul className="mb-1.5 flex flex-wrap gap-1.5" data-testid="step-people">
            {who.map((p) => {
              const row = (item.step_people ?? []).find((r) => (r.profile_id ?? r.crew_id) === p.id);
              return (
                <li key={p.id} className="flex items-center gap-1 rounded-full bg-glocal-cyan/15 py-0.5 pe-2 ps-0.5 text-sm ring-1 ring-glocal-cyan/40">
                  <Avatar person={p} size={22} />
                  <span className="bidi" dir="auto">{p.name}</span>
                  {!ro && row && <button className="ms-0.5 text-gray-400 hover:text-red-600" onClick={() => onUnassign(row.id)} aria-label={`${t("delete")}: ${p.name}`} data-testid="step-person-remove">✕</button>}
                </li>
              );
            })}
            {who.length === 0 && <li className="text-sm text-gray-400">{t("nobodyYet")}</li>}
          </ul>
          {!ro && <PersonSelect key={who.length} id="step-who" value="" onPick={onAssign} placeholder={`+ ${t("addSomeone")}`} />}
        </div>
        <div>
          <label className="label" htmlFor="step-due">{t("stepDue")}</label>
          {ro ? (
            <div className="text-sm">{item.due_date ? dateLabel(item.due_date) : <span className="text-gray-400">{t("noDate")}</span>}</div>
          ) : (
            <input id="step-due" type="date" className="input" value={item.due_date ?? ""} onChange={(e) => onPatch({ due_date: e.target.value || null, days_before_due: null })} data-testid="step-due-input" />
          )}
          {d && !item.done && <div className={`mt-1 text-xs ${d.tone === "late" ? "text-red-600 dark:text-red-400" : "text-gray-500"}`}>{d.text}</div>}
        </div>
      </div>

      <div className="mt-4">
        <label className="label" htmlFor="step-note">{t("stepDetails")}</label>
        {ro ? (
          <p className="bidi whitespace-pre-wrap text-sm" dir="auto">{item.note || <span className="text-gray-400">{t("noDetailsYet")}</span>}</p>
        ) : (
          <textarea id="step-note" dir="auto" rows={4} maxLength={4000} className="input bidi resize-y leading-relaxed" placeholder={t("stepDetailsPlaceholder")} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (item.note ?? "") && onPatch({ note })} data-testid="step-note" />
        )}
      </div>

      <div className="mt-4">
        <div className="label">{t("filesTitle")}</div>
        <TaskImages task={task} stage={item.stage} itemId={item.id} ro={ro} />
        {ro && task.task_images.filter((x) => x.item_id === item.id).length + (task.task_files ?? []).filter((x) => x.item_id === item.id).length === 0 && <p className="text-sm text-gray-400">{t("noFilesYet")}</p>}
      </div>

      {(item.needs_approval || !ro) && (
        <div className="mt-4">
          <div className="label">{t("approvalTitle")}</div>
          <div className="flex flex-wrap items-center gap-2">
            <StepApproval item={item} ro={ro} onChange={(needs_approval) => onPatch({ needs_approval })} onDecided={onDecided} />
            {!ro && !item.needs_approval && <span className="text-xs text-gray-500">{t("okToggle")}</span>}
          </div>
          {item.approval === "change" && item.approval_note && <p className="bidi mt-1 text-sm text-red-700 dark:text-red-300" dir="auto">“{item.approval_note}”</p>}
        </div>
      )}

      {!ro && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-gray-900/5 pt-3 dark:border-white/10">
          <button className="btn-ghost px-2 py-1 text-sm" onClick={() => onMove(-1)} disabled={first}>↑ {t("moveUp")}</button>
          <button className="btn-ghost px-2 py-1 text-sm" onClick={() => onMove(1)} disabled={last}>↓ {t("moveDown")}</button>
          <button className="btn-danger ms-auto px-3 py-1 text-sm" onClick={onDelete} data-testid="step-delete">{t("deleteStep")}</button>
        </div>
      )}
    </section>
  );
}

function AboutVideo({ task, ro, onSave, onError }: { task: Task; ro: boolean; onSave: (p: act.TaskPatch) => Promise<void>; onError: (e: string) => void }) {
  const { t } = useI18n();
  const { reload, patchTask } = useData();
  const [notes, setNotes] = useState(task.notes);
  const [link, setLink] = useState("");
  useEffect(() => setNotes(task.notes), [task.notes]);
  async function addLink() {
    let url = link.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(url)) url = "https://" + url;
      else return onError(t("linkInvalid"));
    }
    setLink("");
    const position = task.task_links.length ? Math.max(...task.task_links.map((l) => l.position)) + 1 : 0;
    try {
      await act.addLink(task.id, url, position);
    } catch (e) {
      onError((e as Error).message);
    }
    await reload();
  }
  async function removeLink(id: string) {
    patchTask(task.id, (x) => ({ ...x, task_links: x.task_links.filter((l) => l.id !== id) }));
    try {
      await act.deleteLink(id);
    } catch (e) {
      onError((e as Error).message);
      await reload();
    }
  }
  return (
    <section className="card p-4" data-testid="about-video">
      <h3 className="mb-2 font-bold">{t("aboutVideo")}</h3>
      <label className="label" htmlFor="task-notes">{t("notes")}</label>
      {ro ? (
        <p className="bidi whitespace-pre-wrap text-sm" dir="auto">{task.notes || <span className="text-gray-400">{t("noDetailsYet")}</span>}</p>
      ) : (
        <textarea id="task-notes" dir="auto" rows={4} className="input bidi resize-y leading-relaxed" placeholder={t("notesPlaceholder")} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== task.notes && onSave({ notes })} data-testid="task-notes" />
      )}
      <div className="label mt-3">{t("links")}</div>
      <ul className="space-y-1.5" data-testid="links">
        {task.task_links.map((l) => {
          const k = linkKind(l.url);
          return (
            <li key={l.id} className="flex items-center gap-2 rounded-xl bg-white/60 p-1.5 dark:bg-white/[0.07]">
              <span className="w-14 shrink-0 rounded-lg bg-glocal-cyan py-1 text-center text-[10px] font-bold text-gray-950">{t(`linkKind_${k}` as Key)}</span>
              <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-sm hover:underline" dir="ltr" data-testid="link-item">{l.title || linkLabel(l.url)}</a>
              {!ro && <button className="btn-ghost p-1 text-gray-400 hover:text-red-600" onClick={() => removeLink(l.id)} aria-label={t("removeLink")}>✕</button>}
            </li>
          );
        })}
        {ro && task.task_links.length === 0 && <li className="text-sm text-gray-400">—</li>}
      </ul>
      {!ro && (
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); addLink(); }}>
          <input dir="ltr" className="input" placeholder={t("pasteLink")} value={link} onChange={(e) => setLink(e.target.value)} inputMode="url" data-testid="link-new" />
          <button className="btn-primary shrink-0" type="submit" disabled={!link.trim()} data-testid="link-add">{t("addLink")}</button>
        </form>
      )}
    </section>
  );
}

function EditDetails({ task, onSave, onDelete }: { task: Task; onSave: (p: act.TaskPatch) => Promise<void>; onDelete: () => void }) {
  const { t } = useI18n();
  const { shows } = useData();
  const [title, setTitle] = useState(task.title);
  const brandShows = shows.filter((s) => s.brand === task.brand);
  return (
    <div className="mt-4 grid gap-3 rounded-2xl bg-black/20 p-3 text-sm ring-1 ring-white/15 sm:grid-cols-2 lg:grid-cols-3 [&_.input]:text-gray-900 dark:[&_.input]:text-gray-100" data-testid="edit-details">
      <div className="sm:col-span-2 lg:col-span-3">
        <label className="mb-1 block text-xs font-semibold opacity-80" htmlFor="task-title">{t("title")}</label>
        <input id="task-title" dir="auto" className="input bidi" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() && title.trim() !== task.title && onSave({ title: title.trim() })} data-testid="task-title" />
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold opacity-80" htmlFor="task-brand">{t("platform")}</label>
        <select id="task-brand" className="input" value={task.brand} onChange={(e) => {
          const b = e.target.value as Brand;
          const keep = shows.find((s) => s.id === task.show_id)?.brand === b;
          onSave({ brand: b, ...(keep ? {} : { show_id: null }) });
        }}>
          {BRANDS.map((b) => <option key={b} value={b}>{t(`brand_${b}` as Key)}</option>)}
        </select>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold opacity-80" htmlFor="task-show">{t("program")}</label>
        <select id="task-show" className="input" value={task.show_id ?? ""} onChange={(e) => onSave({ show_id: e.target.value || null })}>
          <option value="">{t("standaloneVideo")}</option>
          {brandShows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold opacity-80" htmlFor="task-kind">{t("kind")}</label>
        <select id="task-kind" className="input" value={task.kind} onChange={(e) => onSave({ kind: e.target.value as Task["kind"] })} data-testid="task-kind">
          <option value="production">{t("kind_production")}</option>
          <option value="simple">{t("kind_simple")}</option>
        </select>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold opacity-80" htmlFor="task-due">{t("publishDay")}</label>
        <input id="task-due" type="date" className="input" value={task.due_date ?? ""} onChange={(e) => onSave({ due_date: e.target.value || null })} data-testid="due-input" />
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold opacity-80" htmlFor="task-shoot">{t("shootDay")}</label>
        <input id="task-shoot" type="date" className="input" value={task.production_due ?? ""} onChange={(e) => onSave({ production_due: e.target.value || null })} data-testid="shoot-input" />
      </div>
      <div>
        <div className="mb-1 text-xs font-semibold opacity-80">{t("priority")}</div>
        <div className="flex gap-1.5">
          {PRIORITIES.map((p) => (
            <button key={p} type="button" className={`rounded-full px-3 py-1.5 font-semibold ${task.priority === p ? "bg-white text-gray-900" : "bg-white/15 hover:bg-white/25"}`} onClick={() => onSave({ priority: p })} aria-pressed={task.priority === p} data-testid={`priority-${p}`}>
              {t(`priority_${p}` as Key)}
            </button>
          ))}
        </div>
      </div>
      {task.kind === "production" && (
        <div>
          <label className="mb-1 block text-xs font-semibold opacity-80" htmlFor="task-stage">{t("stage")}</label>
          <select id="task-stage" className="input" value={task.stage} onChange={(e) => onSave({ stage: e.target.value as Stage })} data-testid="drawer-stage">
            {STAGES.map((s) => <option key={s} value={s}>{t(`stage_${s}` as Key)}</option>)}
          </select>
        </div>
      )}
      <div className="flex items-end sm:col-span-2 lg:col-span-3">
        <button type="button" className="ms-auto rounded-full bg-red-600/90 px-3 py-1.5 font-semibold text-white hover:bg-red-600" onClick={onDelete} data-testid="delete-task">{t("deleteTask")}</button>
      </div>
    </div>
  );
}


/** Shooting or Post-production: no steps, just who is on it and when. */
function StageCard({ task, stage, ro, onSave, onError, onParty }: { task: Task; stage: "production" | "post"; ro: boolean; onSave: (p: act.TaskPatch) => Promise<void>; onError: (e: string) => void; onParty: () => void }) {
  const { t } = useI18n();
  const { everyone, reload } = useData();
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const people = stagePeople(task, stage, everyone);
  const rows = (task.stage_people ?? []).filter((x) => x.stage === stage);
  const field = stage === "production" ? "production_due" : "post_due";
  const date = task[field];
  const d = date ? dueText(date) : null;
  const cur = task.stage === stage;
  const past = STAGES.indexOf(task.stage) > STAGES.indexOf(stage);
  async function go(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      onError((e as Error).message);
    }
    await reload();
  }
  async function add(value: string, newName?: string) {
    await go(async () => {
      let p = everyone.find((x) => x.id === value);
      if (newName) {
        const c = await act.addCrew(newName);
        p = { id: c.id, name: c.name, crew: true };
      }
      if (p && !people.some((x) => x.id === p!.id)) await act.addStagePerson(task.id, stage, p);
    });
  }
  return (
    <section className="card p-4 sm:p-5" data-testid={`stage-card-${stage}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="h-3 w-3 rounded-full" style={{ background: STAGE_COLOR[stage] }} />
        <h2 className="text-lg font-bold">{t(`stage_${stage}` as Key)}</h2>
        {past && <span className="text-sm text-gray-500">✓ {t("stageDone")}</span>}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <div className="label">{t(stage === "production" ? "whoShoots" : "whoPost")}</div>
          <ul className="flex flex-wrap gap-1.5" data-testid="stage-people">
            {people.map((p) => {
              const row = rows.find((r) => (r.profile_id ?? r.crew_id) === p.id);
              return (
                <li key={p.id} className="flex items-center gap-1.5 rounded-full bg-glocal-cyan/15 py-1 pe-2 ps-1 text-sm ring-1 ring-glocal-cyan/40">
                  <Avatar person={p} size={24} />
                  <span className="bidi" dir="auto">{p.name}</span>
                  {!ro && row && (
                    <button className="ms-0.5 text-gray-400 hover:text-red-600" onClick={() => go(() => act.removeStagePerson(row.id))} aria-label={`${t("delete")}: ${p.name}`} data-testid="stage-person-remove">✕</button>
                  )}
                </li>
              );
            })}
            {people.length === 0 && <li className="text-sm text-gray-400">{t("nobodyYet")}</li>}
          </ul>
          {!ro && (
            <div className="mt-2">
              <PersonSelect key={people.length} value="" onPick={add} testid="stage-person-add" placeholder={`+ ${t("addSomeone")}`} />
            </div>
          )}
        </div>
        <div>
          <label className="label" htmlFor={`stage-due-${stage}`}>{t(stage === "production" ? "shootDay" : "postDue")}</label>
          {ro ? (
            <div className="text-sm">{date ? dateLabel(date) : <span className="text-gray-400">{t("noDate")}</span>}</div>
          ) : (
            <input id={`stage-due-${stage}`} type="date" className="input" value={date ?? ""} onChange={(e) => onSave({ [field]: e.target.value || null })} data-testid={`stage-due-${stage}`} />
          )}
          {d && !past && <div className={`mt-1 text-xs ${d.tone === "late" ? "text-red-600 dark:text-red-400" : "text-gray-500"}`}>{d.text}</div>}
        </div>
      </div>

      {!ro && (cur || past) && (
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-gray-900/5 pt-4 dark:border-white/10">
          {cur ? (
            <button
              className="btn-primary"
              onClick={() => {
                onParty();
                onSave({ stage: stage === "production" ? "post" : "published" });
              }}
              data-testid={`stage-finish-${stage}`}
            >
              ✓ {t(stage === "production" ? "finishShooting" : "finishPost")}
            </button>
          ) : (
            <button className="btn-ghost" onClick={() => onSave({ stage })} data-testid={`stage-reopen-${stage}`}>{t("reopenStage")}</button>
          )}
        </div>
      )}
    </section>
  );
}
