import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page } from '@/components/page';
import { TabBar } from '@/components/tab-bar';
import { Brand } from '@/constants/brand';
import { supabase } from '@/lib/supabase';

type Chat = {
  conversation_id: string;
  name: string;
  avatar_path: string | null;
  last_message: string | null;
};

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
    <Page
      title="Chats"
      action={[
        { label: 'Settings', icon: 'settings-outline', onPress: () => router.push('/settings') },
        { label: 'New chat', onPress: () => router.push('/new') },
      ]}>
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
            <Avatar path={item.avatar_path} name={item.name} />
            <View style={styles.words}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={styles.muted} numberOfLines={1}>{item.last_message ?? 'Say hello'}</Text>
            </View>
          </Pressable>
        )}
      />
      <TabBar current="chats" />
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: Brand.surface, gap: 12 },
  words: { flex: 1, gap: 4 },
  name: { color: Brand.white, fontSize: 17, fontWeight: '600' },
  muted: { color: Brand.gray, fontSize: 14 },
});
