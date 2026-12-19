import { router } from 'expo-router';
import type { CountryCode } from 'libphonenumber-js';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field } from '@/components/form';
import { Page } from '@/components/page';
import { PhoneInput, toPhone } from '@/components/phone-input';
import { Brand } from '@/constants/brand';
import { languageName } from '@/lib/calls';
import { supabase } from '@/lib/supabase';
import { cleanUsername, usernameProblem } from '@/lib/username';

type Found = { id: string; display_name: string; username: string | null; language: string };

export default function NewChat() {
  const [mode, setMode] = useState<'username' | 'phone'>('username');
  const [username, setUsername] = useState('');
  const [country, setCountry] = useState<CountryCode>('IN');
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [found, setFound] = useState<Found | null>();
  const phone = toPhone(number, country);
  const handle = cleanUsername(username);
  const ready = mode === 'phone' ? !!phone : !!handle && !usernameProblem(handle);

  function pick(next: 'username' | 'phone') {
    setMode(next);
    setError('');
    setFound(undefined);
  }

  async function search() {
    setBusy(true);
    setError('');
    setFound(undefined);
    try {
      const result = await supabase.rpc('find_person', mode === 'phone' ? { p_kind: 'phone', p_query: phone } : { p_kind: 'username', p_query: handle });
      if (result.error) return setError(result.error.message);
      setFound((result.data as Found[])[0] ?? null);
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
            onChangeText={(text) => { setUsername(text); setFound(undefined); }}
            placeholder="@username"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Username"
            onSubmitEditing={() => ready && search()}
          />
        )}
        <ErrorText message={error} />
        {found === null ? (
          <Text style={styles.none}>
            {mode === 'phone'
              ? 'No one found with that number. They may not use Mala.chat yet, or they may have turned off finding by number. Try their username.'
              : 'No one found with that username. Check the spelling.'}
          </Text>
        ) : null}
        {found ? (
          <View style={styles.result}>
            <Avatar name={found.display_name} />
            <View style={styles.words}>
              <Text style={styles.name} numberOfLines={1}>{found.display_name}</Text>
              <Text style={styles.sub} numberOfLines={1}>{found.username ? `@${found.username} · ` : ''}{languageName(found.language)}</Text>
            </View>
          </View>
        ) : null}
        {found ? <Button label="Start chat" onPress={start} busy={busy} /> : <Button label="Search" onPress={search} busy={busy} disabled={!ready} />}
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
  result: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: Brand.surface, borderRadius: 14, padding: 14 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.white, fontSize: 17, fontWeight: '600' },
  sub: { color: Brand.gray, fontSize: 14 },
});
