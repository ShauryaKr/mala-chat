import { useEffect, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { presenceLabel } from '@/lib/presence-label';
import { supabase } from '@/lib/supabase';

const PING_EVERY = 25_000;
const send = (online: boolean) => {
  supabase.rpc('presence_ping', { p_online: online }).then(
    () => undefined,
    () => undefined,
  );
};

/**
 * Tells the server this person is online while the app is open and in front, and the moment it goes to the background.
 * Until the latest database update is applied the call simply fails and nothing changes.
 */
export function PresenceProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      send(true);
      clearInterval(timer);
      timer = setInterval(() => send(true), PING_EVERY);
    };
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
      send(false);
    };
    if (AppState.currentState === 'active') start();
    const subscription = AppState.addEventListener('change', (state) => (state === 'active' ? start() : stop()));
    const leaving = () => send(false);
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('pagehide', leaving);
    return () => {
      subscription.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.removeEventListener('pagehide', leaving);
      stop();
    };
  }, [enabled]);
  return <>{children}</>;
}

/** The online / last-active line for one person, or undefined when they or I have chosen not to share it. */
export function usePresence(userId?: string): string | undefined {
  const [label, setLabel] = useState<{ user: string; text?: string }>();
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    let data: { shown: string; at: string | null } | null = null;
    // Only a changed wording redraws the screen.
    const show = () => {
      if (!alive) return;
      const text = data ? presenceLabel(data.shown, data.at) : undefined;
      setLabel((old) => (old?.user === userId && old.text === text ? old : { user: userId, text }));
    };
    const load = () => {
      supabase.rpc('person_presence', { p_user: userId }).then(({ data: rows }) => {
        data = (rows as { shown: string; at: string | null }[] | null)?.[0] ?? null;
        show();
      });
    };
    load();
    const refresh = setInterval(load, 20_000);
    const clock = setInterval(show, 30_000);
    return () => {
      alive = false;
      clearInterval(refresh);
      clearInterval(clock);
    };
  }, [userId]);
  return label && label.user === userId ? label.text : undefined;
}
