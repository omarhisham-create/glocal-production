import { useEffect, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";

type Theme = "light" | "dark" | "system";

function applyTheme(t: Theme) {
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  try {
    localStorage.setItem("theme", t);
  } catch {
    /* ignore */
  }
}

export function ThemeButton() {
  const { t } = useI18n();
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem("theme") as Theme) || "system");
  useEffect(() => applyTheme(theme), [theme]);
  const next: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
  const label = { light: t("themeLight"), dark: t("themeDark"), system: t("themeSystem") }[theme];
  return (
    <button
      className="btn-ghost px-2"
      onClick={() => setTheme(next[theme])}
      title={`${t("theme")}: ${label}`}
      aria-label={`${t("theme")}: ${label}`}
      data-testid="theme-toggle"
    >
      {theme === "light" && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      )}
      {theme === "dark" && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />
        </svg>
      )}
      {theme === "system" && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </svg>
      )}
    </button>
  );
}

export function LangButton() {
  const { t, lang, setLang } = useI18n();
  return (
    <button
      className="btn-ghost px-2 font-semibold"
      onClick={() => setLang(lang === "en" ? "ar" : "en")}
      data-testid="lang-toggle"
      lang={lang === "en" ? "ar" : "en"}
    >
      {t("language")}
    </button>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { profile } = useAuth();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const links = [
    { to: "/", label: t("board"), end: true },
    { to: "/shows", label: t("shows"), end: false },
    ...(profile?.role === "admin" ? [{ to: "/team", label: t("team"), end: false }] : []),
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-white/60 bg-white/50 backdrop-blur-xl backdrop-saturate-150 dark:border-white/10 dark:bg-[#12052b]/55 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-3 sm:px-5">
          <div className="flex shrink-0 items-center gap-2 me-1 sm:me-2">
            <img src="/logo-mark.png" alt="The Glocal" className="h-8 w-auto shrink-0 drop-shadow-[0_2px_6px_rgb(115_201_221/0.45)]" />
            <span className="hidden font-semibold sm:inline">{t("appName")}</span>
          </div>
          <nav className="flex items-center gap-1">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) =>
                  `rounded-lg px-2 py-1.5 text-sm font-medium sm:px-2.5 ${isActive ? "bg-glocal text-white shadow-[0_4px_14px_-4px_rgb(78_31_80/0.6)] dark:bg-white/15 dark:ring-1 dark:ring-white/20" : "text-gray-600 hover:bg-white/60 dark:text-gray-300 dark:hover:bg-white/10"}`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-1">
            {profile?.role === "viewer" && (
              <span className="hidden rounded-md bg-white/60 px-2 py-1 text-xs text-gray-600 sm:inline dark:bg-white/10 dark:text-gray-300">
                {t("readOnly")}
              </span>
            )}
            <LangButton />
            <ThemeButton />
            <button
              className="btn-ghost px-2"
              onClick={() => supabase.auth.signOut()}
              title={t("signOut")}
              aria-label={t("signOut")}
              data-testid="sign-out"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l5-5-5-5M15 12H3" />
              </svg>
            </button>
          </div>
        </div>
        {!online && (
          <div className="bg-amber-100 px-4 py-1.5 text-center text-xs text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
            {t("offline")}
          </div>
        )}
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">{children}</main>
    </div>
  );
}
