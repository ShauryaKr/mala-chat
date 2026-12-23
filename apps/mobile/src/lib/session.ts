import type { Session } from '@supabase/supabase-js';
import { createContext, useContext } from 'react';

import type { LanguageCode } from '@/constants/brand';

export type Profile = {
  id: string;
  display_name: string;
  language: LanguageCode;
  avatar_path: string | null;
  bio: string | null;
  username: string | null;
};
/** Private to the user. auto_translate is null until they answer the pop-up. */
/** understood: other languages the person reads, so those messages aren't offered for translation. */
export type Settings = { email: string | null; auto_translate: boolean | null; understood: string[]; photo_visibility: 'everyone' | 'chats'; number_only: boolean; private_account: boolean; who_can_message: 'everyone' | 'following' | 'nobody'; group_add: 'everyone' | 'following' | 'nobody'; read_receipts: 'sent' | 'delivered' | 'read'; last_seen_mode: 'exact' | 'online' | 'nobody'; theme?: string };

export const SessionContext = createContext<{
  session: Session | null;
  profile: Profile | null;
  settings: Settings;
  saveSettings: (changes: Partial<Settings> & { terms_accepted_at?: string }) => Promise<string | null>;
  reloadProfile: () => Promise<void>;
}>({
  session: null,
  profile: null,
  settings: { email: null, auto_translate: null, understood: [], photo_visibility: 'everyone', number_only: false, private_account: false, who_can_message: 'everyone', group_add: 'everyone', read_receipts: 'read', last_seen_mode: 'exact' },
  saveSettings: async () => null,
  reloadProfile: async () => {},
});

export const useSession = () => useContext(SessionContext);
