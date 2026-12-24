import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text } from 'react-native';

import { Field } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { SMOOTH } from '@/lib/lists';
import { supabase } from '@/lib/supabase';

type Hit = { id: string; original_text: string | null; created_at: string };

/** Search the words in this chat. Tapping a result opens the chat at that message. */
export default function ChatSearch() {
  const { id, name, group } = useLocalSearchParams<{ id: string; name?: string; group?: string }>();
  const [text, setText] = useState('');
  const [hits, setHits] = useState<{ query: string; list: Hit[] }>();
  const [error, setError] = useState('');
  const key = text.trim();

  useEffect(() => {
    if (key.length < 2) return;
    let alive = true;
    const timer = setTimeout(async () => {
      const safe = key.replace(/[%_,()]/g, ' ');
      const { data, error: failed } = await supabase
        .from('messages')
        .select('id, original_text, created_at')
        .eq('conversation_id', id)
        .eq('kind', 'text')
        .is('deleted_at', null)
        .ilike('original_text', `%${safe}%`)
        .order('created_at', { ascending: false })
        .limit(50);
      if (!alive) return;
      setError(failed ? 'Couldn’t search. Check your internet.' : '');
      setHits({ query: key, list: (data as Hit[] | null) ?? [] });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id, key]);

  const list = key.length >= 2 && hits?.query === key ? hits.list : undefined;
  const open = (hit: Hit) =>
    router.push({ pathname: '/chat/[id]', params: { id, name: name ?? '', at: hit.id, ...(group === '1' ? { community: '1', group: '1' } : {}) } });

  return (
    <Page title="Search chat" back>
      <Field value={text} onChangeText={setText} placeholder="Search this chat" autoFocus autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search this chat" />
      {error ? <Text style={styles.hint}>{error}</Text> : key.length < 2 ? <Text style={styles.hint}>Type at least 2 letters.</Text> : !list ? <Text style={styles.hint}>Searching…</Text> : list.length === 0 ? <Text style={styles.hint}>No messages found. This searches the words as they were written, not translations.</Text> : null}
      <FlatList {...SMOOTH} style={pageScroll.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        data={list ?? []}
        keyExtractor={(hit) => hit.id}
        contentContainerStyle={[styles.list, pageScroll.sheet]}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={`Open message: ${item.original_text}`} style={styles.row} onPress={() => open(item)}>
            <Text style={styles.date}>{new Date(item.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</Text>
            <Text style={styles.text} numberOfLines={3}>{item.original_text}</Text>
          </Pressable>
        )}
      />
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  list: { paddingBottom: 48 },
  hint: { color: Brand.gray, fontSize: 14, paddingVertical: 12 },
  row: { gap: 2, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Brand.raised },
  date: { color: Brand.gray, fontSize: 12 },
  text: { color: Brand.text, fontSize: 16 },
}));
