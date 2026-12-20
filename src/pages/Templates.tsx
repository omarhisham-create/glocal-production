import { useEffect, useState } from "react";
import { useData } from "../lib/data";
import { useI18n, type Key } from "../lib/i18n";
import * as act from "../lib/actions";
import { WORK_STAGES, type ShowFormat, type TaskTemplate, type TemplateStep } from "../lib/types";
import { Spinner } from "../lib/ui";
import { STAGE_COLOR, fill } from "../components/planner";

type WorkStage = TemplateStep["stage"];

/** Admins: edit the step templates people can start a task from. */
export default function Templates() {
  const { t } = useI18n();
  const { templates, loading, reload } = useData();
  const [selId, setSelId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!templates.length) setSelId(null);
    else if (!selId || !templates.some((x) => x.id === selId)) setSelId(templates[0].id);
  }, [templates, selId]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message || t("errorGeneric"));
    }
    await reload();
  }

  if (loading) return <Spinner />;
  const sel = templates.find((x) => x.id === selId);

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold">{t("templates")}</h1>
        <button
          className="btn-primary ms-auto"
          onClick={() =>
            run(async () => {
              const r = await act.createTemplate(t("untitledTemplate"), templates.length);
              setSelId(r.id);
            })
          }
          data-testid="new-template"
        >
          <span aria-hidden>+</span> {t("newTemplate")}
        </button>
      </div>
      <p className="mb-4 text-sm text-gray-600 dark:text-gray-300">{t("templatesIntro")}</p>
      {error && <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}

      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {templates.map((x) => (
          <button
            key={x.id}
            role="tab"
            aria-selected={x.id === selId}
            className={`rounded-full border px-4 py-2 text-sm font-medium transition ${x.id === selId ? "border-glocal bg-glocal text-white dark:border-glocal-cyan dark:bg-glocal-cyan dark:text-gray-950" : "border-gray-900/10 bg-white/60 hover:bg-white dark:border-white/10 dark:bg-white/5"}`}
            onClick={() => setSelId(x.id)}
            data-testid="template-tab"
            data-name={x.name}
          >
            <span className="bidi" dir="auto">{x.name}</span> <span className="opacity-60">· {x.template_steps.length}</span>
          </button>
        ))}
      </div>

      {sel && <TemplateEditor key={sel.id} tpl={sel} run={run} />}
    </div>
  );
}

function TemplateEditor({ tpl, run }: { tpl: TaskTemplate; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const { t } = useI18n();
  const [name, setName] = useState(tpl.name);

  return (
    <div className="space-y-3" data-testid="template-editor">
      <div className="card flex flex-wrap items-end gap-3 p-3">
        <div className="min-w-0 flex-[1_1_220px]">
          <label className="label" htmlFor="tpl-name">{t("templateName")}</label>
          <input
            id="tpl-name"
            className="input bidi"
            dir="auto"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name.trim() !== tpl.name && run(() => act.updateTemplate(tpl.id, { name: name.trim() }))}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            data-testid="template-name"
          />
        </div>
        <div>
          <label className="label" htmlFor="tpl-format">{t("suggestFor")}</label>
          <select
            id="tpl-format"
            className="input w-auto"
            value={tpl.format ?? ""}
            onChange={(e) => run(() => act.updateTemplate(tpl.id, { format: (e.target.value || null) as ShowFormat | null }))}
            data-testid="template-format"
          >
            <option value="">{t("suggestNone")}</option>
            <option value="long">{t("format_long")}</option>
            <option value="short">{t("format_short")}</option>
          </select>
        </div>
        <button
          className="btn-ghost text-red-600 dark:text-red-400"
          onClick={() => confirm(fill(t("confirmDeleteTemplate"), { name: tpl.name })) && run(() => act.deleteTemplate(tpl.id))}
          data-testid="delete-template"
        >
          {t("deleteTemplate")}
        </button>
      </div>

      {WORK_STAGES.map((s) => (
        <StageSteps key={s} tpl={tpl} stage={s as WorkStage} run={run} />
      ))}
    </div>
  );
}

