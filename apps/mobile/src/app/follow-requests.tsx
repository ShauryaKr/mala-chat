import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText, Field } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { SmallButton } from '@/components/small-button';
import { Brand, themed } from '@/constants/brand';
import { useLiveReload } from '@/lib/live';
import { supabase } from '@/lib/supabase';

type Person = { user_id: string; display_name: string; username: string | null; language: string; avatar_path: string | null };

const PAGE = 15;

/** People waiting for me to approve their follow. Manage selects several to confirm or delete together. */
export default function FollowRequests() {
  const [people, setPeople] = useState<Person[]>();
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('follow_requests_list');
    if (failed) return setError('Couldn’t load follow requests. Check your internet.');
    setError('');
    setPeople(data as Person[]);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useLiveReload(load);

  async function respond(ids: string[], action: 'confirm' | 'delete') {
    setBusy(true);
    setError('');
    const { error: failed } = await supabase.rpc('respond_follow_requests', { p_requesters: ids, p_action: action });
    setBusy(false);
    if (failed) return setError('Couldn’t do that. Check your internet and try again.');
    setPicked([]);
    setPeople((list) => list?.filter((p) => !ids.includes(p.user_id)));
  }

  const needle = search.trim().toLowerCase().replace(/^@/, '');
  const matches = (people ?? []).filter((p) => !needle || p.display_name.toLowerCase().includes(needle) || (p.username ?? '').includes(needle));
  const visible = matches.slice(0, shown);
  const toggle = (id: string) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  return (
    <Page
      title="Follow requests"
      back
      action={{ label: managing ? 'Cancel' : 'Manage', onPress: () => { setManaging(!managing); setPicked([]); } }}>
      <Field value={search} onChangeText={setSearch} placeholder="Search username or display name" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search follow requests" />
      <ErrorText message={error} />
      <PageScroll onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
        {people === undefined ? (
          error ? null : <ActivityIndicator color={Brand.accent} style={styles.wait} />
        ) : matches.length === 0 ? (
          <Text style={styles.hint}>{people.length === 0 ? 'No follow requests.' : 'No one matches that search.'}</Text>
        ) : (
          visible.map((person) => (
            <View key={person.user_id} style={styles.row}>
              {managing ? (
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: picked.includes(person.user_id) }} accessibilityLabel={`Select ${person.display_name}`} style={styles.check} onPress={() => toggle(person.user_id)}>
                  <Ionicons name={picked.includes(person.user_id) ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={picked.includes(person.user_id) ? Brand.accent : Brand.silver} />
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" accessibilityLabel={`Open ${person.display_name}’s profile`} style={styles.who} onPress={() => (managing ? toggle(person.user_id) : router.push({ pathname: '/person/[id]', params: { id: person.user_id } }))}>
                <Avatar path={person.avatar_path} name={person.display_name} size={48} />
                <View style={styles.flex}>
                  <Text style={styles.name} numberOfLines={1}>{person.username ?? person.display_name}</Text>
                  <Text style={styles.sub} numberOfLines={1}>{person.display_name}</Text>
                </View>
              </Pressable>
              {!managing ? (
                <View style={styles.buttons}>
                  <SmallButton label="Confirm" accessibilityLabel={`Confirm ${person.display_name}`} disabled={busy} onPress={() => respond([person.user_id], 'confirm')} />
                  <SmallButton quiet label="Delete" accessibilityLabel={`Delete request from ${person.display_name}`} disabled={busy} onPress={() => respond([person.user_id], 'delete')} />
                </View>
              ) : null}
            </View>
          ))
        )}
        {matches.length > shown ? (
          <Pressable accessibilityRole="button" style={styles.more} onPress={() => setShown(shown + PAGE)}>
            <Text style={styles.moreText}>Show more</Text>
            <Ionicons name="chevron-down" size={18} color={Brand.silver} />
          </Pressable>
        ) : null}
      </PageScroll>
      {managing ? (
        <View style={styles.bar}>
          <View style={styles.flex}><SmallButton label={`Confirm (${picked.length})`} accessibilityLabel={`Confirm ${picked.length} selected`} disabled={busy || picked.length === 0} onPress={() => respond(picked, 'confirm')} /></View>
          <View style={styles.flex}><SmallButton quiet label={`Delete (${picked.length})`} accessibilityLabel={`Delete ${picked.length} selected`} disabled={busy || picked.length === 0} onPress={() => respond(picked, 'delete')} /></View>
        </View>
      ) : null}
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 4, paddingTop: 12, paddingBottom: 32 },
  wait: { marginTop: 32 },
  hint: { color: Brand.gray, fontSize: 14, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 64 },
  check: { width: 36, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { color: Brand.text, fontSize: 16, fontWeight: '700' },
  sub: { color: Brand.gray, fontSize: 14 },
  buttons: { flexDirection: 'row', gap: 8 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48 },
  moreText: { color: Brand.silver, fontSize: 15, fontWeight: '600' },
  bar: { flexDirection: 'row', gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: Brand.surface },
}));
