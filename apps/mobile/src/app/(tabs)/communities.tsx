import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page } from '@/components/page';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Brand } from '@/constants/brand';
import { supabase } from '@/lib/supabase';
import { useHyperlocal } from '@/lib/hyperlocal';
import { badgeText } from '@/lib/unread';

type Community = {
  conversation_id: string;
  name: string;
  description: string | null;
  avatar_path: string | null;
  members: number;
  joined: boolean;
  unread: number;
  hyperlocal: boolean;
};

const open = (item: Community) =>
  router.push({ pathname: '/chat/[id]', params: { id: item.conversation_id, name: item.name, community: '1' } });

export default function Communities() {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; list: Community[] }>();
  const [joining, setJoining] = useState('');
  const [error, setError] = useState('');
  const { here } = useHyperlocal();

  const load = useCallback(async (text: string) => {
    const { data, error: failed } = await supabase.rpc('list_communities', { p_query: text.trim() || null });
    setError(failed?.message ?? '');
    if (!failed) setFound({ query: text, list: data as Community[] });
  }, []);

  // Reload when the tab comes into view, and a moment after typing stops.
  useFocusEffect(
    useCallback(() => {
      load(query);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load]),
  );
  useEffect(() => {
    const timer = setTimeout(() => load(query), 300);
    return () => clearTimeout(timer);
  }, [query, load]);

  async function join(item: Community) {
    setJoining(item.conversation_id);
    setError('');
    const { error: failed } = await supabase.rpc('join_community', { p_conversation: item.conversation_id });
    setJoining('');
    if (failed) return setError(failed.message);
    setFound((current) =>
      current && { ...current, list: current.list.map((c) => (c === item ? { ...c, joined: true, members: c.members + 1, unread: 0 } : c)) },
    );
    open(item);
  }

  const list = found?.list ?? [];
  return (
    <Page title="Communities">
      <View style={styles.flex}>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Brand.gray} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search communities"
            placeholderTextColor={Brand.gray}
            accessibilityLabel="Search communities"
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.searchInput}
          />
        </View>
        <ErrorText message={error} />
        <FlatList
          data={list}
          keyExtractor={(item) => item.conversation_id}
          contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE + 60 }}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={here?.suggest ? `Hyperlocal. You are in ${here.name}. Join the neighbourhood.` : 'Hyperlocal, communities for your own area'}
              style={styles.hyper}
              onPress={() => router.push('/hyperlocal')}>
              <View style={styles.hyperIcon}>
                <Ionicons name="location" size={22} color={Brand.saffron} />
              </View>
              <View style={styles.words}>
                <Text style={styles.name}>Hyperlocal</Text>
                {here?.suggest ? (
                  <Text style={styles.suggest}>You are in {here.name}. Join your neighbours?</Text>
                ) : (
                  <Text style={styles.muted}>Anonymous chat for your own area</Text>
                )}
              </View>
              {here?.suggest ? <View style={styles.dot} /> : <Ionicons name="chevron-forward" size={20} color={Brand.gray} />}
            </Pressable>
          }
          ListEmptyComponent={
            <Text style={styles.muted}>
              {!found
                ? 'Loading…'
                : found.query.trim()
                  ? 'Nothing matches that. Try another word, or create it with the + button.'
                  : 'No communities yet. Tap the + button to create the first one.'}
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.joined ? `Open ${item.name}${item.unread > 0 ? `, ${item.unread} unread` : ''}` : `${item.name}, not joined`}
              style={styles.row}
              onPress={() => (item.joined ? open(item) : undefined)}>
              <Avatar path={item.avatar_path} name={item.name} bucket="community-avatars" />
              <View style={styles.words}>
                <View style={styles.nameRow}>
                  {item.hyperlocal ? <Ionicons name="location" size={14} color={Brand.saffron} /> : null}
                  <Text style={[styles.name, styles.nameText, item.unread > 0 && styles.unreadName]} numberOfLines={1}>{item.name}</Text>
                </View>
                {item.description ? <Text style={styles.muted} numberOfLines={1}>{item.description}</Text> : null}
                <Text style={styles.count}>{item.members} {item.members === 1 ? 'member' : 'members'}</Text>
              </View>
              {item.joined ? (
                item.unread > 0 ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{badgeText(item.unread)}</Text>
                  </View>
                ) : (
                  <Ionicons name="chevron-forward" size={20} color={Brand.gray} />
                )
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Join ${item.name}`}
                  disabled={joining === item.conversation_id}
                  style={[styles.join, joining === item.conversation_id && styles.joinOff]}
                  onPress={() => join(item)}>
                  <Text style={styles.joinText}>{joining === item.conversation_id ? 'Joining…' : 'Join'}</Text>
                </Pressable>
              )}
            </Pressable>
          )}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Create a community"
          style={styles.fab}
          onPress={() => router.push('/community/new')}>
          <Ionicons name="add" size={30} color={Brand.onSaffron} />
        </Pressable>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Brand.surface, borderRadius: 12, paddingHorizontal: 14, minHeight: 46, marginTop: 4, marginBottom: 8 },
  searchInput: { flex: 1, color: Brand.white, fontSize: 16, minHeight: 44 },
  hyper: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: Brand.surface },
  hyperIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: Brand.surface, alignItems: 'center', justifyContent: 'center' },
  suggest: { color: Brand.saffron, fontSize: 14, fontWeight: '600' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Brand.saffron },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  nameText: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: Brand.surface },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.white, fontSize: 17, fontWeight: '600' },
  unreadName: { fontWeight: '800' },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: Brand.green, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: Brand.onSaffron, fontSize: 12, fontWeight: '800' },
  muted: { color: Brand.gray, fontSize: 14 },
  count: { color: Brand.silver, fontSize: 12 },
  join: { minHeight: 40, minWidth: 64, paddingHorizontal: 16, borderRadius: 20, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  joinOff: { opacity: 0.6 },
  joinText: { color: Brand.onSaffron, fontSize: 15, fontWeight: '700' },
  fab: {
    position: 'absolute', right: 4, bottom: TAB_BAR_SPACE - 16, width: 56, height: 56, borderRadius: 28,
    backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center', elevation: 6,
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
  },
});
