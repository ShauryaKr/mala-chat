import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

// A number that goes up every time something changed for this person (a follow, a request, a block...).
const LiveContext = createContext(0);

const POLL_SECONDS = 30;

/** Listens for the server's tiny "something changed" ping and for the app coming back to the front. */
export function LiveProvider({ userId, children }: { userId?: string; children: ReactNode }) {
  const [tick, setTick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!userId) return;
    // Several pings in a row (a follow plus a new chat) become one reload.
    const bump = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setTick((n) => n + 1), 300);
    };
    const channel = supabase.channel(`ping:${userId}`).on('broadcast', { event: 'ping' }, bump).subscribe();
    const watch = AppState.addEventListener('change', (state) => {
      if (state === 'active') bump();
    });
    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') bump();
    };
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer.current);
      watch.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [userId]);

  return <LiveContext.Provider value={tick}>{children}</LiveContext.Provider>;
}

/**
 * Runs `reload` again whenever something changes, and every 30 seconds as a backup
 * in case the live connection dropped. The first load is still done by the screen itself.
 */
export function useLiveReload(reload: () => void) {
  const tick = useContext(LiveContext);
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    latest.current();
  }, [tick]);
  useEffect(() => {
    const poll = setInterval(() => latest.current(), POLL_SECONDS * 1000);
    return () => clearInterval(poll);
  }, []);
}
