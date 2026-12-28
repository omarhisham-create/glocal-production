import { useEffect, useRef, useState } from "react";
import { useData } from "../lib/data";
import { useI18n } from "../lib/i18n";
import * as act from "../lib/actions";
import type { Stage, Task, TaskImage } from "../lib/types";
import { fill } from "./planner";

/** Pictures for one stage of a task (or the whole task when it has no stages). */
export default function TaskImages({ task, stage, ro }: { task: Task; stage: Stage | null; ro: boolean }) {
  const { t } = useI18n();
  const { reload } = useData();
  const list = task.task_images.filter((i) => i.stage === stage);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const key = list.map((i) => i.path).join("|");

  useEffect(() => {
    let live = true;
    const paths = key ? key.split("|") : [];
    if (paths.length) act.imageUrls(paths).then((u) => live && setUrls((m) => ({ ...m, ...u })));
    return () => {
      live = false;
    };
  }, [key]);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const all = [...files];
    setBusy(all.length);
    const failed: string[] = [];
    for (const f of all) {
      try {
        await act.uploadTaskImage(task.id, stage, f);
      } catch (e) {
        failed.push(
          e instanceof act.UnreadableImageError
            ? fill(t("imageUnreadable"), { name: f.name })
            : e instanceof act.ImageTooBigError
              ? fill(t("imageTooBig"), { name: f.name })
              : (e as Error).message,
        );
      }
      setBusy((n) => n - 1);
    }
    if (failed.length) setError(failed.join(" "));
    if (input.current) input.current.value = "";
    await reload();
  }

  async function remove(img: TaskImage) {
    setOpen(null);
    try {
      await act.deleteTaskImage(img);
    } catch (e) {
      setError((e as Error).message);
    }
    await reload();
  }

  if (ro && list.length === 0) return null;

  return (
    <div className="px-1.5 pb-1.5" data-testid={`images-${stage ?? "all"}`}>
      <div className="flex flex-wrap gap-2">
        {list.map((img, i) => (
          <button
            key={img.id}
            className="relative h-16 w-16 overflow-hidden rounded-xl bg-gray-900/5 ring-1 ring-gray-900/10 transition hover:ring-2 hover:ring-glocal-cyan sm:h-20 sm:w-20 dark:bg-white/5 dark:ring-white/10"
            onClick={() => setOpen(i)}
            aria-label={img.name ?? t("picture")}
            data-testid="image-thumb"
          >
            {urls[img.path] ? <img src={urls[img.path]} alt={img.name ?? ""} className="h-full w-full object-cover" loading="lazy" /> : null}
          </button>
        ))}
        {busy > 0 && Array.from({ length: busy }).map((_, i) => (
          <span key={`up${i}`} className="flex h-16 w-16 animate-pulse items-center justify-center rounded-xl bg-glocal-cyan/20 text-[10px] text-gray-500 sm:h-20 sm:w-20">{t("uploading")}</span>
        ))}
        {!ro && (
          <button
            className="flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed border-gray-400/70 text-gray-500 transition hover:border-glocal-cyan hover:text-glocal dark:text-gray-400 dark:hover:text-glocal-cyan sm:h-20 sm:w-20"
            onClick={() => input.current?.click()}
            disabled={busy > 0}
            data-testid="image-add"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="18" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="M21 16l-5-5-8 8M12 3v4M10 5h4" /></svg>
            <span className="text-[10px] leading-tight">{t("addPictures")}</span>
          </button>
        )}
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} data-testid="image-input" />
      </div>
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400" data-testid="image-error">{error}</p>}
      {open !== null && list[open] && (
        <Lightbox
          list={list}
          index={open}
          urls={urls}
          ro={ro}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          onDelete={remove}
        />
      )}
    </div>
  );
}

function Lightbox({
  list,
  index,
  urls,
  ro,
  onIndex,
  onClose,
  onDelete,
}: {
  list: TaskImage[];
  index: number;
  urls: Record<string, string>;
  ro: boolean;
  onIndex: (i: number) => void;
  onClose: () => void;
  onDelete: (img: TaskImage) => void;
}) {
  const { t, lang } = useI18n();
  const img = list[index];
  const go = (d: number) => onIndex((index + d + list.length) % list.length);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowRight") go(lang === "ar" ? -1 : 1);
      else if (e.key === "ArrowLeft") go(lang === "ar" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black/90" role="dialog" aria-modal="true" aria-label={img.name ?? t("picture")} data-testid="lightbox">
      <div className="flex items-center gap-2 p-3 text-sm text-white/80">
        <span className="bidi min-w-0 flex-1 truncate" dir="auto">{img.name}</span>
        <span className="tabular-nums">{index + 1} / {list.length}</span>
        {urls[img.path] && (
          <a className="rounded-lg px-2 py-1 hover:bg-white/10" href={urls[img.path]} target="_blank" rel="noopener noreferrer">{t("openFull")}</a>
        )}
        {!ro && (
          <button className="rounded-lg px-2 py-1 text-red-300 hover:bg-white/10" onClick={() => onDelete(img)} data-testid="image-delete">{t("delete")}</button>
        )}
        <button className="rounded-lg p-1.5 hover:bg-white/10" onClick={onClose} aria-label={t("close")} data-testid="lightbox-close">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-3" onClick={onClose}>
        {urls[img.path] && <img src={urls[img.path]} alt={img.name ?? ""} className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />}
        {list.length > 1 && (
          <>
            <button className="absolute start-2 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" onClick={(e) => { e.stopPropagation(); go(-1); }} aria-label={t("previous")}>
              <svg viewBox="0 0 24 24" className="h-5 w-5 rtl:rotate-180" fill="none" stroke="currentColor" strokeWidth="2"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
            <button className="absolute end-2 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" onClick={(e) => { e.stopPropagation(); go(1); }} aria-label={t("next")}>
              <svg viewBox="0 0 24 24" className="h-5 w-5 rtl:rotate-180" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
