import type { Session } from '@supabase/supabase-js';
import { createContext, useContext } from 'react';

import type { LanguageCode } from '@/constants/brand';

export type Profile = { id: string; display_name: string; language: LanguageCode };

export const SessionContext = createContext<{
  session: Session | null;
  profile: Profile | null;
  reloadProfile: () => Promise<void>;
}>({ session: null, profile: null, reloadProfile: async () => {} });

export const useSession = () => useContext(SessionContext);
