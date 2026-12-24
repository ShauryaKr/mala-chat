import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { loadRecents, type RecentPerson } from '@/lib/recent-searches';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Person = RecentPerson;
const MIN_OTHERS = 2;

/** Make a group: a name, then at least 2 other people. The creator becomes the group's creator. */
export default function NewGroup() {
  const { with: withId } = useLocalSearchParams<{ with?: string }>();
  const { profile } = useSession();
  const me = profile!.id;
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<{ query: string; list: Person[] }>();
  const [picked, setPicked] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recents] = useState(() => loadRecents(me));
  const key = search.trim().replace(/^@/, '').toLowerCase();

  useEffect(() => {
    if (!key) return;
    let current = true;
    const timer = setTimeout(async () => {
      const { data, error: failed } = await supabase.rpc('search_people', { p_query: key, p_limit: 8 });
      if (!current) return;
      if (failed) return setError(failed.message);
      setError('');
      setFound({ query: key, list: (data as Person[]) ?? [] });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key]);

  // Coming from someone's chat info page: they are already chosen.
  useEffect(() => {
    if (!withId) return;
    supabase.rpc('person_profile', { p_user: withId }).then(({ data }) => {
      const found = (data as Person[] | null)?.[0];
      if (found) setPicked((current) => (current.some((p) => p.id === found.id) ? current : [...current, found]));
    });
  }, [withId]);

  const isPicked = (person: Person) => picked.some((p) => p.id === person.id);
  const toggle = (person: Person) =>
    setPicked((current) => (current.some((p) => p.id === person.id) ? current.filter((p) => p.id !== person.id) : [...current, person]));

  const list = key ? (found?.query === key ? found.list : undefined) : recents;
  const ready = name.trim().length >= 2 && picked.length >= MIN_OTHERS;

  async function create() {
    setBusy(true);
    setError('');
    const { data, error: failed } = await supabase.rpc('create_group', {
      p_name: name.trim(),
      p_description: about.trim() || null,
      p_members: picked.map((p) => p.id),
    });
    setBusy(false);
    if (failed) return setError(failed.message);
    router.replace({ pathname: '/chat/[id]', params: { id: data as string, name: name.trim(), community: '1', group: '1' } });
  }

  return (
    <Page title="New group" back>
      <ScrollView style={pageScroll.list} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <Field value={name} onChangeText={setName} placeholder="Group name" maxLength={50} accessibilityLabel="Group name" />
        <Field value={about} onChangeText={setAbout} placeholder="What is this group about? (optional)" maxLength={300} multiline style={styles.about} accessibilityLabel="Description" />

        <Text style={styles.heading}>Add people</Text>
        <Text style={styles.hint}>Choose at least {MIN_OTHERS} people. Someone whose settings don’t let you add them gets an invitation instead.</Text>
        {picked.length > 0 ? (
          <View style={styles.chips}>
            {picked.map((person) => (
              <Pressable key={person.id} accessibilityRole="button" accessibilityLabel={`Remove ${person.display_name}`} style={styles.chip} onPress={() => toggle(person)}>
                <Text style={styles.chipText} numberOfLines={1}>{person.display_name}</Text>
                <Ionicons name="close" size={16} color={Brand.onSaffron} />
              </Pressable>
            ))}
          </View>
        ) : null}
        <Field value={search} onChangeText={setSearch} placeholder="Search by name or username" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search people" />

        {key && !list && !error ? <Text style={styles.hint}>Searching…</Text> : null}
        {key && list && list.length === 0 ? <Text style={styles.hint}>No one found. Check the spelling.</Text> : null}
        {!key && recents.length > 0 ? <Text style={styles.hint}>Recent</Text> : null}
        {list?.map((person) => (
          <Pressable
            key={person.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isPicked(person) }}
            accessibilityLabel={`${person.display_name}${isPicked(person) ? ', selected' : ''}`}
            style={styles.row}
            onPress={() => toggle(person)}>
            <Avatar path={person.avatar_path} name={person.display_name} />
            <View style={styles.words}>
              <Text style={styles.name} numberOfLines={1}>{person.display_name}</Text>
              <Text style={styles.sub} numberOfLines={1}>{person.username ? `@${person.username}` : ''}</Text>
            </View>
            <Ionicons name={isPicked(person) ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={isPicked(person) ? Brand.accent : Brand.gray} />
          </Pressable>
        ))}

        <ErrorText message={error} />
        <Button label={picked.length >= MIN_OTHERS ? `Create group (${picked.length + 1} people)` : 'Create group'} onPress={create} busy={busy} disabled={!ready} />
      </ScrollView>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 12, paddingTop: 12, paddingBottom: 48 },
  about: { minHeight: 80, textAlignVertical: 'top' },
  heading: { color: Brand.text, fontSize: 18, fontWeight: '700', marginTop: 8 },
  hint: { color: Brand.gray, fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Brand.saffron, borderRadius: 18, paddingHorizontal: 12, minHeight: 36, maxWidth: 200 },
  chipText: { color: Brand.onSaffron, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: Brand.surface, borderRadius: 14, padding: 12 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.text, fontSize: 17, fontWeight: '600' },
  sub: { color: Brand.gray, fontSize: 14 },
}));
