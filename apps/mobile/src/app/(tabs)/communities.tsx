import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PageList } from '@/components/page-list';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { keepSame } from '@/lib/lists';
import { readCopy, saveCopy } from '@/lib/saved-copy';
import { supabase } from '@/lib/supabase';
import { NearbyCommunities } from '@/components/nearby-communities';
import { leavesText, useHyperlocal } from '@/lib/hyperlocal';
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
  leaves_at: string | null;
};

type Row = { kind: 'header'; key: string; title: string; text: string } | { kind: 'item'; key: string; item: Community };

/** Neighbourhood communities first, then everything else, each under its own heading. */
function withHeadings(list: Community[]): Row[] {
  const near = list.filter((c) => c.hyperlocal);
  const rest = list.filter((c) => !c.hyperlocal);
  const rows: Row[] = [];
  const add = (items: Community[]) => items.forEach((item) => rows.push({ kind: 'item', key: item.conversation_id, item }));
  if (near.length === 0) {
    add(rest);
    return rows;
  }
  rows.push({ kind: 'header', key: 'h-near', title: 'Neighbourhood', text: 'Anonymous · you leave after 15 days' });
  add(near);
  if (rest.length > 0) {
    rows.push({ kind: 'header', key: 'h-rest', title: 'Communities', text: 'Public and created by people' });
    add(rest);
  }
  return rows;
}

const open = (item: Community) =>
  router.push({ pathname: '/chat/[id]', params: { id: item.conversation_id, name: item.name, community: '1' } });

export default function Communities() {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; list: Community[] } | undefined>(() => {
    const list = readCopy<Community[]>('communities');
    return list && { query: '', list };
  });
  const [joining, setJoining] = useState('');
  const [error, setError] = useState('');
  const { check } = useHyperlocal();

  const load = useCallback(async (text: string) => {
    const { data, error: failed } = await supabase.rpc('list_communities', { p_query: text.trim() || null });
    setError(failed?.message ?? '');
    if (!failed && !text.trim()) saveCopy('communities', data);
    if (!failed) setFound(keepSame<{ query: string; list: Community[] } | undefined>({ query: text, list: data as Community[] }));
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
  const rows = withHeadings(list);
  return (
    <Page title="">
      <View style={styles.flex}>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Brand.gray} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search communities"
            testID="pill-input"
            placeholderTextColor={Brand.gray}
            accessibilityLabel="Search communities"
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.searchInput}
          />
        </View>
        <ErrorText message={error} />
        <PageList onRefresh={() => Promise.all([load(query), check({ force: true })])} keyboardDismissMode="on-drag"
          data={rows}
          keyExtractor={(row) => row.key}
          contentContainerStyle={[{ paddingBottom: TAB_BAR_SPACE + 60 }, pageScroll.tabSheet]}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={<NearbyCommunities />}
          ListEmptyComponent={
            <Text style={styles.muted}>
              {!found
                ? 'Loading…'
                : found.query.trim()
                  ? 'Nothing matches that. Try another word, or create it with the + button.'
                  : 'No communities yet. Tap the + button to create the first one.'}
            </Text>
          }
          renderItem={({ item: row }) => {
            if (row.kind === 'header')
              return (
                <View style={styles.heading} accessibilityRole="header">
                  <Text style={styles.headingTitle}>{row.title}</Text>
                  <Text style={styles.headingText}>{row.text}</Text>
                </View>
              );
            const item = row.item;
            return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.joined ? `Open ${item.name}${item.unread > 0 ? `, ${item.unread} unread` : ''}` : `${item.name}, not joined`}
              style={styles.row}
              onPress={() => (item.joined ? open(item) : undefined)}>
              <Avatar path={item.avatar_path} name={item.name} bucket="community-avatars" />
              <View style={styles.words}>
                <View style={styles.nameRow}>
                  {item.hyperlocal ? <Ionicons name="location" size={14} color={Brand.accent} /> : null}
                  <Text style={[styles.name, styles.nameText, item.unread > 0 && styles.unreadName]} numberOfLines={1}>{item.name}</Text>
                </View>
                {item.description ? <Text style={styles.muted} numberOfLines={1}>{item.description}</Text> : null}
                <Text style={styles.count}>
                  {item.members} {item.members === 1 ? 'member' : 'members'}
                  {item.hyperlocal && item.leaves_at ? ` · ${leavesText(item.leaves_at)}` : ''}
                </Text>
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
            );
          }}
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

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  heading: { paddingTop: 16, paddingBottom: 6, borderBottomWidth: 2, borderBottomColor: Brand.saffron, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  headingTitle: { color: Brand.text, fontSize: 15, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  headingText: { flex: 1, color: Brand.gray, fontSize: 12 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Brand.surface, borderRadius: 12, paddingHorizontal: 14, minHeight: 46, marginTop: 4, marginBottom: 8 },
  searchInput: { flex: 1, color: Brand.text, fontSize: 16, minHeight: 44 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  nameText: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: Brand.surface },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.text, fontSize: 17, fontWeight: '600' },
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
}));
