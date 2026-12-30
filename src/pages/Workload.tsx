import { Link } from "react-router-dom";
import { useData } from "../lib/data";
import { useI18n } from "../lib/i18n";
import { todayISO } from "../lib/planner";
import { taskName, workItems } from "../lib/work";
import { Spinner } from "../lib/ui";
import { Avatar, fill, useDateLabel } from "../components/planner";
import { workLabel } from "../components/WeekPlanner";

/** Who has what: everyone, and everything open on their plate. */
export default function Workload() {
  const { t } = useI18n();
  const { tasks, shows, everyone, people, crew, requests, loading } = useData();
  const dateLabel = useDateLabel();
  if (loading) return <Spinner />;
  const today = todayISO();
  const open = workItems(tasks, everyone).filter((w) => !w.done && w.kind !== "out");
  const rows = everyone
    .map((p) => {
      const items = open.filter((w) => w.people.some((x) => x.id === p.id)).sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
      const prof = people.find((x) => x.id === p.id);
      const title = prof?.title ?? crew.find((c) => c.id === p.id)?.title ?? (p.crew ? t("noAccountShort") : "");
      const asked = prof?.access === "approve" ? tasks.flatMap((x) => x.checklist_items).filter((i) => i.needs_approval && i.approval === "waiting").length : 0;
      const reqs = prof?.access === "head" ? requests.filter((r) => r.requested_by === p.id && r.status !== "accepted").length : 0;
      return { p, items, title, asked, reqs, late: items.filter((w) => w.date && w.date < today).length };
    })
    .sort((a, b) => b.items.length - a.items.length);

  return (
    <div className="mx-auto max-w-6xl pb-10" data-testid="workload">
      <h1 className="text-3xl font-extrabold">{t("workload")}</h1>
      <p className="mb-4 mt-1 text-sm text-gray-500">{t("workloadHint")}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => (
          <section key={r.p.id} className="card p-4" data-testid="who-row">
            <div className="flex items-center gap-3">
              <Avatar person={r.p} size={36} />
              <div className="min-w-0 flex-1">
                <div className="bidi truncate font-bold" dir="auto">{r.p.name}</div>
                <div className="truncate text-xs text-gray-500">{r.title}</div>
              </div>
              <div className="text-end">
                <div className="text-2xl font-extrabold leading-none">{r.items.length}</div>
                {r.late > 0 && <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">{fill(t("nLate"), { n: r.late })}</div>}
              </div>
            </div>
            {(r.asked > 0 || r.reqs > 0) && (
              <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">{r.asked ? fill(t("whoAskedOk"), { n: r.asked }) : fill(t("whoRequests"), { n: r.reqs })}</p>
            )}
            <ul className="mt-3 space-y-1">
              {r.items.length === 0 && <li className="text-sm text-gray-400">{t("whoFree")}</li>}
              {r.items.map((w) => (
                <li key={w.key}>
                  <Link to={`/videos/${w.task.id}${w.item ? `?step=${w.item.id}` : ""}`} className="flex items-center gap-2 rounded-lg px-1 py-1 text-sm hover:bg-white/60 dark:hover:bg-white/5">
                    <span className="min-w-0 flex-1">
                      <span className="bidi block truncate font-medium" dir="auto">{workLabel(w, t)}</span>
                      <span className="bidi block truncate text-xs text-gray-500" dir="auto">{taskName(w.task, shows, t)}</span>
                    </span>
                    <span className={`shrink-0 text-xs font-semibold ${w.date && w.date < today ? "text-red-600 dark:text-red-400" : "text-gray-500"}`}>{w.date ? dateLabel(w.date, false) : t("noDate")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