function StageSteps({ tpl, stage, run }: { tpl: TaskTemplate; stage: WorkStage; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const { t } = useI18n();
  const list = tpl.template_steps.filter((x) => x.stage === stage);
  const [text, setText] = useState("");
  const [days, setDays] = useState("");

  async function add() {
    const v = text.trim();
    if (!v) return;
    const d = days === "" ? null : Math.max(0, Math.min(365, Math.round(Number(days))));
    setText("");
    setDays("");
    const position = tpl.template_steps.length ? Math.max(...tpl.template_steps.map((x) => x.position)) + 1 : 0;
    await run(() => act.addTemplateStep({ template_id: tpl.id, stage, text: v, days_before_due: d, position }));
  }

  async function move(i: number, dir: -1 | 1) {
    const a = list[i];
    const b = list[i + dir];
    if (!a || !b) return;
    await run(() => Promise.all([act.updateTemplateStep(a.id, { position: b.position }), act.updateTemplateStep(b.id, { position: a.position })]));
  }

  return (
    <section className="card overflow-hidden p-0" data-testid={`template-stage-${stage}`}>
      <header className="flex items-center gap-2 px-3 pt-3">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: STAGE_COLOR[stage] }} />
        <h2 className="text-sm font-semibold">{t(`stage_${stage}` as Key)}</h2>
        <span className="text-xs text-gray-500 dark:text-gray-400">{list.length}</span>
      </header>
      <ul className="p-1.5">
        {list.map((step, i) => (
          <li key={step.id} className="flex items-center gap-2 rounded-xl px-1.5 py-1 hover:bg-white/60 dark:hover:bg-white/5" data-testid="template-step">
            <input
              key={step.text}
              dir="auto"
              className="bidi min-w-0 flex-1 rounded bg-transparent px-1 py-1 text-[15px] outline-none focus:bg-white/80 focus:ring-1 focus:ring-glocal-cyan/50 dark:focus:bg-white/10"
              defaultValue={step.text}
              maxLength={500}
              aria-label={t("addStep")}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== step.text) run(() => act.updateTemplateStep(step.id, { text: v }));
                else e.target.value = step.text;
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              data-testid="template-step-text"
            />
            <DaysInput value={step.days_before_due} onChange={(d) => run(() => act.updateTemplateStep(step.id, { days_before_due: d }))} />
            <div className="flex shrink-0 items-center">
              <button className="btn-ghost p-1" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t("moveUp")} title={t("moveUp")}>
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 15l6-6 6 6" /></svg>
              </button>
              <button className="btn-ghost p-1" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label={t("moveDown")} title={t("moveDown")}>
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 9l6 6 6-6" /></svg>
              </button>
              <button className="btn-ghost p-1 text-gray-400 hover:text-red-600" onClick={() => run(() => act.deleteTemplateStep(step.id))} aria-label={t("delete")} title={t("delete")} data-testid="template-step-delete">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap gap-2 px-3 pb-3"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input dir="auto" className="input bidi min-w-0 flex-[1_1_200px] py-1.5" maxLength={500} placeholder={t("addStep")} value={text} onChange={(e) => setText(e.target.value)} data-testid="template-step-new" />
        <label className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <input type="number" min={0} max={365} inputMode="numeric" className="input w-16 py-1.5 text-center" value={days} onChange={(e) => setDays(e.target.value)} data-testid="template-step-new-days" />
          {t("daysBefore")}
        </label>
        <button className="btn-primary py-1.5" type="submit" disabled={!text.trim()} data-testid="template-step-add">{t("addItem")}</button>
      </form>
    </section>
  );
}

/** Days before the due date: empty means the step gets no date. */
function DaysInput({ value, onChange }: { value: number | null; onChange: (d: number | null) => void }) {
  const { t } = useI18n();
  const [v, setV] = useState(value === null ? "" : String(value));
  useEffect(() => setV(value === null ? "" : String(value)), [value]);
  return (
    <label className="flex shrink-0 items-center gap-1 text-xs text-gray-500 dark:text-gray-400" title={value === null ? t("noDays") : value === 0 ? t("onDueDate") : `${value} ${t("daysBefore")}`}>
      <span aria-hidden>−</span>
      <input
        type="number"
        min={0}
        max={365}
        inputMode="numeric"
        className="input w-14 px-1 py-1 text-center text-xs"
        value={v}
        placeholder="–"
        aria-label={t("daysBefore")}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          const d = v === "" ? null : Math.max(0, Math.min(365, Math.round(Number(v))));
          if (d !== value) onChange(d);
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        data-testid="template-step-days"
      />
      <span className="hidden sm:inline">{t("daysBefore")}</span>
    </label>
  );
}
