import { useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";

export default function SetPassword() {
  const { t } = useI18n();
  const { clearNeedsPassword, session } = useAuth();
  const firstTime = session?.user.user_metadata?.must_set_password === true;
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabase.auth.updateUser({ password: pw, data: { must_set_password: false } });
    setBusy(false);
    if (error) setErr(error.message);
    else clearNeedsPassword();
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-5">
        <h1 className="text-lg font-semibold">{t("setPassword")}</h1>
        {firstTime && <p className="text-sm text-gray-600 dark:text-gray-300">{t("chooseOwnPassword")}</p>}
        <div>
          <label className="label" htmlFor="pw">{t("newPassword")}</label>
          <input id="pw" type="password" dir="ltr" autoComplete="new-password" minLength={8} required className="input" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={t("passwordMin")} data-testid="new-password" />
        </div>
        {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{err}</div>}
        <button className="btn-primary w-full" disabled={busy} data-testid="save-password">{t("savePassword")}</button>
        <button type="button" className="btn-ghost w-full" onClick={() => supabase.auth.signOut()}>{t("signOut")}</button>
      </form>
    </div>
  );
}
