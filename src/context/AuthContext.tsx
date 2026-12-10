import type { Session, User } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { subscribeCommunityChanges } from '@/db/database';
import { supabase } from '@/lib/supabase';
import {
  getCurrentUserBundle,
  signOutUser,
  type ProfileWithDog,
} from '@/services/socialRepository';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  bundle: ProfileWithDog | null;
  bundleError: string | null;
  refreshBundle: () => Promise<ProfileWithDog | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [bundle, setBundle] = useState<ProfileWithDog | null>(null);
  const [bundleError, setBundleError] = useState<string | null>(null);

  const refreshBundle = useCallback(async () => {
    try {
      const next = await getCurrentUserBundle();
      setBundle(next);
      setBundleError(null);
      return next;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn('[AuthContext] refreshBundle error:', msg);
      setBundleError(msg);
      return null;
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setSession(data.session ?? null);
        if (data.session) {
          refreshBundle().finally(() => {
            if (mounted) setLoading(false);
          });
        } else {
          setBundle(null);
          setBundleError(null);
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setSession(null);
          setBundle(null);
          setLoading(false);
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
      if (nextSession) {
        refreshBundle().catch(() => undefined);
      } else {
        setBundle(null);
        setBundleError(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [refreshBundle]);

  useEffect(() => {
    if (!session) return;
    const unsub = subscribeCommunityChanges(() => {
      refreshBundle().catch(() => undefined);
    });
    return unsub;
  }, [session, refreshBundle]);

  const signOut = useCallback(async () => {
    await signOutUser();
    setBundle(null);
    setBundleError(null);
    setSession(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      bundle,
      bundleError,
      refreshBundle,
      signOut,
    }),
    [session, loading, bundle, bundleError, refreshBundle, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return ctx;
}
