import { useState } from "react";
import { supabase } from "../lib/supabase";
import { useData } from "../lib/data";
import { useI18n } from "../lib/i18n";
import { BRANDS, SHOW_FORMATS, SHOW_STATUSES, type Brand, type Show, type ShowFormat, type ShowStatus } from "../lib/types";
import { Modal } from "./TaskDrawer";

export default function ShowForm({ show, defaultBrand, onClose, onSaved }: { show?: Show; defaultBrand?: Brand; onClose: () => void; onSaved?: (id: string) => void }) {
  const { t } = useI18n();
  const { reload } = useData();
  const [name, setName] = useState(show?.name ?? "");
  const [brand, setBrand] = useState<Brand>(show?.brand ?? defaultBrand ?? "glocal");
  const [format, setFormat] = useState<ShowFormat>(show?.format ?? "short");
  const [status, setStatus] = useState<ShowStatus>(show?.status ?? "idea");
  const [description, setDescription] = useState(show?.description ?? "");
  type Kind = "ongoing" | "limited" | "one";
  const [kind, setKind] = useState<Kind>(show?.limited ? "limited" : show?.ongoing ? "ongoing" : "one");
  const [planned, setPlanned] = useState(show?.planned_episodes ? String(show.planned_episodes) : "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    const values = { name: name.trim(), brand, format, status, description: description.trim() || null, ongoing: kind !== "one", limited: kind === "limited", planned_episodes: kind === "limited" && Number(planned) > 0 ? Math.min(200, Math.round(Number(planned))) : null };
    const r = show
      ? await supabase.from("shows").update(values).eq("id", show.id).select("id").single()
      : await supabase.from("shows").insert(values).select("id").single();
    setBusy(false);
    if (r.error) {
      setError(r.error.message);
      return;
    }
    await reload();
    onSaved?.((r.data as { id: string }).id);
    onClose();
  }

  return (
    <Modal onClose={onClose} label={show ? t("editShow") : t("newShow")}>
      <form onSubmit={submit} className="flex h-full flex-col">
        <div className="border-b border-gray-200 px-4 py-3 font-semibold dark:border-gray-800">{show ? t("editShow") : t("newShow")}</div>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}
          <div>
            <label className="label" htmlFor="show-name">{t("name")}</label>
            <input id="show-name" dir="auto" className="input bidi" value={name} onChange={(e) => setName(e.target.value)} required autoFocus data-testid="show-name" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="show-brand">{t("brand")}</label>
              <select id="show-brand" className="input" value={brand} onChange={(e) => setBrand(e.target.value as Brand)}>
                {BRANDS.map((b) => <option key={b} value={b}>{t(`brand_${b}`)}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="show-format">{t("format")}</label>
              <select id="show-format" className="input" value={format} onChange={(e) => setFormat(e.target.value as ShowFormat)}>
                {SHOW_FORMATS.map((f) => <option key={f} value={f}>{t(`format_${f}`)}</option>)}
              </select>
            </div>
          </div>
          <fieldset>
            <legend className="label">{t("programKind")}</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(["ongoing", "limited", "one"] as const).map((v) => (
                <label key={v} className={`cursor-pointer rounded-xl p-3 text-sm ring-1 ${kind === v ? "bg-glocal-cyan/15 ring-glocal-cyan" : "ring-gray-900/10 dark:ring-white/15"}`}>
                  <input type="radio" name="show-kind" className="sr-only" checked={kind === v} onChange={() => setKind(v)} data-testid={v === "ongoing" ? "show-ongoing" : v === "limited" ? "show-limited" : "show-onetime"} />
                  <b className="block">{t(v === "ongoing" ? "programOngoing" : v === "limited" ? "programLimited" : "programOneTime")}</b>
                  <span className="text-gray-500 dark:text-gray-400">{t(v === "ongoing" ? "programOngoingHint" : v === "limited" ? "programLimitedHint" : "programOneTimeHint")}</span>
                </label>
              ))}
            </div>
            {kind === "limited" && (
              <div className="mt-2">
                <label className="label" htmlFor="show-planned">{t("plannedEpisodes")} <span className="font-normal">({t("optional")})</span></label>
                <input id="show-planned" type="number" min={1} max={200} className="input w-32" value={planned} onChange={(e) => setPlanned(e.target.value)} placeholder="8" />
              </div>
            )}
          </fieldset>
          <div>
            <label className="label" htmlFor="show-status">{t("status")}</label>
            <select id="show-status" className="input" value={status} onChange={(e) => setStatus(e.target.value as ShowStatus)}>
              {SHOW_STATUSES.map((s) => <option key={s} value={s}>{t(`show_${s}`)}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="show-desc">{t("description")} <span className="font-normal">({t("optional")})</span></label>
            <textarea id="show-desc" dir="auto" rows={3} className="input bidi" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-200 px-4 py-3 dark:border-gray-800">
          <button type="button" className="btn-ghost" onClick={onClose}>{t("cancel")}</button>
          <button type="submit" className="btn-primary" disabled={busy || !name.trim()} data-testid="save-show">{show ? t("save") : t("create")}</button>
        </div>
      </form>
    </Modal>
  );
}
