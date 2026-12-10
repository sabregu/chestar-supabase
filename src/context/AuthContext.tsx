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
  refreshBundle: () => Promise<ProfileWithDog | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [bundle, setBundle] = useState<ProfileWithDog | null>(null);

  const refreshBundle = useCallback(async () => {
    try {
      const next = await getCurrentUserBundle();
      setBundle(next);
      return next;
    } catch (e) {
      console.warn('[AuthContext] refreshBundle error:', e);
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
    setSession(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      bundle,
      refreshBundle,
      signOut,
    }),
    [session, loading, bundle, refreshBundle, signOut],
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
