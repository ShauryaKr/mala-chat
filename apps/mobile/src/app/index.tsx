import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text } from 'react-native';

import { ErrorText, LinkButton } from '@/components/form';
import { Page } from '@/components/page';
import { Brand } from '@/constants/brand';
import { supabase } from '@/lib/supabase';

type Chat = { conversation_id: string; name: string; last_message: string | null };

export default function Chats() {
  const [chats, setChats] = useState<Chat[]>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('chat_list');
    setError(failed?.message ?? '');
    if (!failed) setChats(data as Chat[]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const channel = supabase
        .channel(`list-${Math.random()}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, load)
        .subscribe();
      return () => {
        supabase.removeChannel(channel);
      };
    }, [load]),
  );

  return (
    <Page title="Chats" action={{ label: 'New chat', onPress: () => router.push('/new') }}>
      <ErrorText message={error} />
      <FlatList
        data={chats ?? []}
        keyExtractor={(chat) => chat.conversation_id}
        ListEmptyComponent={
          <Text style={styles.muted}>{chats ? 'No chats yet. Tap New chat.' : 'Loading…'}</Text>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            style={styles.row}
            onPress={() =>
              router.push({ pathname: '/chat/[id]', params: { id: item.conversation_id, name: item.name } })
            }>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.muted} numberOfLines={1}>{item.last_message ?? 'Say hello'}</Text>
          </Pressable>
        )}
      />
      <LinkButton label="Sign out" onPress={() => supabase.auth.signOut()} />
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: Brand.surface, gap: 4 },
  name: { color: Brand.white, fontSize: 17, fontWeight: '600' },
  muted: { color: Brand.gray, fontSize: 14 },
});
