import type { Brand } from "./types";
import { useI18n } from "./i18n";

const brandClasses: Record<Brand, string> = {
  glocal: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  glocal_sports: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  glocal_plus: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300",
  general: "bg-slate-200 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300",
};

export const brandDot: Record<Brand, string> = {
  glocal: "bg-red-500",
  glocal_sports: "bg-emerald-500",
  glocal_plus: "bg-violet-500",
  general: "bg-slate-400",
};

export function BrandTag({ brand }: { brand: Brand }) {
  const { t } = useI18n();
  return (
    <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${brandClasses[brand]}`}>
      {t(`brand_${brand}`)}
    </span>
  );
}

export function Progress({ done, total }: { done: number; total: number }) {
  if (total === 0) return null;
  const complete = done === total;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs tabular-nums ${complete ? "text-emerald-600 dark:text-emerald-400" : "text-gray-500 dark:text-gray-400"}`}
      dir="ltr"
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="2" y="2" width="12" height="12" rx="3" />
        {complete && <path d="M5 8.2l2 2 4-4.4" />}
      </svg>
      {done}/{total}
    </span>
  );
}

export function Spinner() {
  const { t } = useI18n();
  return <div className="p-8 text-center text-sm text-gray-500">{t("loading")}</div>;
}

export const statusDot: Record<string, string> = {
  todo: "bg-gray-400",
  in_progress: "bg-amber-500",
  done: "bg-emerald-500",
};
