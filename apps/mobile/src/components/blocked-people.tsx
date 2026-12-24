import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { useLiveReload } from '@/lib/live';
import { supabase } from '@/lib/supabase';

type Blocked = { user_id: string; display_name: string; username: string | null; kind: 'personal' | 'complete' };

/** The people I blocked, with an Unblock button. Shown in Settings under Privacy. */
export function BlockedPeople() {
  const [people, setPeople] = useState<Blocked[]>();
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_blocks');
    if (error) return setNote('Couldn’t load your blocked people. Check your internet.');
    setNote('');
    setPeople(data as Blocked[]);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load);

  async function unblock(person: Blocked) {
    setBusy(person.user_id);
    const { error } = await supabase.rpc('unblock_user', { p_user: person.user_id });
    setBusy('');
    if (error) return setNote('Couldn’t unblock. Try again.');
    setPeople((current) => current?.filter((p) => p.user_id !== person.user_id));
  }

  async function switchKind(person: Blocked) {
    const next = person.kind === 'personal' ? 'complete' : 'personal';
    setBusy(person.user_id);
    const { error } = await supabase.rpc('block_user', { p_user: person.user_id, p_kind: next });
    setBusy('');
    if (error) return setNote('Couldn’t change the block. Try again.');
    setPeople((current) => current?.map((p) => (p.user_id === person.user_id ? { ...p, kind: next } : p)));
  }

  return (
    <View style={styles.box}>
      <Text style={styles.title}>Blocked people</Text>
      {people === undefined ? (
        <Text style={styles.hint}>{note || 'Loading…'}</Text>
      ) : people.length === 0 ? (
        <Text style={styles.hint}>You haven’t blocked anyone. Blocked people can’t message or call you, and they aren’t told.</Text>
      ) : (
        people.map((person) => (
          <View key={person.user_id} style={styles.row}>
            <View style={styles.words}>
              <Text style={styles.name} numberOfLines={1}>{person.display_name}</Text>
              {person.username ? <Text style={styles.hint} numberOfLines={1}>@{person.username}</Text> : null}
              <Text style={styles.hint}>{person.kind === 'complete' ? 'Complete block' : 'Personal block'}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Switch ${person.display_name} to ${person.kind === 'personal' ? 'complete' : 'personal'} block`}
              disabled={busy === person.user_id}
              style={styles.tap}
              onPress={() => switchKind(person)}>
              <Text style={styles.action}>{person.kind === 'personal' ? 'Make complete' : 'Make personal'}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Unblock ${person.display_name}`}
              disabled={busy === person.user_id}
              style={styles.tap}
              onPress={() => unblock(person)}>
              <Text style={styles.action}>{busy === person.user_id ? 'Unblocking…' : 'Unblock'}</Text>
            </Pressable>
          </View>
        ))
      )}
      {people && note ? <Text style={styles.hint}>{note}</Text> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  box: { gap: 8, marginTop: 8 },
  title: { color: Brand.text, fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.text, fontSize: 16 },
  hint: { color: Brand.gray, fontSize: 14 },
  tap: { minHeight: 44, justifyContent: 'center' },
  action: { color: Brand.accent, fontSize: 15, fontWeight: '600' },
}));
