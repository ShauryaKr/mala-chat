import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { useLiveReload } from '@/lib/live';
import { useCopy } from '@/lib/saved-copy';
import { supabase } from '@/lib/supabase';

type Unread = {
  /** Unread messages, for the badge on Chats. */
  messages: number;
  /** Unread messages in communities, for the badge on Communities. */
  communities: number;
  /** Missed calls not yet looked at, for the badge on Calls. */
  missedCalls: number;
  /** Ask for fresh numbers (waits a moment, so a message you are reading is not counted). */
  refresh: () => void;
};

const UnreadContext = createContext<Unread>({ messages: 0, communities: 0, missedCalls: 0, refresh: () => {} });
export const useUnread = () => useContext(UnreadContext);

/** "7", or "99+" when there are a lot. */
export const badgeText = (count: number) => (count > 99 ? '99+' : String(count));

// Long enough for the open chat to mark a new message as seen before the numbers are read.
const SETTLE_MS = 500;
const POLL_SECONDS = 30;
const NONE = { messages: 0, communities: 0, missedCalls: 0 };

/** Keeps the badge numbers up to date while the person is signed in. */
export function UnreadProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [counts = NONE, setCounts] = useCopy<typeof NONE>('unread');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(async () => {
    const [chats, groups] = await Promise.all([supabase.rpc('unread_counts'), supabase.rpc('community_unread_total')]);
    // A failed check keeps the old numbers; a badge that is a little late is fine.
    const row = (chats.data as { messages: number; missed_calls: number }[] | null)?.[0];
    if (!chats.error && row) {
      setCounts((current = NONE) => ({
        messages: row.messages,
        missedCalls: row.missed_calls,
        communities: groups.error ? current.communities : ((groups.data as number | null) ?? 0),
      }));
    }
  }, [setCounts]);

  const refresh = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(load, SETTLE_MS);
  }, [load]);

  useLiveReload(() => {
    if (enabled) load();
  });

  useEffect(() => {
    if (!enabled) return;
    load();
    const channel = supabase
      .channel(`unread-${Math.random()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, refresh)
      .subscribe();
    // In case the live connection dropped.
    const poll = setInterval(load, POLL_SECONDS * 1000);
    const watch = AppState.addEventListener('change', (state) => {
      if (state === 'active') load();
    });
    return () => {
      clearTimeout(timer.current);
      clearInterval(poll);
      watch.remove();
      supabase.removeChannel(channel);
    };
  }, [enabled, load, refresh]);

  return (
    <UnreadContext.Provider
      value={{
        messages: enabled ? counts.messages : 0,
        communities: enabled ? counts.communities : 0,
        missedCalls: enabled ? counts.missedCalls : 0,
        refresh,
      }}>
      {children}
    </UnreadContext.Provider>
  );
}
