import { useMemo, useState } from "react";
import { useAuth, useCanEdit } from "../lib/auth";
import { useData } from "../lib/data";
import { useI18n, type Key } from "../lib/i18n";
import { addDays, byUrgency, focusDate, isDone, lane, nextStage, nextStep, stageItems, todayISO } from "../lib/planner";
import { PRIORITIES, type Priority, type Task } from "../lib/types";
import { BrandTag, Spinner } from "../lib/ui";
import { useMedia } from "../lib/useMedia";
import TaskDrawer from "../components/TaskDrawer";
import { Avatar, CountdownRing, PeopleStack, StageTrack, StepBars, fill, useDateLabel, useDueText, useTaskMoves, stepPerson } from "../components/planner";

const LANE_DOT: Record<Priority, string> = { now: "bg-sports-orange", soon: "bg-glocal-cyan", later: "bg-gray-400" };

export default function Focus() {
  const { t } = useI18n();
  const { profile } = useAuth();
  const { tasks, shows, loading, error } = useData();
  const canEdit = useCanEdit();
  const wide = useMedia("(min-width: 768px)");
  const moves = useTaskMoves();
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const today = todayISO();

  const open = useMemo(() => tasks.filter((x) => !isDone(x)).sort(byUrgency(today)), [tasks, today]);
  const mineList = useMemo(() => open.filter((x) => x.task_assignees.some((a) => a.profile_id === profile?.id) || x.checklist_items.some((i) => !i.done && i.assignee_profile_id === profile?.id)), [open, profile?.id]);
  const [scope, setScope] = useState<"mine" | "all" | null>(null);
  const effScope = scope ?? (mineList.length ? "mine" : "all");
  const list = effScope === "mine" ? mineList : open;

  const [selId, setSelId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const hero = list.find((x) => x.id === selId) ?? list[0];
  const showName = (task: Task) => shows.find((s) => s.id === task.show_id)?.name;

  if (loading) return <Spinner />;

  const weekEnd = addDays(today, 6);
  const thisWeek = list.filter((x) => {
    const d = focusDate(x);
    return d && d <= weekEnd;
  }).length;
  const name = profile?.full_name || profile?.email.split("@")[0] || "";
  const headline = thisWeek === 0 ? t("focusNone") : thisWeek === 1 ? t("focusOne") : fill(t("focusMany"), { n: thisWeek });

  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const late = list.filter((x) => {
    const d = focusDate(x);
    return d && d < today;
  });

  const heroIndex = hero ? list.indexOf(hero) : -1;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 basis-full md:basis-auto md:flex-1">
          <h1 className="text-2xl font-bold leading-tight sm:text-[28px]" data-testid="focus-headline">
            <span className="bidi" dir="auto">{fill(t("hiName"), { name })}</span> {headline}
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{t("focusSub")}</p>
        </div>
        <div className="glass flex rounded-xl p-1" role="tablist" aria-label={t("people")}>
          {(["mine", "all"] as const).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={effScope === s}
              onClick={() => {
                setScope(s);
                setSelId(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${effScope === s ? "bg-glocal text-white dark:bg-white/15" : "text-gray-600 dark:text-gray-300"}`}
              data-testid={`scope-${s}`}
            >
              {s === "mine" ? `${t("mine")} · ${mineList.length}` : `${t("everyone")} · ${open.length}`}
            </button>
          ))}
        </div>
        {canEdit && (
          <button className="btn-primary" onClick={() => setOpenId(null)} data-testid="new-task">
            <span aria-hidden>+</span> {t("newTask")}
          </button>
        )}
      </div>

      {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}

      {!hero ? (
        <div className="card p-10 text-center text-gray-500" data-testid="focus-empty">{t("allClear")}</div>
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          {/* Up next */}
          <section className="card relative min-w-0 flex-[999_1_560px] p-5 sm:p-6" data-testid="hero">
            <div className="flex flex-wrap gap-5">
              <CountdownRing iso={focusDate(hero)} size={wide ? 128 : 96} />
              <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-sports-orange">{t("upNext")}</span>
                  <BrandTag brand={hero.brand} />
                  {showName(hero) && <span className="bidi text-sm text-gray-500 dark:text-gray-400" dir="auto">{showName(hero)}</span>}
                  <span className="ms-auto flex items-center gap-2">
                    <PeopleStack task={hero} />
                    {!wide && list.length > 1 && <span className="text-xs text-gray-500">{fill(t("ofN"), { i: heroIndex + 1, n: list.length })}</span>}
                  </span>
                </div>
                <button className="bidi text-start text-xl font-semibold leading-snug hover:underline sm:text-2xl" dir="auto" onClick={() => setOpenId(hero.id)} data-testid="hero-title">
                  {hero.title}
                </button>
                {hero.kind === "production" ? <StageTrack stage={hero.stage} compact={!wide} /> : null}
                <HeroNext task={hero} canEdit={canEdit} moves={moves} />
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
                  {focusDate(hero) && <span>{dateLabel(focusDate(hero)!)} · {dueText(focusDate(hero)).text}</span>}
                  {hero.task_links.length > 0 && <span>{t("links")}: {hero.task_links.length}</span>}
                  <button className="text-glocal underline-offset-2 hover:underline dark:text-glocal-cyan" onClick={() => setOpenId(hero.id)} data-testid="hero-open">
                    {t("openDetails")}
                  </button>
                  {!wide && list.length > 1 && (
                    <button className="ms-auto font-medium text-glocal dark:text-glocal-cyan" onClick={() => setSelId(list[(heroIndex + 1) % list.length].id)} data-testid="next-card">
                      {t("nextCard")} →
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Next 7 days */}
          <section className="card min-w-0 flex-[1_1_300px] p-4" data-testid="week">
            <h2 className="mb-2 text-sm font-semibold">{t("next7")}</h2>
            <div className={wide ? "flex flex-col gap-1" : "grid grid-cols-7 gap-1"}>
              {wide && late.length > 0 && (
                <DayRow label={t("late")} sub="" items={late} selId={hero.id} onPick={setSelId} tone="late" />
              )}
              {days.map((d, i) =>
                wide ? (
                  <DayRow key={d} label={dateLabel(d, true).split(/[\s,،]+/)[0]} sub={dateLabel(d, false)} items={list.filter((x) => focusDate(x) === d)} selId={hero.id} onPick={setSelId} tone={i === 0 ? "today" : "plain"} />
                ) : (
                  <DayDot key={d} iso={d} items={list.filter((x) => focusDate(x) === d || (i === 0 && late.includes(x)))} selId={hero.id} onPick={setSelId} />
                ),
              )}
            </div>
          </section>
        </div>
      )}

      {/* Now / Soon / Later */}
      {list.length > 0 && (
        <div className="grid gap-3 md:grid-cols-3">
          {PRIORITIES.map((p) => {
            const cards = list.filter((x) => lane(x, today) === p);
            return (
              <section key={p} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-white/50 bg-white/30 p-3 backdrop-blur-md dark:border-white/[0.06] dark:bg-white/[0.03]" data-testid={`lane-${p}`}>
                <h2 className="flex items-baseline gap-2 px-1 text-sm font-semibold">
                  <span className={`h-2 w-2 rounded-full ${LANE_DOT[p]}`} />
                  {t(`priority_${p}` as Key)}
                  <span className="text-xs font-normal text-gray-500 dark:text-gray-400">{t(`laneHint_${p}` as Key)}</span>
                  <span className="ms-auto text-xs tabular-nums text-gray-400">{cards.length}</span>
                </h2>
                {cards.length === 0 && <div className="px-2 py-4 text-center text-xs text-gray-400">{t("emptyColumn")}</div>}
                {cards.map((x) => {
                  const d = focusDate(x);
                  const due = dueText(d);
                  const step = nextStep(x);
                  return (
                    <button
                      key={x.id}
                      onClick={() => {
                        setSelId(x.id);
                        if (!wide) window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      onDoubleClick={() => setOpenId(x.id)}
                      className={`card backdrop-filter-none flex flex-col gap-2 bg-white/75 p-3 text-start transition hover:-translate-y-px dark:bg-white/[0.08] ${hero?.id === x.id ? "border-glocal-cyan/80 ring-1 ring-glocal-cyan/60" : ""}`}
                      data-testid="lane-card"
                      data-task-title={x.title}
                    >
                      <span className="flex w-full items-center gap-2">
                        <BrandTag brand={x.brand} />
                        {showName(x) && <span className="bidi truncate text-xs text-gray-500 dark:text-gray-400" dir="auto">{showName(x)}</span>}
                        {d && (
                          <span className={`ms-auto shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold ${due.tone === "late" || due.tone === "hot" ? "bg-sports-orange/20 text-orange-700 dark:text-orange-300" : "text-gray-500 dark:text-gray-400"}`}>
                            {due.tone === "late" ? t("late") : dateLabel(d)}
                          </span>
                        )}
                      </span>
                      <span className="bidi w-full text-[15px] font-semibold leading-snug" dir="auto">{x.title}</span>
                      <StepBars task={x} />
                      <span className="flex w-full items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                        <span className="min-w-0 truncate">
                          {x.kind === "production" ? t(`stage_${x.stage}` as Key) : t(`status_${x.status}` as Key)}
                          {step ? <span className="bidi" dir="auto"> · {step.text}</span> : null}
                        </span>
                        <span className="ms-auto"><PeopleStack task={x} /></span>
                      </span>
                    </button>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}

      {openId !== undefined && (
        <TaskDrawer
          taskId={openId}
          canEdit={canEdit}
          onClose={() => setOpenId(undefined)}
          onCreated={(id) => {
            setOpenId(id);
            setSelId(id);
          }}
        />
      )}
    </div>
  );
}

function HeroNext({ task, canEdit, moves }: { task: Task; canEdit: boolean; moves: ReturnType<typeof useTaskMoves> }) {
  const { t } = useI18n();
  const { everyone } = useData();
  const dateLabel = useDateLabel();
  const dueText = useDueText();
  const step = nextStep(task);
  const who = step ? stepPerson(step, everyone) : undefined;
  const items = stageItems(task);
  const ns = task.kind === "production" ? nextStage(task.stage) : null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-900/5 bg-white/50 p-3.5 dark:border-white/10 dark:bg-white/[0.06]">
      <div className="min-w-0 flex-[1_1_200px]">
        <div className="text-xs text-gray-500 dark:text-gray-400">
          {t("nextStep")}
          {task.kind === "production" && ` · ${t(`stage_${task.stage}` as Key)}`}
          {items.length > 0 && ` · ${fill(t("stepsOf"), { done: items.filter((i) => i.done).length, total: items.length })}`}
        </div>
        <div className="bidi mt-0.5 font-semibold" dir="auto" data-testid="hero-next">
          {step ? step.text : items.length ? t("allStepsDone") : t("noStepsYet")}
        </div>
        {(who || step?.due_date) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
            {who && (
              <span className="flex items-center gap-1.5" data-testid="hero-next-person">
                <Avatar person={who} size={20} />
                <span className="bidi" dir="auto">{who.name}</span>
              </span>
            )}
            {step?.due_date && (
              <span className={dueText(step.due_date).tone === "late" ? "font-medium text-red-600 dark:text-red-300" : dueText(step.due_date).tone === "hot" ? "font-medium text-orange-700 dark:text-orange-300" : ""} data-testid="hero-next-date">
                {dateLabel(step.due_date)} · {dueText(step.due_date).text}
              </span>
            )}
          </div>
        )}
        <div className="mt-2"><StepBars task={task} /></div>
      </div>
      {canEdit &&
        (step ? (
          <button className="btn-primary" onClick={() => moves.doneStep(task)} data-testid="hero-step-done">{t("stepDone")}</button>
        ) : task.kind === "simple" ? (
          <button className="btn-primary" onClick={() => moves.advance(task)} data-testid="hero-advance">{t("markTaskDone")}</button>
        ) : ns ? (
          <button className="btn-primary" onClick={() => moves.advance(task)} data-testid="hero-advance">
            {fill(t("moveToStage"), { stage: t(`stage_${ns}` as Key) })}
          </button>
        ) : null)}
    </div>
  );
}

function DayRow({ label, sub, items, selId, onPick, tone }: { label: string; sub: string; items: Task[]; selId: string; onPick: (id: string) => void; tone: "today" | "plain" | "late" }) {
  return (
    <div className={`flex min-h-10 items-center gap-3 rounded-xl px-2.5 py-1.5 ${tone === "today" ? "bg-white/60 dark:bg-white/[0.08]" : tone === "late" ? "bg-sports-orange/10" : ""}`} data-testid="day-row">
      <div className="w-16 shrink-0 leading-tight">
        <div className={`text-xs ${tone === "late" ? "font-semibold text-orange-700 dark:text-orange-300" : "text-gray-500 dark:text-gray-400"}`}>{label}</div>
        {sub && <div className="text-sm font-semibold">{sub}</div>}
      </div>
      <div className="flex min-w-0 flex-wrap gap-1.5">
        {items.map((x) => (
          <button
            key={x.id}
            onClick={() => onPick(x.id)}
            dir="auto"
            className={`bidi max-w-[14rem] truncate rounded-lg px-2.5 py-1 text-xs font-semibold text-white ${x.brand === "glocal_sports" ? "bg-sports" : x.brand === "glocal_plus" ? "bg-plus" : x.brand === "general" ? "bg-gray-500" : "bg-glocal-light"} ${selId === x.id ? "ring-2 ring-glocal-cyan" : ""}`}
          >
            {x.title}
          </button>
        ))}
      </div>
    </div>
  );
}

function DayDot({ iso, items, selId, onPick }: { iso: string; items: Task[]; selId: string; onPick: (id: string) => void }) {
  const { lang } = useI18n();
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const loc = lang === "ar" ? "ar-EG" : "en-GB";
  const sel = items.some((x) => x.id === selId);
  return (
    <button
      className={`flex flex-col items-center gap-0.5 rounded-xl py-1.5 ${sel ? "bg-glocal-cyan/25 ring-1 ring-glocal-cyan/70" : "bg-white/50 dark:bg-white/5"}`}
      onClick={() => items[0] && onPick(items[0].id)}
      disabled={!items.length}
      aria-label={date.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" })}
    >
      <span className="text-[10px] text-gray-500 dark:text-gray-400">{date.toLocaleDateString(loc, { weekday: "narrow" })}</span>
      <span className="text-sm font-semibold tabular-nums">{date.toLocaleDateString(loc, { day: "numeric" })}</span>
      <span className="flex h-1.5 gap-0.5">
        {items.slice(0, 3).map((x) => (
          <span key={x.id} className={`h-1.5 w-1.5 rounded-full ${x.brand === "glocal_sports" ? "bg-sports-orange" : "bg-glocal-light dark:bg-violet-300"}`} />
        ))}
      </span>
    </button>
  );
}
