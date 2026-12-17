import { useEffect } from 'react';
import { AppState } from 'react-native';

import { setNotice } from '@/lib/notice';
import { supabase } from '@/lib/supabase';

export const CHECK_EVERY_SECONDS = 20;

/**
 * While signed in, asks the database every few seconds (and whenever the app or tab comes
 * back to the front) whether this login is still valid. If this number signed in somewhere
 * else and ended this login, this device signs itself out.
 * Any other problem, such as no internet, is ignored so nobody is signed out by mistake.
 */
export function useSessionWatch(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    async function check() {
      const { data, error } = await supabase.rpc('session_alive');
      if (stopped || error || data !== false) return;
      setNotice('You were signed out because this number signed in on another device.');
      await supabase.auth.signOut({ scope: 'local' });
    }
    const timer = setInterval(check, CHECK_EVERY_SECONDS * 1000);
    const watch = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    check();
    return () => {
      stopped = true;
      clearInterval(timer);
      watch.remove();
    };
  }, [enabled]);
}
