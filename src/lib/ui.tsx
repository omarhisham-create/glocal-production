import type { Brand } from "./types";
import { useI18n } from "./i18n";

const brandClasses: Record<Brand, string> = {
  glocal: "bg-glocal text-white dark:bg-glocal-light dark:ring-1 dark:ring-white/20",
  glocal_sports: "bg-sports text-[#ffb07a] dark:ring-1 dark:ring-white/15",
  glocal_plus: "bg-plus text-plus-teal dark:ring-1 dark:ring-white/15",
  general: "bg-gray-200/80 text-gray-700 dark:bg-white/10 dark:text-gray-200",
};

export const brandDot: Record<Brand, string> = {
  glocal: "bg-glocal-light",
  glocal_sports: "bg-sports-orange",
  glocal_plus: "bg-plus-teal",
  general: "bg-slate-400",
};

export function BrandTag({ brand }: { brand: Brand }) {
  const { t } = useI18n();
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${brandClasses[brand]}`}>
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
  todo: "bg-glocal-cyan",
  in_progress: "bg-sports-orange",
  done: "bg-emerald-500",
};
