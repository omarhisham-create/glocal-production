// Level 3: Galal and Hossieny suggest; Omar or Shahenda accept (it's applied) or say no thanks.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth, useCanEdit } from "../lib/auth";
import { useData } from "../lib/data";
import { localTitle, useI18n } from "../lib/i18n";
import * as act from "../lib/actions";
import type { ChecklistItem, Person, Suggestion, Task } from "../lib/types";
import { Avatar, fill, stepPeople, useDateLabel } from "./planner";

/** Galal (approve) and Hossieny (suggest) make suggestions instead of changes. */
export function useCanSuggest() {
  const { profile } = useAuth();
  return profile?.access === "approve" || profile?.access === "suggest";
}

/** Pick several people from the team (no "someone new": only Omar or Shahenda add people). */
function PeoplePick({ people, setPeople, testid }: { people: Person[]; setPeople: (p: Person[]) => void; testid: string }) {
  const { t } = useI18n();
  const { everyone } = useData();
  const left = everyone.filter((p) => !people.some((x) => x.id === p.id));
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid={testid}>
      {people.map((p) => (
        <span key={p.id} className="flex items-center gap-1 rounded-full bg-glocal-cyan/15 py-0.5 pe-2 ps-0.5 text-sm ring-1 ring-glocal-cyan/40">
          <Avatar person={p} size={20} />
          <span className="bidi" dir="auto">{p.name}</span>
          <button type="button" className="ms-0.5 text-gray-400 hover:text-red-600" onClick={() => setPeople(people.filter((x) => x.id !== p.id))} aria-label={`${t("delete")}: ${p.name}`}>✕</button>
        </span>
      ))}
      <select
        className="input w-auto py-1 text-sm"
        value=""
        onChange={(e) => {
          const p = everyone.find((x) => x.id === e.target.value);
          if (p) setPeople([...people, p]);
        }}
        aria-label={t("addSomeone")}
        data-testid={`${testid}-add`}
      >
        <option value="">+ {t("addSomeone")}</option>
        {left.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  );
}

function Sent({ onAgain }: { onAgain: () => void }) {
  const { t } = useI18n();
  return (
    <p className="rounded-xl bg-plus-teal/15 px-3 py-2 text-sm ring-1 ring-plus-teal/40" role="status" data-testid="suggest-sent">
      ✓ {t("suggestSent")} <button className="ms-1 underline" onClick={onAgain}>{t("suggestAnother")}</button>
    </p>
  );
}

/** Suggest a new Pre-production step (name, people, date). */
export function SuggestStep({ task }: { task: Task }) {
  const { t } = useI18n();
  const { reload } = useData();
  const [text, setText] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (sent) return <div className="mt-3"><Sent onAgain={() => setSent(false)} /></div>;
  return (
    <form
      className="mt-3 space-y-2 rounded-2xl border border-dashed border-gray-400/50 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim()) return;
        setBusy(true);
        setError(null);
        try {
          await act.suggest({ kind: "add_step", task_id: task.id, body: text, people, due_date: date || null });
          setText("");
          setPeople([]);
          setDate("");
          setSent(true);
          await reload();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
      data-testid="suggest-step"
    >
      <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">{t("suggestStepTitle")}</div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_150px]">
        <input dir="auto" className="input bidi" placeholder={t("newStepPlaceholder")} value={text} onChange={(e) => setText(e.target.value)} aria-label={t("suggestStepTitle")} data-testid="suggest-step-text" />
        <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} aria-label={t("stepDue")} data-testid="suggest-step-due" />
      </div>
      <PeoplePick people={people} setPeople={setPeople} testid="suggest-step-people" />
      <button className="btn-primary" type="submit" disabled={!text.trim() || busy} data-testid="suggest-step-send">{t("suggestSend")}</button>
    </form>
  );
}

