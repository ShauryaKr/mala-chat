import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { languageName } from '@/lib/calls';
import { useLiveReload } from '@/lib/live';
import { supabase } from '@/lib/supabase';

type Person = { user_id: string; display_name: string; username: string | null; language: string | null; avatar_path: string | null };

/** Who follows a person, or who they follow. Private accounts show this only to the owner and their followers. */
export default function FollowList() {
  const { id, kind } = useLocalSearchParams<{ id: string; kind?: string }>();
  const which = kind === 'following' ? 'following' : 'followers';
  const [people, setPeople] = useState<Person[]>();
  const [error, setError] = useState('');

  const load = useCallback(() => {
    supabase.rpc('follow_list', { p_user: id, p_kind: which }).then(({ data, error: failed }) => {
      if (failed) return setError('Couldn’t load this list. Check your internet.');
      setError('');
      setPeople(data as Person[]);
    });
  }, [id, which]);
  useEffect(() => {
    load();
  }, [load]);
  useLiveReload(load);

  return (
    <Page title={which === 'followers' ? 'Followers' : 'Following'} back>
      <PageScroll onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <ErrorText message={error} />
        {people === undefined ? (
          error ? null : <ActivityIndicator color={Brand.accent} style={styles.wait} />
        ) : people.length === 0 ? (
          <Text style={styles.hint}>{which === 'followers' ? 'No followers to show yet.' : 'Not following anyone yet.'}</Text>
        ) : (
          people.map((person) => (
            <Pressable key={person.user_id} accessibilityRole="button" accessibilityLabel={`Open ${person.display_name}’s profile`} style={styles.row} onPress={() => router.push({ pathname: '/person/[id]', params: { id: person.user_id } })}>
              <Avatar path={person.avatar_path} name={person.display_name} size={48} />
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={1}>{person.username ?? person.display_name}</Text>
                <Text style={styles.sub} numberOfLines={1}>{[person.display_name, person.language ? languageName(person.language) : ''].filter(Boolean).join(' · ')}</Text>
              </View>
            </Pressable>
          ))
        )}
      </PageScroll>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 4, paddingTop: 12, paddingBottom: 32 },
  wait: { marginTop: 32 },
  hint: { color: Brand.gray, fontSize: 14, marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
  name: { color: Brand.text, fontSize: 16, fontWeight: '700' },
  sub: { color: Brand.gray, fontSize: 14 },
}));
