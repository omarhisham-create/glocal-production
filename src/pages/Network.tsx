import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth, useCanEdit } from "../lib/auth";
import { useData } from "../lib/data";
import { useI18n, type Key, localTitle } from "../lib/i18n";
import { focusDate, isDone } from "../lib/planner";
import { nowLine } from "../lib/work";
import { PLATFORMS, type Platform, type Show, type Task } from "../lib/types";
import { Spinner } from "../lib/ui";
import { STAGE_COLOR, taskPeople, useDateLabel } from "../components/planner";
import ShowForm from "../components/ShowForm";
import TaskDrawer from "../components/TaskDrawer";

const TAB_ON: Record<Platform, string> = {
  glocal: "bg-[#8c3a91] text-white ring-2 ring-glocal-cyan",
  glocal_sports: "bg-[#0b6b43] text-white ring-2 ring-sports-orange",
  glocal_plus: "bg-[#0a5a9c] text-white ring-2 ring-plus-teal",
};
const PANEL: Record<Platform, string> = {
  glocal: "from-[#8c3a91]/85 to-[#4e1f50]/85",
  glocal_sports: "from-[#0b6b43]/85 to-[#03482c]/85",
  glocal_plus: "from-[#0a5a9c]/85 to-[#01203f]/85",
};

function lastPlatform(): Platform {
  try {
    const v = localStorage.getItem("platform");
    if (v && (PLATFORMS as string[]).includes(v)) return v as Platform;
  } catch {
    /* ignore */
  }
  return "glocal";
}

