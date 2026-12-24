import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText, LinkButton } from '@/components/form';
import { GlassRing } from '@/components/glass-ring';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { Brand, ink, themed } from '@/constants/brand';
import { closeFriends, setCloseFriend, type CloseFriend } from '@/lib/stories';

/** Who sees the stories I share only with Close Friends. */
export default function CloseFriends() {
  const [people, setPeople] = useState<CloseFriend[]>();
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    return closeFriends().then(setPeople, (caught: Error) => setError(caught.message));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const mark = (id: string, close: boolean) => setPeople((all) => all?.map((one) => (one.user_id === id ? { ...one, close } : one)));
  const toggle = async (person: CloseFriend) => {
    setError('');
    mark(person.user_id, !person.close);
    try {
      await setCloseFriend(person.user_id, !person.close);
    } catch (caught) {
      mark(person.user_id, person.close);
      setError((caught as Error).message);
    }
  };
  const find = search.trim().toLowerCase().replace(/^@/, '');
  const shown = people?.filter((one) => one.display_name.toLowerCase().includes(find) || !!one.username?.toLowerCase().includes(find));
  const chosen = people?.filter((one) => one.close).length ?? 0;
  return (
    <Page title="Close Friends" subtitle={people ? (chosen === 1 ? '1 person' : `${chosen} people`) : undefined} back>
      <PageScroll onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <Text style={styles.note}>They see the stories you share only with Close Friends. Nobody is told when you add or remove them.</Text>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Brand.gray} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Search" placeholderTextColor={Brand.gray} accessibilityLabel="Search people" testID="pill-input" autoCorrect={false} style={styles.input} />
        </View>
        <ErrorText message={error} />
        {!people ? (error ? <LinkButton label="Try again" onPress={() => void load()} /> : <View style={styles.wait}><GlassRing size={48} /></View>) : null}
        {people && !people.length ? <Text style={styles.note}>People you follow, and people who follow you, show here.</Text> : null}
        {people?.length && !shown?.length ? <Text style={styles.note}>Nobody with that name.</Text> : null}
        {shown?.map((person) => (
          <Pressable key={person.user_id} accessibilityRole="checkbox" accessibilityLabel={person.display_name} accessibilityState={{ checked: person.close }} aria-checked={person.close} onPress={() => void toggle(person)} style={styles.row}>
            <Avatar path={person.avatar_path} name={person.display_name} size={46} />
            <View style={styles.words}>
              <Text style={styles.name} numberOfLines={1}>{person.display_name}</Text>
              {person.username ? <Text style={styles.user} numberOfLines={1}>@{person.username}</Text> : null}
            </View>
            <View style={[styles.tick, person.close && styles.tickOn]}>{person.close ? <Ionicons name="star" size={14} color="#FFFFFF" /> : null}</View>
          </Pressable>
        ))}
      </PageScroll>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 6, paddingTop: 14, paddingBottom: 40 },
  note: { color: Brand.silver, fontSize: 14, lineHeight: 20, paddingBottom: 6 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, minHeight: 46, borderRadius: 15, backgroundColor: ink(0.08), marginBottom: 6 },
  input: { flex: 1, color: Brand.text, fontSize: 16, minHeight: 46 },
  wait: { alignItems: 'center', paddingVertical: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62 },
  words: { flex: 1 },
  name: { color: Brand.text, fontSize: 16, fontWeight: '600' },
  user: { color: Brand.silver, fontSize: 13 },
  tick: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: ink(0.4), alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: '#1FA463', borderColor: '#1FA463' },
}));
