import type { Session } from '@supabase/supabase-js';
import { createContext, useContext } from 'react';

import type { LanguageCode } from '@/constants/brand';

export type Profile = {
  id: string;
  display_name: string;
  language: LanguageCode;
  avatar_path: string | null;
};
/** Private to the user. auto_translate is null until they answer the pop-up. */
export type Settings = { email: string | null; auto_translate: boolean | null };

export const SessionContext = createContext<{
  session: Session | null;
  profile: Profile | null;
  settings: Settings;
  saveSettings: (changes: Partial<Settings> & { terms_accepted_at?: string }) => Promise<string | null>;
  reloadProfile: () => Promise<void>;
}>({
  session: null,
  profile: null,
  settings: { email: null, auto_translate: null },
  saveSettings: async () => null,
  reloadProfile: async () => {},
});

export const useSession = () => useContext(SessionContext);
