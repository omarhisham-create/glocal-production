import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useData } from "../lib/data";
import { useI18n } from "../lib/i18n";
import * as act from "../lib/actions";
import { PLATFORMS, type Platform, type ShowFormat } from "../lib/types";
import { Burst } from "../components/Burst";

/** Platform managers ask for a video. One yes from Omar or Shahenda puts it in the plan. */
export default function RequestForm() {
  const { t } = useI18n();
  const { profile } = useAuth();
  const { shows, reload } = useData();
  const locked = profile?.platform ?? null;
  const [brand, setBrand] = useState<Platform>(locked ?? "glocal");
  const [title, setTitle] = useState("");
  const [showId, setShowId] = useState<string>("");
  const [format, setFormat] = useState<ShowFormat>("short");
  const [shoot, setShoot] = useState("");
  const [publish, setPublish] = useState("");
  const [notes, setNotes] = useState("");
  const [script, setScript] = useState<File | null>(null);
  const [questions, setQuestions] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const plat = locked ?? brand;
  const progs = shows.filter((s) => s.brand === plat);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const prog = progs.find((s) => s.id === showId);
      await act.createRequest(
        { brand: plat, title: title.trim(), format: prog?.format ?? format, show_id: prog?.id ?? null, shoot_date: shoot || null, publish_date: publish || null, notes: notes.trim() },
        { script, questions },
      );
      await reload();
      setSent(title.trim());
      setTitle("");
      setNotes("");
      setScript(null);
      setQuestions(null);
      setShowId("");
      setShoot("");
      setPublish("");
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  if (sent)
    return (
      <div className="mx-auto max-w-xl py-10 text-center" data-testid="request-sent">
        <Burst />
        <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-plus-teal/20 ring-2 ring-plus-teal">
          <svg viewBox="0 0 24 24" className="h-10 w-10 text-plus-teal" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M5 12l5 5 9-10" /></svg>
        </div>
        <h1 className="text-3xl font-extrabold">{t("requestSent")}</h1>
        <p className="bidi mt-3 text-gray-600 dark:text-gray-300" dir="auto">{t("requestSentText").replace("{title}", sent).replace("{platform}", t(`brand_${plat}`))}</p>
        <div className="mt-5 flex justify-center gap-2">
          <Link to="/" className="btn-primary">{t("backToMyDay")}</Link>
          <button className="btn-ghost" onClick={() => setSent(null)}>{t("requestAnother")}</button>
        </div>
      </div>
    );

  const pill = (on: boolean) => `flex-1 rounded-xl px-3 py-2.5 text-sm font-semibold ${on ? "bg-glocal text-white dark:bg-white dark:text-gray-950" : "bg-white/60 ring-1 ring-gray-900/10 dark:bg-white/5 dark:ring-white/15"}`;
  const fileBox = (f: File | null, set: (f: File | null) => void, label: string, hint: string, id: string) => (
    <label className={`flex cursor-pointer flex-col gap-1 rounded-2xl p-4 text-sm ${f ? "bg-plus-teal/15 ring-1 ring-plus-teal" : "ring-1 ring-dashed ring-gray-900/20 dark:ring-white/25"}`}>
      <span className="font-semibold">{f ? f.name : label}</span>
      <span className="text-xs text-gray-500">{f ? t("attachedTapToChange") : hint}</span>
      <input type="file" className="sr-only" accept=".pdf,.doc,.docx,.txt,.rtf,.odt,.pages,application/pdf" onChange={(e) => set(e.target.files?.[0] ?? null)} data-testid={id} />
    </label>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <div className="space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-glocal dark:text-glocal-cyan">{t(`brand_${plat}`)}</div>
        <h1 className="text-3xl font-extrabold leading-tight">{t("askForVideo")}</h1>
        <p className="text-gray-600 dark:text-gray-300">{t("askForVideoIntro")}</p>
        <ol className="list-decimal space-y-1 ps-5 text-sm text-gray-700 dark:text-gray-300">
          <li>{t("reqStep1")}</li>
          <li>{t("reqStep2")}</li>
          <li>{t("reqStep3")}</li>
          <li>{t("reqStep4")}</li>
        </ol>
      </div>
      <form onSubmit={send} className="card space-y-4 p-5" data-testid="request-form">
        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}
        {!locked && (
          <div>
            <div className="label">{t("platform")}</div>
            <div className="flex gap-2">
              {PLATFORMS.map((p) => (
                <button type="button" key={p} className={pill(brand === p)} onClick={() => { setBrand(p); setShowId(""); }}>{t(`brand_${p}`)}</button>
              ))}
            </div>
          </div>
        )}
        <div>
          <label className="label" htmlFor="rq-title">{t("videoIdea")}</label>
          <input id="rq-title" dir="auto" className="input bidi text-base" placeholder={t("videoIdeaPh")} value={title} onChange={(e) => setTitle(e.target.value)} required data-testid="request-title" />
        </div>
        <div>
          <div className="label">{t("forProgram")}</div>
          <div className="flex flex-wrap gap-2">
            {progs.map((s) => (
              <button type="button" key={s.id} className={`bidi rounded-xl px-3 py-2 text-sm ${showId === s.id ? "bg-glocal font-semibold text-white dark:bg-white dark:text-gray-950" : "bg-white/60 ring-1 ring-gray-900/10 dark:bg-white/5 dark:ring-white/15"}`} onClick={() => setShowId(s.id)} dir="auto" data-testid="request-program">{s.name}</button>
            ))}
            <button type="button" className={`rounded-xl px-3 py-2 text-sm ${showId === "" ? "bg-glocal font-semibold text-white dark:bg-white dark:text-gray-950" : "bg-white/60 ring-1 ring-gray-900/10 dark:bg-white/5 dark:ring-white/15"}`} onClick={() => setShowId("")}>{t("standaloneVideo")}</button>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {!showId && (
            <div>
              <div className="label">{t("format")}</div>
              <div className="flex gap-2">
                <button type="button" className={pill(format === "short")} onClick={() => setFormat("short")} data-testid="request-short">{t("format_short")}</button>
                <button type="button" className={pill(format === "long")} onClick={() => setFormat("long")} data-testid="request-long">{t("format_long")}</button>
              </div>
            </div>
          )}
          <div>
            <label className="label" htmlFor="rq-shoot">{t("shootDay")}</label>
            <input id="rq-shoot" type="date" className="input" value={shoot} onChange={(e) => setShoot(e.target.value)} data-testid="request-shoot" />
          </div>
          <div>
            <label className="label" htmlFor="rq-pub">{t("publishDay")}</label>
            <input id="rq-pub" type="date" className="input" value={publish} min={shoot || undefined} onChange={(e) => setPublish(e.target.value)} data-testid="request-publish" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="rq-notes">{t("anythingElse")} <span className="font-normal">{t("anythingElseHint")}</span></label>
          <textarea id="rq-notes" dir="auto" className="input bidi min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {fileBox(script, setScript, t("uploadScript"), t("uploadScriptHint"), "request-script")}
          {fileBox(questions, setQuestions, t("uploadQuestions"), t("uploadQuestionsHint"), "request-questions")}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-xs text-gray-500">{t("requestGoesTo")}</p>
          <button className="btn-primary px-6" disabled={busy || !title.trim()} data-testid="request-send">{t("sendRequest")}</button>
        </div>
      </form>
    </div>
  );
}