/** Suggest different people or a different date for a step. */
export function SuggestStepChange({ item }: { item: ChecklistItem }) {
  const { t } = useI18n();
  const { everyone, reload } = useData();
  const now = stepPeople(item, everyone);
  const [people, setPeople] = useState<Person[]>(now);
  const [date, setDate] = useState(item.due_date ?? "");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const peopleChanged = people.map((p) => p.id).sort().join() !== now.map((p) => p.id).sort().join();
  const dateChanged = (date || null) !== (item.due_date ?? null);
  if (sent) return <div className="card p-4"><Sent onAgain={() => setSent(false)} /></div>;
  return (
    <section className="card space-y-2 p-4" data-testid="suggest-change">
      <h3 className="font-semibold">{t("suggestChangeTitle")}</h3>
      <p className="text-xs text-gray-500 dark:text-gray-400">{t("suggestChangeHint")}</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="text-xs text-gray-500 dark:text-gray-400">{t("stepWho")}</div>
      <PeoplePick people={people} setPeople={setPeople} testid="suggest-people" />
      <label className="block text-xs text-gray-500 dark:text-gray-400" htmlFor="suggest-due">{t("stepDue")}</label>
      <input id="suggest-due" type="date" className="input w-44" value={date} onChange={(e) => setDate(e.target.value)} data-testid="suggest-due" />
      <div>
        <button
          className="btn-primary"
          disabled={busy || (!peopleChanged && !dateChanged)}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              if (peopleChanged) await act.suggest({ kind: "step_people", item_id: item.id, task_id: item.task_id, people });
              if (dateChanged) await act.suggest({ kind: "step_date", item_id: item.id, task_id: item.task_id, due_date: date || null });
              setSent(true);
              await reload();
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
          data-testid="suggest-change-send"
        >
          {t("suggestSend")}
        </button>
      </div>
    </section>
  );
}

/** Anything else, in words. */
export function SuggestNote({ taskId, showId }: { taskId?: string; showId?: string }) {
  const { t } = useI18n();
  const { reload } = useData();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card space-y-2 p-4" data-testid="suggest-note">
      <h3 className="font-semibold">{t("suggestNoteTitle")}</h3>
      {sent ? (
        <Sent onAgain={() => setSent(false)} />
      ) : (
        <>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <textarea dir="auto" rows={3} className="input bidi" placeholder={t("suggestNotePlaceholder")} value={text} onChange={(e) => setText(e.target.value)} aria-label={t("suggestNoteTitle")} data-testid="suggest-note-text" />
          <button
            className="btn-primary"
            disabled={!text.trim() || busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await act.suggest({ kind: "note", task_id: taskId ?? null, show_id: showId ?? null, body: text });
                setText("");
                setSent(true);
                await reload();
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
            data-testid="suggest-note-send"
          >
            {t("suggestSend")}
          </button>
        </>
      )}
    </section>
  );
}

/** One line that says what the suggestion is. */
function useDescribe() {
  const { t } = useI18n();
  const { everyone, tasks } = useData();
  const dateLabel = useDateLabel();
  return (s: Suggestion) => {
    const names = [...s.profile_ids, ...s.crew_ids].map((id) => everyone.find((p) => p.id === id)?.name ?? "?");
    const step = s.item_id ? tasks.flatMap((x) => x.checklist_items).find((i) => i.id === s.item_id) : undefined;
    if (s.kind === "add_step")
      return [fill(t("sugAddStep"), { step: s.body ?? "" }), names.length ? names.join(", ") : null, s.due_date ? dateLabel(s.due_date) : null].filter(Boolean).join(" · ");
    if (s.kind === "step_people") return fill(t("sugPeople"), { step: step?.text ?? "…", who: names.length ? names.join(", ") : t("nobodyYet") });
    if (s.kind === "step_date") return fill(t("sugDate"), { step: step?.text ?? "…", date: s.due_date ? dateLabel(s.due_date) : t("noDate") });
    return s.body ?? "";
  };
}

