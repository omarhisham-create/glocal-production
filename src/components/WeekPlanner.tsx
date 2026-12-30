import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useData } from "../lib/data";
import { useI18n, type Key } from "../lib/i18n";
import { addDays, todayISO } from "../lib/planner";
import { WORK_COLOR, taskName, workItems, type WorkItem } from "../lib/work";
import { Avatar, fill, useDateLabel } from "./planner";

/** The work week, Sunday to Thursday. On Friday and Saturday it shows the week coming up. */
export function workWeek(today = todayISO()): string[] {
  const [y, m, d] = today.split("-").map(Number);
  const dow = new Date(y, m - 1, d).getDay(); // 0 = Sunday
  const sunday = dow >= 5 ? addDays(today, 7 - dow) : addDays(today, -dow);
  return [0, 1, 2, 3, 4].map((i) => addDays(sunday, i));
}

export function workLabel(w: WorkItem, t: (k: Key) => string): string {
  return w.kind === "step" ? w.item!.text : w.kind === "shoot" ? t("stage_production") : w.kind === "post" ? t("postDue") : t("goesOut");
}

export default function WeekPlanner() {
  const { t, lang } = useI18n();
  const { profile } = useAuth();
  const { tasks, everyone } = useData();
  const dateLabel = useDateLabel();
  const today = todayISO();
  const days = workWeek(today);
  const [mine, setMine] = useState(false);
  const me = profile!;

  const all = useMemo(() => workItems(tasks, everyone).filter((w) => w.date), [tasks, everyone]);
  const shown = mine ? all.filter((w) => w.people.some((p) => p.id === me.id)) : all;
  const late = shown.filter((w) => !w.done && w.date! < days[0]).sort((a, b) => a.date!.localeCompare(b.date!));
  const weekday = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { weekday: "long" });
  };

  return (
    <section className="card p-4" data-testid="week-planner">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{t("thisWeek")}</h2>
        <span className="text-xs text-gray-500">{dateLabel(days[0], false)} – {dateLabel(days[4], false)}</span>
        <div className="ms-auto flex rounded-full bg-gray-900/5 p-0.5 text-sm dark:bg-white/10" role="radiogroup" aria-label={t("thisWeek")}>
          {[false, true].map((v) => (
            <button key={String(v)} role="radio" aria-checked={mine === v} className={`rounded-full px-3 py-1 ${mine === v ? "bg-white font-semibold shadow dark:bg-white/20" : "text-gray-500"}`} onClick={() => setMine(v)} data-testid={v ? "week-mine" : "week-all"}>
              {t(v ? "weekMine" : "weekEveryone")}
            </button>
          ))}
        </div>
      </div>

      {late.length > 0 && (
        <div className="mb-3 rounded-2xl bg-red-500/10 p-2 ring-1 ring-red-500/30" data-testid="week-late">
          <div className="mb-1 px-1 text-xs font-bold text-red-700 dark:text-red-300">{fill(t("weekLate"), { n: late.length })}</div>
          <ul className="flex flex-wrap gap-1.5">{late.map((w) => <Chip key={w.key} w={w} showDate />)}</ul>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-5">
        {days.map((d) => {
          const list = shown.filter((w) => w.date === d).sort((a, b) => Number(a.done) - Number(b.done) || a.kind.localeCompare(b.kind));
          const isToday = d === today;
          return (
            <div key={d} className={`min-h-[7rem] rounded-2xl p-2 ${isToday ? "bg-glocal-cyan/15 ring-2 ring-glocal-cyan" : "bg-gray-900/[0.03] ring-1 ring-gray-900/5 dark:bg-white/[0.04] dark:ring-white/10"}`} data-testid="week-day" data-date={d}>
              <div className="mb-1.5 px-1">
                <div className="truncate font-bold">{weekday(d)}</div>
                <div className="text-xs text-gray-500">
                  {dateLabel(d, false)}
                  {isToday && <span className="ms-1.5 font-bold uppercase text-glocal dark:text-glocal-cyan">· {t("today")}</span>}
                </div>
              </div>
              {list.length === 0 ? <p className="px-1 text-xs text-gray-400">—</p> : <ul className="space-y-1">{list.map((w) => <Chip key={w.key} w={w} block />)}</ul>}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 px-1 text-[11px] text-gray-500">
        {(["step", "shoot", "post", "out"] as const).map((k) => (
          <span key={k} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: WORK_COLOR[k] }} />{t(k === "step" ? "legendStep" : k === "shoot" ? "stage_production" : k === "post" ? "stage_post" : "goesOut")}</span>
        ))}
      </div>
    </section>
  );
}

function Chip({ w, block = false, showDate = false }: { w: WorkItem; block?: boolean; showDate?: boolean }) {
  const { t } = useI18n();
  const { shows } = useData();
  const dateLabel = useDateLabel();
  const to = `/videos/${w.task.id}${w.item ? `?step=${w.item.id}` : ""}`;
  return (
    <li className={block ? "" : "max-w-full"}>
      <Link to={to} className={`flex items-start gap-1.5 rounded-xl bg-white/70 px-2 py-1.5 text-start text-xs shadow-sm ring-1 ring-gray-900/5 hover:ring-glocal-cyan dark:bg-white/[0.07] dark:ring-white/10 ${w.done ? "opacity-50" : ""}`} data-testid="week-item">
        <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: WORK_COLOR[w.kind] }} />
        <span className="min-w-0 flex-1">
          <span className={`bidi block font-semibold ${w.done ? "line-through" : ""}`} dir="auto">{workLabel(w, t)}</span>
          <span className="bidi block truncate text-gray-500" dir="auto">{taskName(w.task, shows, t)}{showDate && w.date ? ` · ${dateLabel(w.date, false)}` : ""}</span>
        </span>
        {w.people.length > 0 && (
          <span className="flex shrink-0 -space-x-1.5 rtl:space-x-reverse">{w.people.slice(0, 3).map((p) => <Avatar key={p.id} person={p} size={18} />)}</span>
        )}
      </Link>
    </li>
  );
}
