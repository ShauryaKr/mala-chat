import { useCallback, useState } from 'react';

import { supabase } from '@/lib/supabase';

export type Usage = { used: number; limit: number; can_reset: boolean };

/** Today's translation count. can_reset is true only in testing. */
export function useUsage() {
  const [usage, setUsage] = useState<Usage>();
  const call = useCallback(async (action: 'status' | 'reset') => {
    const { data } = await supabase.functions.invoke('translate', { body: { action } });
    if (data) setUsage(data as Usage);
  }, []);
  const refresh = useCallback(() => call('status'), [call]);
  const reset = useCallback(() => call('reset'), [call]);
  return { usage, refresh, reset };
}
