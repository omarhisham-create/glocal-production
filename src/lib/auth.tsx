import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Profile } from "./types";

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  needsPassword: boolean;
  clearNeedsPassword: () => void;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  session: null,
  profile: null,
  loading: true,
  needsPassword: false,
  clearNeedsPassword: () => {},
  refreshProfile: async () => {},
});

declare global {
  interface Window {
    __authLinkType?: string | null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  // People arriving from an invite or password-reset email must choose a password.
  const [needsPassword, setNeedsPassword] = useState(
    window.__authLinkType === "invite" || window.__authLinkType === "recovery",
  );

  async function loadProfile(userId: string | undefined) {
    if (!userId) {
      setProfile(null);
      return;
    }
    const { data } = await supabase.from("profiles").select("*").eq("id", userId).single();
    setProfile((data as Profile) ?? null);
  }

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadProfile(data.session?.user.id);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "PASSWORD_RECOVERY") setNeedsPassword(true);
      if (event === "SIGNED_OUT") setNeedsPassword(false);
      // Don't await inside the callback (supabase-js recommendation).
      setTimeout(() => loadProfile(s?.user.id), 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        loading,
        // Also true for accounts made with a temporary password, until they choose their own.
        needsPassword: needsPassword || session?.user.user_metadata?.must_set_password === true,
        clearNeedsPassword: () => {
          window.__authLinkType = null;
          setNeedsPassword(false);
        },
        refreshProfile: () => loadProfile(session?.user.id),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
export const useCanEdit = () => {
  const { profile } = useAuth();
  return profile?.role === "admin" || profile?.role === "editor";
};