/** One platform at a time: Long, Short and Standalone videos. Tap a row for its steps. */
export default function Network() {
  const { t } = useI18n();
  const { profile } = useAuth();
  const canEdit = useCanEdit();
  const { shows, tasks, loading } = useData();
  const locked = profile?.platform ?? null;
  const [pick, setPick] = useState<Platform>(lastPlatform);
  const [adding, setAdding] = useState<null | "menu" | "program">(null);
  const [openId, setDrawer] = useState<string | null | undefined>(undefined);
  const goTo = useNavigate();
  // A video opens on its own page; the drawer is only for making a new one.
  const setOpenId = (id: string | null | undefined) => (typeof id === "string" ? goTo(`/videos/${id}`) : setDrawer(id as never));
  if (loading) return <Spinner />;
  const plat = locked ?? pick;
  const choose = (p: Platform) => {
    setPick(p);
    try {
      localStorage.setItem("platform", p);
    } catch {
      /* ignore */
    }
  };

  const progs = shows.filter((s) => s.brand === plat);
  const standalone = tasks.filter((x) => x.brand === plat && !x.show_id && !isDone(x));
  const sections: { key: Key; shows: Show[]; videos: Task[] }[] = [
    { key: "longFormat", shows: progs.filter((s) => s.format === "long"), videos: [] },
    { key: "shortFormat", shows: progs.filter((s) => s.format === "short"), videos: [] },
    { key: "standaloneVideos", shows: [], videos: standalone },
  ];
  const count = progs.length + standalone.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t("platform")}>
        {(locked ? [locked] : PLATFORMS).map((p) => (
          <button
            key={p}
            role="tab"
            aria-selected={p === plat}
            onClick={() => choose(p)}
            className={`rounded-2xl px-5 py-2.5 text-base font-bold transition ${p === plat ? TAB_ON[p] : "bg-white/60 text-gray-700 hover:bg-white dark:bg-white/10 dark:text-gray-200 dark:hover:bg-white/15"}`}
            data-testid={`tab-${p}`}
          >
            {t(`brand_${p}`)}
          </button>
        ))}
        {locked && (
          <Link to="/request" className="btn-primary ms-auto" data-testid="network-request">{t("requestVideo")}</Link>
        )}
      </div>

      <section className={`rounded-3xl bg-gradient-to-br ${PANEL[plat]} p-4 text-white shadow-xl ring-1 ring-white/15 sm:p-6`} data-testid="network-panel">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-3xl font-extrabold">{t(`brand_${plat}`)}</h1>
          <span className="text-sm opacity-85">{t("networkCount").replace("{n}", String(count))}</span>
          {canEdit && (
            <div className="relative ms-auto">
              <button className="rounded-xl bg-white/15 px-3 py-2 text-sm font-semibold ring-1 ring-white/25 hover:bg-white/25" onClick={() => setAdding(adding ? null : "menu")} data-testid="network-add">+ {t("addProgramOrVideo")}</button>
              {adding === "menu" && (
                <div className="absolute end-0 z-10 mt-1 w-56 overflow-hidden rounded-xl bg-white text-gray-900 shadow-xl dark:bg-[#24123f] dark:text-white">
                  <button className="block w-full px-3 py-2 text-start text-sm hover:bg-gray-100 dark:hover:bg-white/10" onClick={() => setAdding("program")} data-testid="add-program">{t("addProgram")}</button>
                  <button className="block w-full px-3 py-2 text-start text-sm hover:bg-gray-100 dark:hover:bg-white/10" onClick={() => { setAdding(null); setOpenId(null); }} data-testid="add-standalone">{t("addStandalone")}</button>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="mt-4 space-y-5">
          {sections.map((sec) =>
            sec.shows.length === 0 && sec.videos.length === 0 && !(sec.key === "standaloneVideos" && canEdit) ? null : (
              <div key={sec.key}>
                <div className="mb-1.5 text-xs font-bold uppercase tracking-wider opacity-80">{t(sec.key)}</div>
                <ul className="space-y-1.5">
                  {sec.shows.map((s) => (
                    <ProgramRow key={s.id} show={s} />
                  ))}
                  {sec.videos.map((v) => (
                    <VideoRow key={v.id} task={v} onOpen={() => setOpenId(v.id)} />
                  ))}
                  {sec.key === "standaloneVideos" && sec.videos.length === 0 && <li className="text-sm opacity-70">{t("noStandalone")}</li>}
                </ul>
              </div>
            ),
          )}
          {count === 0 && <p className="text-sm opacity-80">{t("networkEmpty")}</p>}
        </div>
      </section>

      {adding === "program" && <ShowForm defaultBrand={plat} onClose={() => setAdding(null)} />}
      {openId !== undefined && (
        <TaskDrawer taskId={openId} canEdit={canEdit} defaults={{ brand: plat, show_id: null, kind: "production" }} onClose={() => setDrawer(undefined as never)} onCreated={(id) => setOpenId(id)} />
      )}
    </div>
  );
}

function Row({ title, stage, step, who, due }: { title: string; stage: Task["stage"] | null; step: string; who: string; due: string | null }) {
  const { t } = useI18n();
  const dateLabel = useDateLabel();
  return (
    <>
      <span className="bidi min-w-[8rem] flex-1 font-semibold sm:flex-none sm:basis-56" dir="auto">{title}</span>
      {stage && (
        <span className="rounded-full px-2 py-0.5 text-[11px] font-bold text-gray-950" style={{ background: STAGE_COLOR[stage] }}>{t(`stage_${stage}` as Key)}</span>
      )}
      <span className="bidi hidden min-w-0 flex-1 truncate text-sm opacity-85 sm:block" dir="auto">{step}</span>
      <span className="bidi hidden w-28 truncate text-end text-xs opacity-80 md:block" dir="auto">{who}</span>
      <span className="w-20 shrink-0 text-end text-sm font-semibold">{due ? dateLabel(due, false) : ""}</span>
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 opacity-70 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>
    </>
  );
}

function ProgramRow({ show }: { show: Show }) {
  const { tasks, everyone } = useData();
  const { t } = useI18n();
  const cur = tasks.filter((x) => x.show_id === show.id && !x.is_setup && !isDone(x)).sort((a, b) => (focusDate(a) ?? "9999").localeCompare(focusDate(b) ?? "9999"))[0];
  const now = cur ? nowLine(cur, everyone) : null;
  const who = now?.people.length ? now.people.map((p) => p.name).join(", ") : cur ? taskPeople(cur, everyone).map((p) => p.name).join(", ") : "";
  const what = now?.kind === "step" ? now.text : now?.kind === "shoot" ? t("stage_production") : now?.kind === "post" ? t("stage_post") : null;
  return (
    <li>
      <Link to={`/shows/${show.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-black/20 px-4 py-3 ring-1 ring-white/10 hover:bg-black/30" data-testid="program-row">
        <Row title={show.name} stage={cur?.kind === "production" ? cur.stage : null} step={cur ? (what ? `${what} · ${localTitle(cur.title, t)}` : localTitle(cur.title, t)) : t("nothingInProgress")} who={who} due={cur ? now?.date ?? focusDate(cur) : null} />
      </Link>
    </li>
  );
}

function VideoRow({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { everyone } = useData();
  const { t } = useI18n();
  const now = nowLine(task, everyone);
  const who = now.people.length ? now.people.map((p) => p.name).join(", ") : taskPeople(task, everyone).map((p) => p.name).join(", ");
  const what = now.kind === "step" ? now.text ?? "" : now.kind === "shoot" ? t("stage_production") : now.kind === "post" ? t("stage_post") : "";
  return (
    <li>
      <button onClick={onOpen} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-black/20 px-4 py-3 text-start ring-1 ring-white/10 hover:bg-black/30" data-testid="video-row">
        <Row title={localTitle(task.title, t)} stage={task.kind === "production" ? task.stage : null} step={what} who={who} due={now.date ?? focusDate(task)} />
      </button>
    </li>
  );
}
