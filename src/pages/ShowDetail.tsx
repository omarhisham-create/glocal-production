import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useData } from "../lib/data";
import { useI18n, type Key, localTitle } from "../lib/i18n";
import { useCanEdit } from "../lib/auth";
import { STAGES, WORK_STAGES, type Brand, type Person, type Show, type Task } from "../lib/types";
import * as act from "../lib/actions";
import { addDays, skipsPre, todayISO } from "../lib/planner";
import { stagePeople } from "../lib/work";
import { stepPeople } from "../components/planner";
import { Spinner } from "../lib/ui";
import { isDone } from "../lib/planner";
import { nowLine } from "../lib/work";
import { Avatar, STAGE_COLOR, fill, useDateLabel, useDueText } from "../components/planner";
import ShowForm from "../components/ShowForm";
import { SuggestNote, SuggestionList, useCanSuggest } from "../components/Suggest";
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
  const { shows, tasks, suggestions, loading, reload } = useData();
  const canSuggest = useCanSuggest();
  const canEdit = useCanEdit();
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [adding, setAdding] = useState(false);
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
  const all = tasks.filter((x) => x.show_id === show.id && !x.is_setup);
  const setup = tasks.find((x) => x.show_id === show.id && x.is_setup);
  // Episodes of a series: videos with no Pre-production steps of their own.
  const eps = all.filter((x) => !x.checklist_items.some((i) => (i.stage ?? "pre") === "pre"));
  const epsDone = eps.filter(isDone);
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
        {show.limited && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="series-count">
            <span className="rounded-full bg-white/20 px-3 py-1 font-semibold">{t("programLimited")}</span>
            {show.planned_episodes ? (
              <span>{fill(t("seriesProgress"), { made: eps.length, n: show.planned_episodes, done: epsDone.length })}</span>
            ) : null}
            {show.planned_episodes && epsDone.length >= show.planned_episodes && <span className="rounded-full bg-plus-teal px-3 py-1 font-bold text-gray-950" data-testid="series-finished">✓ {t("seriesFinished")}</span>}
          </div>
        )}
        <p className="mt-3 text-sm opacity-85">{fill(t("programCounts"), { open: open.length, done: done.length })}</p>
      </header>

      {show.ongoing && <SetupCard show={show} setup={setup} canEdit={canEdit} onError={setError} />}
      <div className="mt-4 space-y-3">
        <SuggestionList list={suggestions.filter((s) => s.show_id === show.id && !s.task_id)} title={t("suggestionsProgram")} showWhere={false} />
        {canSuggest && <SuggestNote showId={show.id} />}
      </div>

      <div className="mt-5 mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{t(show.ongoing ? "episodes" : "videosInProgram")}</h2>
        <span className="text-xs text-gray-500 dark:text-gray-400">{t("tapVideoHint")}</span>
        {canEdit && !show.ongoing && (
          <button className="btn-primary ms-auto" onClick={() => setCreating(true)} data-testid="new-video"><span aria-hidden>+</span> {t("newVideo")}</button>
        )}
        {canEdit && show.ongoing && !adding && !(show.limited && show.planned_episodes && eps.length >= show.planned_episodes) && (
          <button className="btn-primary ms-auto" onClick={() => setAdding(true)} data-testid="add-episodes"><span aria-hidden>+</span> {t("addEpisodes")}</button>
        )}
      </div>
      {adding && <AddEpisodes show={show} episodes={all} made={eps.length} onDone={() => setAdding(false)} onError={setError} />}

      {open.length === 0 ? (
        <div className="card border-dashed p-5 text-sm text-gray-500">{canEdit ? t("noVideosAddOne") : t("noVideosYet")}</div>
      ) : (
        <ul className="space-y-2">
          {open.map((task) => <VideoCard key={task.id} task={task} noPre={skipsPre(task, show.ongoing)} />)}
        </ul>
      )}

      {done.length > 0 && (
        <div className="mt-5">
          <button className="text-sm font-semibold text-gray-600 hover:underline dark:text-gray-300" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
            {showDone ? "▾" : "▸"} {fill(t("publishedVideos"), { n: done.length })}
          </button>
          {showDone && <ul className="mt-2 space-y-2">{done.map((task) => <VideoCard key={task.id} task={task} noPre={skipsPre(task, show.ongoing)} />)}</ul>}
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

function VideoCard({ task, noPre = false }: { task: Task; noPre?: boolean }) {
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
          <span className="bidi min-w-0 flex-1 text-base font-bold" dir="auto">{localTitle(task.title, t)}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${due.tone === "late" && !isDone(task) ? "bg-sports-orange text-gray-950" : "bg-gray-900/5 dark:bg-white/10"}`}>
            {task.due_date ? `${t("goesOut")} ${dateLabel(task.due_date)}` : t("noPublishDate")}
          </span>
        </div>
        {staged && (
          <div className={`mt-3 grid gap-1.5 ${noPre ? "grid-cols-2" : "grid-cols-3"}`} aria-label={t(`stage_${task.stage}` as Key)}>
            {WORK_STAGES.map((s, i) => {
              if (noPre && s === "pre") return null;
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

/** An ongoing program is set up once: scouting, locations, set-ups. Its steps live on a hidden setup task. */
function SetupCard({ show, setup, canEdit, onError }: { show: Show; setup: Task | undefined; canEdit: boolean; onError: (m: string) => void }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const { everyone, reload } = useData();
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const [open, setOpen] = useState(false);
  const steps = setup ? [...setup.checklist_items].sort((a, b) => a.position - b.position) : [];
  const done = steps.filter((s) => s.done).length;
  const finished = steps.length > 0 && done === steps.length;

  async function start() {
    try {
      const id = setup?.id ?? (await act.createTask({ title: `${t("setupTitle")} · ${show.name}`, brand: show.brand, show_id: show.id, kind: "production", stage: "pre", is_setup: true }));
      await reload();
      nav(`/videos/${id}`);
    } catch (e) {
      onError((e as Error).message);
    }
  }

  if (finished && !open) {
    return (
      <section className="card mt-4 flex flex-wrap items-center gap-3 p-4" data-testid="setup-card">
        <span className="rounded-full bg-plus-teal/25 px-3 py-1 text-sm font-semibold" data-testid="setup-finished">✓ {t("setupFinished")}</span>
        <span className="text-sm text-gray-500 dark:text-gray-400">{fill(t("setupKept"), { n: steps.length })}</span>
        <button className="btn-ghost ms-auto" onClick={() => setOpen(true)}>{t("showSetup")}</button>
      </section>
    );
  }
  return (
    <section className="card mt-4 p-4" data-testid="setup-card">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{t("setupHeading")}</h2>
        {finished && <button className="btn-ghost ms-auto" onClick={() => setOpen(false)}>{t("hideSetup")}</button>}
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400">{t("setupHint")}</p>
      {steps.length > 0 && (
        <>
          <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-gray-900/10 dark:bg-white/10">
            <span className="block h-full rounded-full" style={{ width: `${(100 * done) / steps.length}%`, background: STAGE_COLOR.pre }} />
          </span>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{fill(t("stepsDoneOf"), { done, n: steps.length })}</p>
          <ul className="mt-2 divide-y divide-gray-900/5 dark:divide-white/10">
            {steps.map((s) => {
              const who = stepPeople(s, everyone);
              return (
                <li key={s.id}>
                  <Link to={`/videos/${setup!.id}?step=${s.id}`} className="flex flex-wrap items-center gap-2 py-2 text-sm hover:bg-gray-900/5 dark:hover:bg-white/5" data-testid="setup-step">
                    <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 text-[11px] ${s.done ? "border-transparent bg-[color:var(--c)] text-white" : "border-[color:var(--c)]"}`} style={{ "--c": STAGE_COLOR.pre } as React.CSSProperties}>{s.done ? "✓" : ""}</span>
                    <span className={`bidi min-w-0 flex-1 ${s.done ? "text-gray-400 line-through" : "font-medium"}`} dir="auto">{s.text}</span>
                    <span className="flex -space-x-1.5 rtl:space-x-reverse">{who.slice(0, 3).map((p) => <Avatar key={p.id} person={p} size={20} />)}</span>
                    <span className="bidi max-w-40 truncate text-gray-500 dark:text-gray-400" dir="auto">{who.length ? who.map((p) => p.name).join(", ") : t("nobodyYet")}</span>
                    <span className={s.due_date && !s.done && dueText(s.due_date).tone === "late" ? "font-semibold text-red-600" : "text-gray-500 dark:text-gray-400"}>{s.due_date ? dateLabel(s.due_date) : t("noDate")}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {(canEdit || setup) && (
        <button className="btn-ghost mt-2" onClick={start} data-testid="setup-open">
          {setup ? t("openSetup") : `+ ${t("startSetup")}`}
        </button>
      )}
    </section>
  );
}

