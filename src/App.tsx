import { useEffect, useMemo, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { DataProvider } from "./lib/data";
import { I18nContext, applyLangToDocument, dictionaries, initialLang, type Key } from "./lib/i18n";
import { supabase } from "./lib/supabase";
import type { Lang } from "./lib/types";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import SetPassword from "./pages/SetPassword";
import Home from "./pages/Home";
import Network from "./pages/Network";
import Requests from "./pages/Requests";
import RequestForm from "./pages/RequestForm";
import VideoPage from "./pages/VideoPage";
import ShowDetail from "./pages/ShowDetail";
import Team from "./pages/Team";
import Templates from "./pages/Templates";
import { Spinner } from "./lib/ui";

function I18nProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const [lang, setLangState] = useState<Lang>(initialLang);

  // The signed-in user's saved language wins.
  useEffect(() => {
    if (profile?.language && profile.language !== lang) setLangState(profile.language);
  }, [profile?.language]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => applyLangToDocument(lang), [lang]);

  const value = useMemo(
    () => ({
      lang,
      dir: (lang === "ar" ? "rtl" : "ltr") as "ltr" | "rtl",
      t: (k: Key) => dictionaries[lang][k] ?? dictionaries.en[k] ?? k,
      setLang: (l: Lang) => {
        setLangState(l);
        if (profile) supabase.from("profiles").update({ language: l }).eq("id", profile.id).then(() => {});
      },
    }),
    [lang, profile],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

function Routed() {
  const { session, profile, loading, needsPassword } = useAuth();
  if (loading) return <Spinner />;
  if (!session) return <Login />;
  if (needsPassword) return <SetPassword />;
  if (!profile) return <Spinner />;
  return (
    <DataProvider>
      <Layout>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/network" element={<Network />} />
          <Route path="/requests" element={profile.access === "head" ? <Navigate to="/request" replace /> : <Requests />} />
          <Route path="/request" element={profile.access === "head" || profile.role === "admin" ? <RequestForm /> : <Navigate to="/requests" replace />} />
          <Route path="/shows/:id" element={<ShowDetail />} />
          <Route path="/videos/:id" element={<VideoPage />} />
          <Route path="/team" element={profile.role === "admin" ? <Team /> : <Navigate to="/" replace />} />
          <Route path="/templates" element={profile.role === "admin" ? <Templates /> : <Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </DataProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <I18nProvider>
          <Routed />
        </I18nProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
