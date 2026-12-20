import { useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/data";
import { useI18n } from "../lib/i18n";
import { useCanEdit } from "../lib/auth";
import { BRANDS } from "../lib/types";
import { Spinner, brandDot } from "../lib/ui";
import { isDone } from "../lib/planner";
import ShowForm from "../components/ShowForm";

export default function Shows() {
  const { t } = useI18n();
  const { shows, tasks, loading } = useData();
  const canEdit = useCanEdit();
  const [creating, setCreating] = useState(false);
  if (loading) return <Spinner />;

  return (
    <div>
      <div className="mb-4 flex items-center">
        <h1 className="text-xl font-semibold">{t("shows")}</h1>
        {canEdit && (
          <button className="btn-primary ms-auto" onClick={() => setCreating(true)} data-testid="new-show">
            <span aria-hidden>+</span> {t("newShow")}
          </button>
        )}
      </div>
      <div className="space-y-6">
        {BRANDS.filter((b) => b !== "general" || shows.some((s) => s.brand === "general")).map((brand) => {
          const list = shows.filter((s) => s.brand === brand);
          return (
            <section key={brand} data-testid={`brand-${brand}`}>
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-600 dark:text-gray-300">
                <span className={`h-2.5 w-2.5 rounded-full ${brandDot[brand]}`} />
                {t(`brand_${brand}`)}
                <span className="text-gray-400">{list.length}</span>
              </h2>
              {list.length === 0 ? (
                <div className="card border-dashed p-4 text-sm text-gray-400">{t("noShowsYet")}</div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {list.map((s) => {
                    const st = tasks.filter((x) => x.show_id === s.id);
                    const done = st.filter(isDone).length;
                    return (
                      <Link key={s.id} to={`/shows/${s.id}`} className="card block p-3 hover:border-gray-300 dark:hover:border-gray-700" data-testid="show-card">
                        <div className="bidi font-medium" dir="auto">{s.name}</div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                          <span>{t(`format_${s.format}`)}</span>
                          <span>·</span>
                          <span>{t(`show_${s.status}`)}</span>
                          <span className="ms-auto tabular-nums">{t("tasks")}: {st.length}{st.length > 0 && ` · ${t("status_done")}: ${done}`}</span>
                        </div>
                        {s.description && <div className="bidi mt-1.5 line-clamp-2 text-xs text-gray-500" dir="auto">{s.description}</div>}
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {creating && <ShowForm onClose={() => setCreating(false)} />}
    </div>
  );
}
