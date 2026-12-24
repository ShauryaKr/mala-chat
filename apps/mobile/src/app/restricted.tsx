import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { SmallButton } from '@/components/small-button';
import { Brand, themed } from '@/constants/brand';
import { useLiveReload } from '@/lib/live';
import { withoutPostLink } from '@/lib/post-link';
import { supabase } from '@/lib/supabase';
import { shortAgo } from '@/lib/time';

type Restricted = {
  conversation_id: string;
  user_id: string;
  name: string;
  avatar_path: string | null;
  last_message: string | null;
  last_at: string;
};

/** Chats with people I restricted. They can still message me, but I get no badge or notification. */
export default function RestrictedScreen() {
  const [chats, setChats] = useState<Restricted[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('restricted_chats');
    if (failed) return setError('Couldn’t load this list. Check your internet.');
    setError('');
    setChats(data as Restricted[]);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useLiveReload(load);

  async function unrestrict(chat: Restricted) {
    setBusy(chat.user_id);
    const { error: failed } = await supabase.rpc('unrestrict_user', { p_user: chat.user_id });
    setBusy('');
    if (failed) return setError('Couldn’t unrestrict. Try again.');
    setChats((current) => current?.filter((c) => c.user_id !== chat.user_id));
  }

  return (
    <Page title="Restricted" back>
      <ErrorText message={error} />
      {chats === undefined ? (
        <ActivityIndicator color={Brand.accent} style={styles.wait} />
      ) : (
        <PageScroll onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
          <Text style={styles.hint}>
            These people can still message you, but you get no badge or notification. They can’t call you or see your stories.
          </Text>
          {chats.length === 0 ? <Text style={styles.hint}>You haven’t restricted anyone.</Text> : null}
          {chats.map((chat) => (
            <View key={chat.conversation_id} style={styles.row}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open chat with ${chat.name}`}
                style={styles.open}
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chat.conversation_id, name: chat.name } })}>
                <Avatar path={chat.avatar_path} name={chat.name} size={48} />
                <View style={styles.words}>
                  <Text style={styles.name} numberOfLines={1}>{chat.name}</Text>
                  <Text style={styles.hint} numberOfLines={1}>{withoutPostLink(chat.last_message ?? '')} · {shortAgo(chat.last_at)}</Text>
                </View>
              </Pressable>
              <SmallButton quiet label="Unrestrict" accessibilityLabel={`Unrestrict ${chat.name}`} disabled={busy === chat.user_id} onPress={() => unrestrict(chat)} />
            </View>
          ))}
        </PageScroll>
      )}
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  wait: { marginTop: 32 },
  content: { gap: 12, paddingTop: 12, paddingBottom: 32 },
  hint: { color: Brand.gray, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 64 },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.text, fontSize: 16, fontWeight: '600' },
}));
