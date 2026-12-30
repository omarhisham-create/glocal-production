import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth, useCanEdit } from "../lib/auth";
import { useData } from "../lib/data";
import { useI18n, type Key } from "../lib/i18n";
import * as act from "../lib/actions";
import { actionField, parseMind, type MindResult } from "../lib/mind";
import { addDays, byUrgency, daysUntil, focusDate, isDone, nextStep, todayISO } from "../lib/planner";
import type { ChecklistItem, Person, Task } from "../lib/types";
import { BrandTag, Spinner } from "../lib/ui";
import { Avatar, STAGE_COLOR, fill, stepPerson, useDateLabel } from "../components/planner";
import TaskDrawer from "../components/TaskDrawer";

const CARD_BG: Record<string, string> = {
  glocal: "from-[#8c3a91] to-[#4e1f50]",
  glocal_sports: "from-[#0b6b43] to-[#03482c]",
  glocal_plus: "from-[#0a5a9c] to-[#01203f]",
  general: "from-[#5b4b73] to-[#2c2140]",
};

export default function Home() {
  const { t } = useI18n();
  const { profile } = useAuth();
  const canEdit = useCanEdit();
  const { tasks, people, requests, loading } = useData();
  const [openId, setDrawer] = useState<string | null | undefined>(undefined);
  const goTo = useNavigate();
  // A video opens on its own page; the drawer is only for making a new one.
  const setOpenId = (id: string | null | undefined) => (typeof id === "string" ? goTo(`/videos/${id}`) : setDrawer(id as never));
  const today = todayISO();
  const me = profile!;
  const myName = me.full_name || me.email.split("@")[0];
  const isHead = me.access === "head";
  const isApprover = me.access === "approve";

  const open = useMemo(() => tasks.filter((x) => !isDone(x)), [tasks]);
  const mySteps = useMemo(
    () =>
      open
        .flatMap((task) => task.checklist_items.filter((i) => !i.done && i.assignee_profile_id === me.id).map((i) => ({ task, item: i })))
        .sort((a, b) => (a.item.due_date ?? "9999").localeCompare(b.item.due_date ?? "9999")),
    [open, me.id],
  );
  // Next moves: my own work first, then (for Omar and Shahenda) the most urgent of the rest.
  const moves = useMemo(() => {
    const mine = new Set(mySteps.map((s) => s.task.id));
    const sorted = [...open].sort(byUrgency(today));
    const first = sorted.filter((x) => mine.has(x.id) || x.task_assignees.some((a) => a.profile_id === me.id));
    const rest = canEdit || isApprover || isHead || me.access === "suggest" ? sorted.filter((x) => !first.includes(x)) : [];
    return [...first, ...rest].slice(0, 3);
  }, [open, mySteps, canEdit, isApprover, isHead, me.access, me.id, today]);

  const waitingGalal = useMemo(
    () => tasks.flatMap((task) => task.checklist_items.filter((i) => i.needs_approval && i.approval === "waiting").map((i) => ({ task, item: i }))),
    [tasks],
  );
  const waitingYes = requests.filter((r) => r.status === "waiting" || (r.status === "not_now" && (r.back_on ?? "") <= today));
  const myRequests = requests.filter((r) => r.requested_by === me.id).slice().reverse();

  // This week: steps with a date from today to 6 days on, plus late ones.
  const week = useMemo(() => {
    const end = addDays(today, 6);
    const all = tasks.flatMap((x) => x.checklist_items).filter((i) => i.due_date && i.due_date <= end);
    return {
      done: all.filter((i) => i.done && i.due_date! >= today).length,
      onTrack: all.filter((i) => !i.done && i.due_date! >= today).length,
      late: all.filter((i) => !i.done && i.due_date! < today).length,
    };
  }, [tasks, today]);

  if (loading) return <Spinner />;

  const greeting = isHead
    ? fill(t(mySteps.length ? "helloHead" : "helloTeamNone"), { name: myName, n: mySteps.length })
    : (() => {
        const n = open.filter((x) => x.kind === "production" && x.production_due && daysUntil(x.production_due, today) >= 0 && daysUntil(x.production_due, today) <= 7).length;
        return fill(t(n === 0 ? "helloTeamNone" : n === 1 ? "helloTeamOne" : "helloTeam"), { name: myName, n });
      })();

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <div className="min-w-0 space-y-5">
        <header>
          <div className="text-xs font-bold uppercase tracking-wider text-glocal dark:text-glocal-cyan">
            {me.title || t(`access_${me.access}` as Key)}
          </div>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl" data-testid="home-hello">{greeting}</h1>
        </header>

        {me.access === "admin" && <MindBox />}

        {isHead && (
          <div className="card flex flex-wrap items-center gap-3 p-4">
            <div className="flex-1 text-sm">{t("headAskBanner")}</div>
            <Link to="/request" className="btn-primary" data-testid="home-request">{t("requestVideo")}</Link>
          </div>
        )}

        <section>
          <h2 className="mb-2 text-lg font-bold">{t("nextMoves")} <span className="text-xs font-normal text-gray-500">{t("nextMovesHint")}</span></h2>
          {moves.length === 0 ? (
            <div className="card p-4 text-sm text-gray-500">{t("allClear")}</div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              {moves.map((task) => (
                <MoveCard key={task.id} task={task} onOpen={() => setOpenId(task.id)} />
              ))}
            </div>
          )}
        </section>

        {(mySteps.length > 0 || isHead) && (
          <section className="card p-4">
            <h2 className="mb-2 font-bold">{t("askedOfYou")}</h2>
            {mySteps.length === 0 ? (
              <p className="text-sm text-gray-500">{t("nothingAsked")}</p>
            ) : (
              <ul className="space-y-1">
                {mySteps.slice(0, 8).map(({ task, item }) => (
                  <StepRow key={item.id} task={task} item={item} onOpen={() => goTo(`/videos/${task.id}?step=${item.id}`)} />
                ))}
              </ul>
            )}
          </section>
        )}

        {isApprover && (
          <section className="card p-4" data-testid="home-galal">
            <h2 className="mb-2 font-bold">{t("waitingYourOk")} <span className="text-gray-400">{waitingGalal.length}</span></h2>
            {waitingGalal.length === 0 ? (
              <p className="text-sm text-gray-500">{t("nothingWaiting")}</p>
            ) : (
              <ul className="space-y-1">
                {waitingGalal.map(({ task, item }) => (
                  <StepRow key={item.id} task={task} item={item} onOpen={() => goTo(`/videos/${task.id}?step=${item.id}`)} />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      <aside className="space-y-4">
        {!isHead && (
          <section className="card p-4">
            <div className="mb-2 flex items-baseline"><h2 className="font-bold">{t("thisWeek")}</h2></div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat n={week.done} label={t("statDone")} tone="text-plus-teal" />
              <Stat n={week.onTrack} label={t("statOnTrack")} tone="text-glocal-cyan" />
              <Stat n={week.late} label={t("statLate")} tone="text-sports-orange" />
            </div>
          </section>
        )}

        {canEdit && (
          <section className="card p-4" data-testid="home-waiting-yes">
            <div className="mb-2 flex items-baseline">
              <h2 className="font-bold">{t("waitingYourYes")}</h2>
              <Link to="/requests" className="ms-auto text-sm text-glocal dark:text-glocal-cyan">{t("open")} →</Link>
            </div>
            {waitingYes.length === 0 ? (
              <p className="text-sm text-gray-500">{t("nothingWaiting")}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {waitingYes.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-sports-orange" />
                    <span className="bidi min-w-0 flex-1 truncate" dir="auto">{nameOf(people, r.requested_by)} · {r.title}</span>
                    <span className="shrink-0 text-xs text-gray-500">{t(`brand_${r.brand}`)}</span>
                  </li>
                ))}
              </ul>
            )}
            {waitingGalal.length > 0 && <p className="mt-2 text-xs text-gray-500">{fill(t("waitingOnGalal"), { n: waitingGalal.length })}</p>}
          </section>
        )}

        {isHead && (
          <section className="card p-4">
            <div className="mb-2 flex items-baseline">
              <h2 className="font-bold">{t("yourRequests")}</h2>
              <Link to="/request" className="ms-auto text-sm text-glocal dark:text-glocal-cyan">{t("requestVideo")} →</Link>
            </div>
            {myRequests.length === 0 ? (
              <p className="text-sm text-gray-500">{t("noRequestsYet")}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {myRequests.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${r.status === "accepted" ? "bg-plus-teal" : "bg-sports-orange"}`} />
                    <span className="bidi min-w-0 flex-1 truncate" dir="auto">{r.title}</span>
                    <span className="shrink-0 text-xs text-gray-500">{t(r.status === "accepted" ? "reqInPlan" : "reqWaiting")}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {!isHead && <WhoHasWhat onOpen={(id) => setOpenId(id)} />}
      </aside>

      {openId !== undefined && <TaskDrawer taskId={openId} canEdit={canEdit} onClose={() => setDrawer(undefined as never)} onCreated={(id) => setOpenId(id)} />}
    </div>
  );
}

function nameOf(people: { id: string; full_name: string | null; email: string }[], id: string) {
  const p = people.find((x) => x.id === id);
  return p ? p.full_name || p.email.split("@")[0] : "";
}

function Stat({ n, label, tone }: { n: number; label: string; tone: string }) {
  return (
    <div className="rounded-xl bg-gray-900/5 py-2 dark:bg-white/5">
      <div className={`text-2xl font-extrabold ${tone}`}>{n}</div>
      <div className="text-[11px] text-gray-500 dark:text-gray-400">{label}</div>
    </div>
  );
}

function MoveCard({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { t } = useI18n();
  const { shows } = useData();
  const dateLabel = useDateLabel();
  const d = focusDate(task);
  const days = d ? daysUntil(d) : null;
  const step = nextStep(task);
  const items = task.kind === "production" ? task.checklist_items.filter((i) => (i.stage ?? "pre") === task.stage) : task.checklist_items;
  const done = items.filter((i) => i.done).length;
  const show = shows.find((s) => s.id === task.show_id);
  return (
    <button onClick={onOpen} className={`group rounded-3xl bg-gradient-to-br ${CARD_BG[task.brand]} p-4 text-start text-white shadow-lg ring-1 ring-white/15 transition hover:-translate-y-0.5`} data-testid="move-card">
      <div className="flex items-center gap-2 text-xs">
        <BrandTag brand={task.brand} />
        {show && <span className="opacity-80">{t(`format_${show.format}`)}</span>}
      </div>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-4xl font-extrabold leading-none">{days === null ? "–" : Math.abs(days)}</span>
        <span className="text-sm opacity-90">{days === null ? t("noDate") : days < 0 ? t("daysLate") : days === 1 ? t("dayLeft") : t("daysLeft")}</span>
      </div>
      {show && <div className="bidi mt-1 text-xs opacity-80" dir="auto">{show.name}</div>}
      <div className="bidi mt-2 font-bold leading-snug" dir="auto">{task.title}</div>
      <div className="bidi mt-0.5 truncate text-xs opacity-85" dir="auto">
        {step ? `${t("next")}: ${step.text}${step.due_date ? ` · ${dateLabel(step.due_date, false)}` : ""}` : task.kind === "production" ? t(`stage_${task.stage}` as Key) : ""}
      </div>
      {items.length > 0 && (
        <div className="mt-3 flex items-center gap-2 text-xs">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25">
            <span className="block h-full rounded-full bg-plus-teal" style={{ width: `${(done / items.length) * 100}%` }} />
          </span>
          <span className="tabular-nums" dir="ltr">{done}/{items.length}</span>
        </div>
      )}
    </button>
  );
}

function StepRow({ task, item, onOpen }: { task: Task; item: ChecklistItem; onOpen: () => void }) {
  const { t } = useI18n();
  const dateLabel = useDateLabel();
  const late = item.due_date && item.due_date < todayISO();
  return (
    <li>
      <button onClick={onOpen} className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-start hover:bg-white/60 dark:hover:bg-white/5" data-testid="asked-row">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STAGE_COLOR[item.stage ?? "pre"] }} />
        <span className="min-w-0 flex-1">
          <span className="bidi block truncate text-sm font-medium" dir="auto">{item.text}</span>
          <span className="bidi block truncate text-xs text-gray-500" dir="auto">{task.title}{item.needs_approval && item.approval === "waiting" ? ` · ${t("okWaiting")}` : ""}</span>
        </span>
        {item.due_date && <span className={`shrink-0 text-xs font-semibold ${late ? "text-sports-orange" : "text-gray-500"}`}>{dateLabel(item.due_date, false)}</span>}
      </button>
    </li>
  );
}

/** Everyone, what they have on, and what's asked of them. Tap a name to see it all. */
function WhoHasWhat({ onOpen }: { onOpen: (taskId: string) => void }) {
  const { t } = useI18n();
  const { tasks, everyone, people, crew, requests } = useData();
  const [openP, setOpenP] = useState<string | null>(null);
  const dateLabel = useDateLabel();
  const today = todayISO();
  const rows = everyone.map((p: Person) => {
    const steps = tasks
      .filter((x) => !isDone(x))
      .flatMap((task) => task.checklist_items.filter((i) => !i.done && stepPerson(i, everyone)?.id === p.id).map((i) => ({ task, item: i })))
      .sort((a, b) => (a.item.due_date ?? "9999").localeCompare(b.item.due_date ?? "9999"));
    const prof = people.find((x) => x.id === p.id);
    const title = prof?.title ?? crew.find((c) => c.id === p.id)?.title ?? (p.crew ? t("noAccountShort") : "");
    const asked = prof?.access === "approve" ? tasks.flatMap((x) => x.checklist_items).filter((i) => i.needs_approval && i.approval === "waiting").length : 0;
    const reqs = prof?.access === "head" ? requests.filter((r) => r.requested_by === p.id && r.status !== "accepted").length : 0;
    return { p, steps, title, asked, reqs, late: steps.filter((s) => s.item.due_date && s.item.due_date < today).length };
  });
  const max = Math.max(1, ...rows.map((r) => r.steps.length));
  return (
    <section className="card p-4" data-testid="who-has-what">
      <h2 className="mb-2 font-bold">{t("whoHasWhat")} <span className="text-xs font-normal text-gray-500">{t("whoHasWhatHint")}</span></h2>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.p.id}>
            <button className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-start hover:bg-white/60 dark:hover:bg-white/5" onClick={() => setOpenP(openP === r.p.id ? null : r.p.id)} aria-expanded={openP === r.p.id} data-testid="who-row">
              <Avatar person={r.p} size={30} />
              <span className="min-w-0 flex-1">
                <span className="bidi block truncate text-sm font-semibold" dir="auto">{r.p.name} <span className="text-xs font-normal text-gray-500">{r.title}</span></span>
                <span className="bidi block truncate text-xs text-gray-500" dir="auto">
                  {r.asked ? fill(t("whoAskedOk"), { n: r.asked }) : r.steps[0] ? r.steps[0].item.text : r.reqs ? fill(t("whoRequests"), { n: r.reqs }) : t("whoFree")}
                </span>
              </span>
              <span className="h-1.5 w-12 shrink-0 overflow-hidden rounded-full bg-gray-900/10 dark:bg-white/10">
                <span className={`block h-full rounded-full ${r.late ? "bg-sports-orange" : "bg-glocal-cyan"}`} style={{ width: `${(r.steps.length / max) * 100}%` }} />
              </span>
              <span className="w-4 shrink-0 text-end text-xs tabular-nums text-gray-500">{r.steps.length}</span>
            </button>
            {openP === r.p.id && (
              <ul className="mb-1 ms-10 space-y-0.5 border-s border-gray-900/10 ps-2 dark:border-white/10">
                {r.steps.length === 0 && <li className="text-xs text-gray-500">{t("whoFree")}</li>}
                {r.steps.map(({ task, item }) => (
                  <li key={item.id}>
                    <button className="flex w-full gap-2 py-0.5 text-start text-xs hover:underline" onClick={() => onOpen(task.id)}>
                      <span className="bidi min-w-0 flex-1 truncate" dir="auto">{item.text} · {task.title}</span>
                      {item.due_date && <span className={item.due_date < today ? "text-sports-orange" : "text-gray-500"}>{dateLabel(item.due_date, false)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Omar's box: type it like a message, the app files it. */
function MindBox() {
  const { t } = useI18n();
  const { shows, tasks, ideas, reload } = useData();
  const dateLabel = useDateLabel();
  const [text, setText] = useState("");
  const [res, setRes] = useState<MindResult | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [party, setParty] = useState(false);
  const today = todayISO();

  function go(e?: React.FormEvent) {
    e?.preventDefault();
    if (!text.trim()) return;
    setMsg(null);
    setRes(parseMind(text, shows, tasks));
  }

  async function confirm(r: Extract<MindResult, { kind: "plan" }>) {
    setBusy(true);
    try {
      const field = actionField[r.action];
      if (r.task) await act.updateTask(r.task.id, { [field]: r.date });
      else await act.createTask({ title: `${r.show.name} · ${t("newEpisode")}`, brand: r.show.brand, show_id: r.show.id, kind: "production", stage: "pre", [field]: r.date });
      await reload();
      setMsg(fill(t("mindDone"), { what: `${r.task?.title ?? r.show.name}`, action: t(`mind_${r.action}` as Key), day: dateLabel(r.date) }));
      setParty(true);
      setTimeout(() => setParty(false), 1200);
      setText("");
      setRes(null);
    } catch (err) {
      setMsg((err as Error).message);
    }
    setBusy(false);
  }

  async function keepIdea(s: string) {
    setBusy(true);
    try {
      await act.addIdea(s);
      await reload();
      setMsg(t("mindIdeaSaved"));
      setText("");
      setRes(null);
    } catch (err) {
      setMsg((err as Error).message);
    }
    setBusy(false);
  }

  const days = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(today, n));
  return (
    <section className="card relative p-4" data-testid="mind-box">
      <form onSubmit={go}>
        <label className="mb-2 block font-bold" htmlFor="mind">{t("mindTitle")}</label>
        <div className="flex gap-2">
          <input id="mind" dir="auto" className="input bidi flex-1 text-base" placeholder={t("mindPlaceholder")} value={text} onChange={(e) => { setText(e.target.value); setRes(null); }} data-testid="mind-input" />
          <button className="btn-primary px-5" type="submit" disabled={!text.trim()} data-testid="mind-go">{t("go")}</button>
        </div>
      </form>
      {res?.kind === "plan" && (
        <div className="mt-3 rounded-2xl bg-glocal-cyan/15 p-3 text-sm" data-testid="mind-plan">
          <div className="bidi" dir="auto">
            {fill(t("mindWillDo"), { what: res.task?.title ?? `${res.show.name} · ${t("newEpisode")}`, action: t(`mind_${res.action}` as Key), day: dateLabel(res.date) })}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => confirm(res)} data-testid="mind-confirm">{t("doIt")}</button>
            <button className="btn-ghost" onClick={() => setRes(null)}>{t("cancel")}</button>
          </div>
        </div>
      )}
      {res?.kind === "needDay" && (
        <div className="mt-3 rounded-2xl bg-glocal-cyan/15 p-3 text-sm" data-testid="mind-day">
          <div className="bidi mb-2" dir="auto">{fill(t("mindWhichDay"), { what: res.show.name })}</div>
          <div className="flex flex-wrap gap-1.5">
            {days.map((d) => (
              <button key={d} className="btn-ghost border border-gray-900/10 px-2.5 py-1 text-xs dark:border-white/15" onClick={() => setRes({ ...res, kind: "plan", date: d })}>{dateLabel(d, false)}</button>
            ))}
          </div>
        </div>
      )}
      {res?.kind === "idea" && (
        <div className="mt-3 rounded-2xl bg-sports-orange/15 p-3 text-sm" data-testid="mind-idea">
          <div>{t("mindNoProgram")}</div>
          <div className="mt-2 flex gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => keepIdea(res.text)} data-testid="mind-keep-idea">{t("keepAsIdea")}</button>
            <button className="btn-ghost" onClick={() => setRes(null)}>{t("cancel")}</button>
          </div>
        </div>
      )}
      {msg && <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300" data-testid="mind-msg">{msg}</p>}
      {ideas.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-gray-500">{fill(t("ideasShelf"), { n: ideas.length })}</summary>
          <ul className="mt-1 space-y-1">
            {ideas.map((i) => (
              <li key={i.id} className="flex items-center gap-2">
                <span className="bidi flex-1" dir="auto">{i.text}</span>
                <button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={async () => { await act.deleteIdea(i.id); await reload(); }} aria-label={t("delete")}>✕</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {party && <MiniBurst />}
    </section>
  );
}

function MiniBurst() {
  return (
    <span className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
      {["#37ece0", "#f17933", "#c56fcb", "#73c9dd", "#fff", "#37ece0", "#f17933", "#c56fcb"].map((c, i) => {
        const a = (i / 8) * Math.PI * 2;
        return <span key={i} className="burst-bit absolute h-2 w-2 rounded-sm" style={{ background: c, ["--bx" as string]: `${Math.cos(a) * 80}px`, ["--by" as string]: `${Math.sin(a) * 50}px` }} />;
      })}
    </span>
  );
}
