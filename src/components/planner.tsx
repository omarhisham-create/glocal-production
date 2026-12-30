// Small building blocks shared by Focus, the production line and task details.
import { useI18n, type Key } from "../lib/i18n";
import { useData } from "../lib/data";
import { daysUntil, focusDate, initials, isDone, lane, nextStage, nextStep, stageAfterStep, stageItems } from "../lib/planner";
import * as act from "../lib/actions";
import type { ChecklistItem, Person, Stage, Task } from "../lib/types";
import { STAGES } from "../lib/types";

/** Fill {placeholders} in a translated string. */
export function fill(s: string, vars: Record<string, string | number>) {
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}

export function useDateLabel() {
  const { lang } = useI18n();
  return (iso: string, withWeekday = true) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", {
      ...(withWeekday ? { weekday: "short" } : {}),
      day: "numeric",
      month: "short",
    });
  };
}

/** "Due in 3 days" / "2 days late" style text plus how urgent it is. */
export function useDueText() {
  const { t } = useI18n();
  return (iso: string | null) => {
    if (!iso) return { text: t("noDue"), tone: "none" as const, days: null as number | null };
    const n = daysUntil(iso);
    if (n < 0) return { text: n === -1 ? t("lateOne") : fill(t("lateDays"), { n: -n }), tone: "late" as const, days: n };
    if (n === 0) return { text: t("dueToday"), tone: "hot" as const, days: n };
    if (n === 1) return { text: t("dueTomorrow"), tone: "hot" as const, days: n };
    return { text: fill(t("dueInDays"), { n }), tone: n <= 3 ? ("hot" as const) : ("calm" as const), days: n };
  };
}

export const STAGE_COLOR: Record<Stage, string> = {
  pre: "#73c9dd",
  production: "#8c3a91",
  post: "#f17933",
  published: "#37ece0",
};

export function CountdownRing({ iso, size = 120 }: { iso: string | null; size?: number }) {
  const { t } = useI18n();
  const n = iso ? daysUntil(iso) : null;
  const C = 2 * Math.PI * 34;
  const frac = n === null ? 0 : n < 0 ? 1 : Math.max(0.06, 1 - n / 14);
  const color = n === null ? "#9d8fb0" : n <= 3 ? "#f17933" : "#73c9dd";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} data-testid="countdown">
      <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden className="-rotate-90">
        <circle cx="40" cy="40" r="34" fill="none" strokeWidth="7" className="stroke-gray-900/10 dark:stroke-white/10" />
        <circle cx="40" cy="40" r="34" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${C * frac} ${C}`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {n === null ? (
          <span className="px-2 text-xs text-gray-500 dark:text-gray-400">{t("noDue")}</span>
        ) : (
          <>
            <span className="font-bold leading-none tabular-nums" style={{ fontSize: size * 0.26 }}>{Math.abs(n)}</span>
            <span className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-300">
              {n < 0 ? t("daysLate") : n === 0 ? t("dueNow") : n === 1 ? t("dayLeft") : t("daysLeft")}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export function StageTrack({ stage, compact = false }: { stage: Stage; compact?: boolean }) {
  const { t } = useI18n();
  const cur = STAGES.indexOf(stage);
  return (
    <ol className="flex flex-wrap items-center gap-1.5" aria-label={t(`stage_${stage}` as Key)}>
      {STAGES.map((s, i) => (
        <li key={s} className="flex items-center gap-1.5" aria-current={i === cur ? "step" : undefined}>
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${i < cur ? "bg-glocal-cyan" : i === cur ? "bg-sports-orange ring-4 ring-sports-orange/25" : "border-2 border-gray-300 dark:border-white/25"}`}
          />
          {!compact && (
            <span className={`text-xs ${i === cur ? "font-semibold" : "text-gray-500 dark:text-gray-400"}`}>{t(`stage_${s}` as Key)}</span>
          )}
          {i < STAGES.length - 1 && <span className={`h-0.5 w-4 rounded ${i < cur ? "bg-glocal-cyan" : "bg-gray-900/10 dark:bg-white/15"}`} />}
        </li>
      ))}
    </ol>
  );
}