/** Add a batch of episodes at once: one shoot day for all, post dates spread out, the same people on each. */
function AddEpisodes({ show, episodes, made, onDone, onError }: { show: Show; episodes: Task[]; made: number; onDone: () => void; onError: (m: string) => void }) {
  const { t } = useI18n();
  const { everyone, reload } = useData();
  // Start from the people on the latest episode.
  const last = [...episodes].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const nums = episodes.map((e) => Number(/(\d+)\s*$/.exec(e.title)?.[1] ?? 0));
  const left = show.limited && show.planned_episodes ? show.planned_episodes - made : 0;
  const [count, setCount] = useState(left > 0 ? left : 4);
  const [shoot, setShoot] = useState(addDays(todayISO(), 7));
  const [first, setFirst] = useState((nums.length ? Math.max(...nums) : 0) + 1);
  const [gap, setGap] = useState(7);
  // 0 = all shot on one day (Business Class); 7 or 14 = one episode every week / two weeks (Sports).
  const [every, setEvery] = useState(0);
  const [shooters, setShooters] = useState<Person[]>(last ? stagePeople(last, "production", everyone) : []);
  const [editors, setEditors] = useState<Person[]>(last ? stagePeople(last, "post", everyone) : []);
  const [busy, setBusy] = useState(false);
  const dateLabel = useDateLabel();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!shoot || count < 1) return;
    setBusy(true);
    try {
      for (let i = 0; i < count; i++) {
        const id = await act.createTask({
          title: `${t("episode")} ${first + i}`,
          brand: show.brand,
          show_id: show.id,
          kind: "production",
          stage: "production",
          production_due: addDays(shoot, every * i),
          post_due: every ? addDays(shoot, every * i + gap) : addDays(shoot, gap * (i + 1)),
        });
        for (const p of shooters) await act.addStagePerson(id, "production", p);
        for (const p of editors) await act.addStagePerson(id, "post", p);
      }
      await reload();
      onDone();
    } catch (err) {
      onError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card mb-3 space-y-3 p-4" data-testid="episodes-form">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="ep-count">{t("howManyEpisodes")}</label>
          <input id="ep-count" type="number" min={1} max={20} className="input" value={count} onChange={(e) => setCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
        </div>
        <div className="col-span-2">
          <label className="label" htmlFor="ep-every">{t("howShot")}</label>
          <select id="ep-every" className="input" value={every} onChange={(e) => setEvery(Number(e.target.value))}>
            <option value={0}>{t("shotTogether")}</option>
            <option value={7}>{t("shotWeekly")}</option>
            <option value={14}>{t("shotBiweekly")}</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ep-shoot">{t(every ? "firstShootDay" : "shootDayAll")}</label>
          <input id="ep-shoot" type="date" className="input" value={shoot} onChange={(e) => setShoot(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="ep-first">{t("firstEpisodeNumber")}</label>
          <input id="ep-first" type="number" min={1} className="input" value={first} onChange={(e) => setFirst(Math.max(1, Number(e.target.value) || 1))} />
        </div>
        <div>
          <label className="label" htmlFor="ep-gap">{t(every ? "postAfterShoot" : "postEvery")}</label>
          <select id="ep-gap" className="input" value={gap} onChange={(e) => setGap(Number(e.target.value))}>
            <option value={3}>{t("every3Days")}</option>
            <option value={7}>{t("everyWeek")}</option>
            <option value={14}>{t("every2Weeks")}</option>
          </select>
        </div>
      </div>
      <PeoplePick label={t("stage_production")} id="ep-shooters" people={shooters} setPeople={setShooters} />
      <PeoplePick label={t("stage_post")} id="ep-editors" people={editors} setPeople={setEditors} />
      <p className="text-xs text-gray-500 dark:text-gray-400" data-testid="episodes-preview">
        {fill(t("episodesPreview"), { first: dateLabel(shoot), last: dateLabel(addDays(shoot, every * (count - 1))) })} {t("episodesHint")}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary" disabled={busy} data-testid="episodes-save">{fill(t("addNEpisodes"), { n: count })}</button>
        <button type="button" className="btn-ghost" onClick={onDone}>{t("cancel")}</button>
      </div>
    </form>
  );
}

function PeoplePick({ label, id, people, setPeople }: { label: string; id: string; people: Person[]; setPeople: (p: Person[]) => void }) {
  const { t } = useI18n();
  const { everyone } = useData();
  const left = everyone.filter((p) => !people.some((x) => x.id === p.id));
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid={id}>
      <span className="w-24 text-sm text-gray-500 dark:text-gray-400">{label}</span>
      {people.map((p) => (
        <span key={p.id} className="flex items-center gap-1 rounded-full bg-glocal-cyan/15 py-0.5 pe-2 ps-0.5 text-sm ring-1 ring-glocal-cyan/40">
          <Avatar person={p} size={20} />
          <span className="bidi" dir="auto">{p.name}</span>
          <button type="button" className="ms-0.5 text-gray-400 hover:text-red-600" onClick={() => setPeople(people.filter((x) => x.id !== p.id))} aria-label={`${t("delete")}: ${p.name}`}>✕</button>
        </span>
      ))}
      <select
        id={id + "-add"}
        className="input w-auto py-1 text-sm"
        value=""
        onChange={(e) => {
          const p = everyone.find((x) => x.id === e.target.value);
          if (p) setPeople([...people, p]);
        }}
        aria-label={`${label}: ${t("addSomeone")}`}
      >
        <option value="">+ {t("addSomeone")}</option>
        {left.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  );
}
