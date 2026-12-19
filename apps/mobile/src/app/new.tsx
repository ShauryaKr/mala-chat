import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { CountryCode } from 'libphonenumber-js';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field } from '@/components/form';
import { Page } from '@/components/page';
import { PhoneInput, toPhone } from '@/components/phone-input';
import { Brand } from '@/constants/brand';
import { languageName } from '@/lib/calls';
import { addRecent, clearRecents, loadRecents, removeRecent, type RecentPerson } from '@/lib/recent-searches';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { cleanUsername, usernameProblem } from '@/lib/username';

type Found = RecentPerson;

/** One person in a list: photo, name, @username and language. Tap to open their profile. */
function PersonRow({ person, onPress, onRemove }: { person: Found; onPress: () => void; onRemove?: () => void }) {
  return (
    <View style={styles.result}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${person.display_name}`} style={styles.rowTap} onPress={onPress}>
        <Avatar path={person.avatar_path} name={person.display_name} />
        <View style={styles.words}>
          <Text style={styles.name} numberOfLines={1}>{person.display_name}</Text>
          <Text style={styles.sub} numberOfLines={1}>{person.username ? `@${person.username} · ` : ''}{languageName(person.language)}</Text>
        </View>
      </Pressable>
      {onRemove ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${person.display_name} from recent searches`} style={styles.remove} onPress={onRemove}>
          <Ionicons name="close" size={20} color={Brand.gray} />
        </Pressable>
      ) : null}
    </View>
  );
}

export default function NewChat() {
  const { profile } = useSession();
  const me = profile!.id;
  const [mode, setMode] = useState<'username' | 'phone'>('username');
  const [username, setUsername] = useState('');
  const [country, setCountry] = useState<CountryCode>('IN');
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<Found | null>();
  const [results, setResults] = useState<{ query: string; people: Found[] }>();
  const [recents, setRecents] = useState<RecentPerson[]>(() => loadRecents(me));
  const phone = toPhone(number, country);
  const handle = cleanUsername(username);
  const typing = mode === 'username' && !!handle;

  // Searches while typing, after a short pause. Only the newest answer is shown.
  useEffect(() => {
    if (mode !== 'username' || !handle || usernameProblem(handle)) return;
    let current = true;
    const timer = setTimeout(async () => {
      const { data, error: failed } = await supabase.rpc('search_people', { p_query: handle });
      if (!current) return;
      if (failed) return setError(failed.message);
      setError('');
      setResults({ query: handle, people: (data as Found[]) ?? [] });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [mode, handle]);

  function pick(next: 'username' | 'phone') {
    setMode(next);
    setError('');
    setFound(undefined);
  }

  function open(person: Found) {
    setRecents(addRecent(me, person));
    router.push({ pathname: '/person/[id]', params: { id: person.id } });
  }

  async function search() {
    setBusy(true);
    setError('');
    setFound(undefined);
    try {
      const result = await supabase.rpc('find_person', { p_kind: 'phone', p_query: phone });
      if (result.error) return setError(result.error.message);
      setFound(((result.data as Found[]) ?? [])[0] ?? null);
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (!found) return;
    setBusy(true);
    setError('');
    try {
      const started = await supabase.rpc('start_conversation', { other: found.id });
      if (started.error) return setError(started.error.message);
      router.replace({ pathname: '/chat/[id]', params: { id: started.data as string, name: found.display_name } });
    } finally {
      setBusy(false);
    }
  }

  const shown = results?.query === handle ? results.people : undefined;
  const problem = typing ? usernameProblem(handle) : '';

  return (
    <Page title="New chat" back>
      <View style={styles.content}>
        <View style={styles.switch} accessibilityRole="tablist">
          {([['username', 'Username'], ['phone', 'Phone number']] as const).map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === value }}
              style={[styles.tab, mode === value && styles.tabOn]}
              onPress={() => pick(value)}>
              <Text style={[styles.tabText, mode === value && styles.tabTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {mode === 'phone' ? (
          <PhoneInput country={country} number={number} onCountry={setCountry} onNumber={(text) => { setNumber(text); setFound(undefined); }} />
        ) : (
          <Field
            value={username}
            onChangeText={setUsername}
            placeholder="@username"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Username"
          />
        )}
        <ErrorText message={error} />

        {mode === 'username' && !typing ? (
          recents.length > 0 ? (
            <View style={styles.list}>
              <View style={styles.head}>
                <Text style={styles.heading}>Recent</Text>
                <Pressable accessibilityRole="button" style={styles.clear} onPress={() => setRecents(clearRecents(me))}>
                  <Text style={styles.clearText}>Clear all</Text>
                </Pressable>
              </View>
              {recents.map((person) => (
                <PersonRow key={person.id} person={person} onPress={() => open(person)} onRemove={() => setRecents(removeRecent(me, person.id))} />
              ))}
            </View>
          ) : (
            <Text style={styles.none}>Type a username to find people. Tap someone to see their profile, follow them or send a message.</Text>
          )
        ) : null}

        {typing && problem ? <Text style={styles.none}>{problem}</Text> : null}
        {typing && !problem && !error && !shown ? <Text style={styles.none}>Searching…</Text> : null}
        {typing && !problem && shown && shown.length === 0 ? <Text style={styles.none}>No one found. Check the spelling.</Text> : null}
        {typing && !problem && shown && shown.length > 0 ? (
          <View style={styles.list}>
            {shown.map((person) => <PersonRow key={person.id} person={person} onPress={() => open(person)} />)}
          </View>
        ) : null}

        {mode === 'phone' ? (
          <>
            {found === null ? (
              <Text style={styles.none}>No one found with that number. They may not use Mala.chat yet.</Text>
            ) : null}
            {found ? (
              <View style={styles.result}>
                <View style={styles.rowTap}>
                  <Avatar name={found.display_name} />
                  <View style={styles.words}>
                    <Text style={styles.name} numberOfLines={1}>{found.display_name}</Text>
                    <Text style={styles.sub} numberOfLines={1}>{found.username ? `@${found.username} · ` : ''}{languageName(found.language)}</Text>
                  </View>
                </View>
              </View>
            ) : null}
            {found ? <Button label="Start chat" onPress={start} busy={busy} /> : <Button label="Search" onPress={search} busy={busy} disabled={!phone} />}
          </>
        ) : null}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16, paddingTop: 16 },
  switch: { flexDirection: 'row', backgroundColor: Brand.surface, borderRadius: 12, padding: 4 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  tabOn: { backgroundColor: Brand.saffron },
  tabText: { color: Brand.silver, fontSize: 15, fontWeight: '600' },
  tabTextOn: { color: Brand.onSaffron },
  none: { color: Brand.gray, fontSize: 14 },
  list: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { color: Brand.white, fontSize: 16, fontWeight: '600' },
  clear: { minHeight: 44, justifyContent: 'center' },
  clearText: { color: Brand.saffron, fontSize: 14, fontWeight: '600' },
  result: { flexDirection: 'row', alignItems: 'center', backgroundColor: Brand.surface, borderRadius: 14 },
  rowTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  remove: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.white, fontSize: 17, fontWeight: '600' },
  sub: { color: Brand.gray, fontSize: 14 },
});
