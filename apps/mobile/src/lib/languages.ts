import { useEffect, useState } from 'react';

import { languageName } from '@/lib/calls';
import { supabase } from '@/lib/supabase';

export type Spoken = { main: string; others: string[] };

/** "Speaks English", "Speaks English +1 other", "Speaks English +3 others". */
export const spokenShort = ({ main, others }: Spoken) =>
  `Speaks ${languageName(main)}${others.length ? ` +${others.length} ${others.length === 1 ? 'other' : 'others'}` : ''}`;

/** "Speaks English", or "Speaks 4 languages: English, हिन्दी, বাংলা, தமிழ்", main language first. */
export const spokenAll = ({ main, others }: Spoken) =>
  others.length ? `Speaks ${others.length + 1} languages: ${[main, ...others].map(languageName).join(', ')}` : `Speaks ${languageName(main)}`;

/**
 * What I may know about someone's languages. The database decides: the main one only if we have a chat (not a message
 * request), the others only if we also follow each other. Undefined = nothing to show.
 * `again` asks once more when it changes, for example after a follow.
 */
export function useSpoken(userId?: string, again?: unknown): Spoken | undefined {
  const [got, setGot] = useState<{ user: string; spoken?: Spoken }>();
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    supabase.rpc('person_languages', { p_user: userId }).then(({ data }) => {
      const row = (data as { main: string; others: string[] | null }[] | null)?.[0];
      if (alive) setGot({ user: userId, spoken: row?.main ? { main: row.main, others: row.others ?? [] } : undefined });
    });
    return () => {
      alive = false;
    };
  }, [userId, again]);
  return got && got.user === userId ? got.spoken : undefined;
}