export function StepBars({ task, stage }: { task: Task; stage?: Stage }) {
  const items = stageItems(task, stage);
  if (!items.length) return null;
  const color = task.kind === "simple" ? "#73c9dd" : STAGE_COLOR[stage ?? task.stage];
  return (
    <div className="flex gap-1" aria-hidden>
      {items.map((i) => (
        <span key={i.id} className="h-1.5 flex-1 rounded-full bg-gray-900/10 dark:bg-white/12" style={i.done ? { background: color } : undefined} />
      ))}
    </div>
  );
}

export function Avatar({ person, size = 26 }: { person: Person; size?: number }) {
  // A stable colour per person.
  let h = 0;
  for (const c of person.id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span
      title={person.name}
      className={`inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ring-2 ring-white/80 dark:ring-[#170833] ${person.crew ? "outline-1 outline-dashed outline-offset-1 outline-gray-400" : ""}`}
      style={{ width: size, height: size, background: `hsl(${h} 45% 42%)` }}
    >
      {initials(person.name)}
    </span>
  );
}

/** Everyone on a step. */
export function stepPeople(item: ChecklistItem, everyone: Person[]): Person[] {
  const ids = new Set((item.step_people ?? []).map((s) => s.profile_id ?? s.crew_id));
  return everyone.filter((p) => ids.has(p.id));
}

/** The first person on a step, if any. */
export function stepPerson(item: ChecklistItem, everyone: Person[]): Person | undefined {
  return stepPeople(item, everyone)[0];
}

/** Everyone on a task: team members first, then crew. */
export function taskPeople(task: Task, everyone: Person[]): Person[] {
  const ids = new Set([...task.task_assignees.map((a) => a.profile_id), ...(task.task_crew ?? []).map((c) => c.crew_id)]);
  return everyone.filter((p) => ids.has(p.id));
}

export function PeopleStack({ task, max = 3 }: { task: Task; max?: number }) {
  const { everyone } = useData();
  const list = taskPeople(task, everyone);
  if (!list.length) return null;
  return (
    <span className="flex -space-x-1.5 rtl:space-x-reverse" data-testid="people-stack">
      {list.slice(0, max).map((p) => <Avatar key={p.id} person={p} size={22} />)}
      {list.length > max && <span className="ms-2 text-xs text-gray-500">+{list.length - max}</span>}
    </span>
  );
}

/** Tick the next step / move to the next stage, with optimistic updates. */
export function useTaskMoves() {
  const { patchTask, reload } = useData();
  async function guard(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      alertLess(e);
      await reload();
    }
  }
  return {
    async doneStep(task: Task) {
      const step = nextStep(task);
      if (!step) return;
      const to = stageAfterStep(task, step, true);
      patchTask(task.id, (x) => ({ ...x, ...(to ? { stage: to } : {}), checklist_items: x.checklist_items.map((i) => (i.id === step.id ? { ...i, done: true } : i)) }));
      await guard(async () => {
        await act.updateChecklistItem(step.id, { done: true });
        if (to) await act.updateTask(task.id, { stage: to });
      });
    },
    async setStage(task: Task, stage: Stage) {
      if (stage === task.stage) return;
      patchTask(task.id, (x) => ({ ...x, stage }));
      await guard(() => act.updateTask(task.id, { stage }));
    },
    async advance(task: Task) {
      if (task.kind === "simple") {
        patchTask(task.id, (x) => ({ ...x, status: "done" }));
        await guard(() => act.updateTask(task.id, { status: "done" }));
        return;
      }
      const n = nextStage(task.stage);
      if (n) await this.setStage(task, n);
    },
  };
}

function alertLess(e: unknown) {
  // Errors here are rare (permissions are checked before showing buttons); log for debugging.
  console.error(e);
}

export { daysUntil, focusDate, isDone, lane };