/** Suggestions with Yes / No thanks for Omar and Shahenda, or their status for whoever made them. */
export function SuggestionList({ list, title, showWhere = true, empty }: { list: Suggestion[]; title: string; showWhere?: boolean; empty?: string }) {
  const { t } = useI18n();
  const canEdit = useCanEdit();
  const { profile } = useAuth();
  const { everyone, tasks, shows, reload } = useData();
  const describe = useDescribe();
  const dateLabel = useDateLabel();
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(s: Suggestion, accept: boolean, r?: string) {
    setBusy(true);
    setError(null);
    try {
      await act.decideSuggestion(s.id, accept, r);
      setReplyFor(null);
      setReply("");
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (list.length === 0 && !empty) return null;
  return (
    <section className="card p-4" data-testid="suggestions">
      <h2 className="mb-2 font-bold">{title} {list.length > 0 && <span className="text-gray-400">{list.filter((s) => s.status === "waiting").length || ""}</span>}</h2>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      {list.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400">{empty}</p>}
      <ul className="space-y-3">
        {list.map((s) => {
          const by = everyone.find((p) => p.id === s.by);
          const task = tasks.find((x) => x.id === s.task_id);
          const show = shows.find((x) => x.id === (s.show_id ?? task?.show_id));
          const where = task ? `/videos/${task.id}${s.item_id ? `?step=${s.item_id}` : ""}` : show ? `/shows/${show.id}` : null;
          const whereLabel = [show?.name, task ? localTitle(task.title, t) : null].filter(Boolean).join(" · ");
          const mine = s.by === profile?.id;
          return (
            <li key={s.id} className="rounded-xl bg-white/50 p-3 ring-1 ring-gray-900/5 dark:bg-white/5 dark:ring-white/10" data-testid="suggestion">
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                {by && <Avatar person={by} size={18} />}
                <span>{mine ? t("sugYou") : fill(t("sugBy"), { who: by?.name ?? "?" })}</span>
                <span>· {dateLabel(s.created_at.slice(0, 10))}</span>
                {showWhere && where && (
                  <Link to={where} className="bidi truncate underline" dir="auto">{whereLabel}</Link>
                )}
              </div>
              <p className="bidi mt-1 text-sm font-medium" dir="auto" data-testid="suggestion-text">{describe(s)}</p>
              {s.status === "waiting" && canEdit ? (
                replyFor === s.id ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input dir="auto" className="input bidi min-w-0 flex-1" placeholder={t("sugReplyPlaceholder")} value={reply} onChange={(e) => setReply(e.target.value)} data-testid="suggestion-reply" />
                    <button className="btn-ghost" disabled={busy} onClick={() => decide(s, false, reply)} data-testid="suggestion-decline-send">{t("sugNoThanks")}</button>
                    <button className="btn-ghost" onClick={() => setReplyFor(null)}>{t("cancel")}</button>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button className="btn-primary" disabled={busy} onClick={() => decide(s, true)} data-testid="suggestion-accept">{s.kind === "note" ? t("sugOk") : t("sugAccept")}</button>
                    <button className="btn-ghost" disabled={busy} onClick={() => setReplyFor(s.id)} data-testid="suggestion-decline">{t("sugNoThanks")}</button>
                  </div>
                )
              ) : (
                <p className="mt-1 text-xs" data-testid="suggestion-status">
                  <span className={`rounded-full px-2 py-0.5 font-semibold ${s.status === "accepted" ? "bg-plus-teal/25" : s.status === "declined" ? "bg-gray-900/10 dark:bg-white/10" : "bg-sports-orange/25"}`}>
                    {t(s.status === "accepted" ? "sugAccepted" : s.status === "declined" ? "sugDeclined" : "sugWaiting")}
                  </span>
                  {s.reply && <span className="bidi ms-2 text-gray-600 dark:text-gray-300" dir="auto">“{s.reply}”</span>}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
