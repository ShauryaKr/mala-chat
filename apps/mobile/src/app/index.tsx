import { LinkButton, Screen } from '@/components/form';
import { Languages } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Chats() {
  const { profile } = useSession();
  const language = Languages.find((item) => item.code === profile?.language)?.label;

  return (
    <Screen title="Chats" subtitle={`Signed in as ${profile?.display_name} · ${language}. No chats yet.`}>
      <LinkButton label="Sign out" onPress={() => supabase.auth.signOut()} />
    </Screen>
  );
}
