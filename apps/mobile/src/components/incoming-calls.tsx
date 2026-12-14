import { router, usePathname } from 'expo-router';
import { useCallback, useEffect } from 'react';

import { supabase } from '@/lib/supabase';

/** Opens the call screen when someone calls. Works only while the app is open. */
export function IncomingCalls() {
  const busy = usePathname().startsWith('/call/');

  const check = useCallback(async () => {
    if (busy) return;
    const { data } = await supabase.rpc('incoming_call');
    if (data) router.push({ pathname: '/call/[id]', params: { id: data as string } });
  }, [busy]);

  useEffect(() => {
    const channel = supabase
      .channel(`incoming-${Math.random()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'calls' }, check)
      .subscribe();
    // In case the live connection dropped.
    const timer = setInterval(check, 10000);
    check();
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [check]);

  return null;
}
