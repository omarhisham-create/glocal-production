import { useState } from "react";
import { supabase } from "../lib/supabase";
import { useI18n } from "../lib/i18n";
import { LangButton, ThemeButton } from "../components/Layout";

type Mode = "password" | "link" | "forgot";

export default function Login() {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // An expired or already-used email link comes back as #error_code=otp_expired.
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(() =>
    /(?:^#|&)error_code=/.test(window.location.hash) ? { kind: "err", text: t("linkExpired") } : null,
  );
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const redirect = window.location.origin;
    if (mode === "password") {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setMsg({ kind: "err", text: error.message === "Invalid login credentials" ? t("signInFailed") : error.message });
    } else if (mode === "link") {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: false, emailRedirectTo: redirect },
      });
      // Don't reveal whether the address is on the team.
      if (error && !/signups not allowed|not found/i.test(error.message)) setMsg({ kind: "err", text: error.message });
      else setMsg({ kind: "ok", text: t("linkSent") });
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirect });
      if (error) setMsg({ kind: "err", text: error.message });
      else setMsg({ kind: "ok", text: t("resetSent") });
    }
    setBusy(false);
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex justify-end gap-1 p-3">
        <LangButton />
        <ThemeButton />
      </div>
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center gap-3">
            <img src="/logo-wordmark-dark.png" alt="The Glocal" className="h-20 w-auto dark:hidden" />
            <img src="/logo-wordmark-light.png" alt="The Glocal" className="hidden h-20 w-auto drop-shadow-[0_0_18px_rgb(140_58_200/0.6)] dark:block" />
            <h1 className="text-xl font-semibold">{t("appName")}</h1>
          </div>
          <form onSubmit={submit} className="card space-y-4 p-5">
            {mode !== "forgot" && (
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/50 p-1 text-sm dark:bg-white/5">
                {(["password", "link"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMode(m);
                      setMsg(null);
                    }}
                    className={`rounded-md py-1.5 font-medium ${mode === m ? "bg-glocal text-white shadow-sm dark:bg-white/15" : "text-gray-500"}`}
                    data-testid={`mode-${m}`}
                  >
                    {m === "password" ? t("withPassword") : t("withLink")}
                  </button>
                ))}
              </div>
            )}
            <div>
              <label className="label" htmlFor="email">{t("email")}</label>
              <input id="email" type="email" dir="ltr" autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="login-email" />
            </div>
            {mode === "password" && (
              <div>
                <label className="label" htmlFor="password">{t("password")}</label>
                <input id="password" type="password" dir="ltr" autoComplete="current-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required data-testid="login-password" />
              </div>
            )}
            {msg && (
              <div className={`rounded-lg px-3 py-2 text-sm ${msg.kind === "ok" ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"}`} data-testid="login-msg">
                {msg.text}
              </div>
            )}
            <button className="btn-primary w-full" disabled={busy} data-testid="login-submit">
              {mode === "password" ? t("signIn") : mode === "link" ? t("sendLink") : t("sendReset")}
            </button>
            <div className="text-center text-sm">
              {mode === "forgot" ? (
                <button type="button" className="text-gray-500 underline" onClick={() => { setMode("password"); setMsg(null); }}>{t("backToSignIn")}</button>
              ) : mode === "password" ? (
                <button type="button" className="text-gray-500 underline" onClick={() => { setMode("forgot"); setMsg(null); }}>{t("forgotPassword")}</button>
              ) : null}
            </div>
          </form>
          <p className="mt-4 text-center text-xs text-gray-500">{t("inviteOnly")}</p>
        </div>
      </div>
    </div>
  );
}
