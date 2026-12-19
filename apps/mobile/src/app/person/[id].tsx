import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText } from '@/components/form';
import { Page } from '@/components/page';
import { Stats } from '@/components/stats';
import { Brand } from '@/constants/brand';
import { languageName } from '@/lib/calls';
import { useSession } from '@/lib/session';
import { useStartCall } from '@/lib/start-call';
import { supabase } from '@/lib/supabase';

type Person = { id: string; display_name: string; username: string | null; language: string; bio: string | null; avatar_path: string | null; conversation_id: string | null };

/** Another person's profile: photo (if they allow it), name, language and bio. */
export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useSession();
  const [person, setPerson] = useState<Person | null>();
  const [error, setError] = useState('');
  const call = useStartCall(setError);

  useEffect(() => {
    supabase.rpc('person_profile', { p_user: id }).then(({ data, error: failed }) => {
      if (failed) setError('Couldn’t load this profile. Check your internet and try again.');
      setPerson((data as Person[] | null)?.[0] ?? null);
    });
  }, [id]);

  // A chat exists once either person has started one. Messaging or calling creates it if needed.
  async function conversation() {
    if (person?.conversation_id) return person.conversation_id;
    const { data, error: failed } = await supabase.rpc('start_conversation', { other: id });
    if (failed) throw new Error(failed.message);
    return data as string;
  }
  async function message() {
    setError('');
    try {
      router.push({ pathname: '/chat/[id]', params: { id: await conversation(), name: person!.display_name } });
    } catch (caught) {
      setError((caught as Error).message);
    }
  }
  async function voice() {
    setError('');
    try {
      await call.start(await conversation());
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  return (
    <Page title="Profile" back>
      {person === undefined ? (
        <ActivityIndicator color={Brand.saffron} style={styles.wait} />
      ) : person === null ? (
        <View style={styles.content}>
          <Text style={styles.bio}>This profile isn’t available.</Text>
          <ErrorText message={error} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.top}>
            <Avatar path={person.avatar_path} name={person.display_name} size={88} />
            <Stats />
          </View>
          <View style={styles.words}>
            <Text style={styles.name} numberOfLines={2}>{person.display_name}</Text>
            {person.username ? <Text style={styles.username}>@{person.username}</Text> : null}
            <View style={styles.chip}><Text style={styles.chipText}>Speaks {languageName(person.language)}</Text></View>
          </View>
          {person.bio ? <Text style={styles.bio}>{person.bio}</Text> : null}
          <ErrorText message={error} />
          {person.id !== profile!.id ? (
            <View style={styles.buttons}>
              <View style={styles.flex}><Button label="Message" onPress={message} /></View>
              <View style={styles.flex}><Button label="Voice call" onPress={voice} /></View>
            </View>
          ) : null}
          <View style={styles.soon}>
            <Text style={styles.soonText}>Posts and reels will appear here.</Text>
          </View>
        </ScrollView>
      )}
      {call.modal}
    </Page>
  );
}

const styles = StyleSheet.create({
  wait: { marginTop: 48 },
  content: { gap: 16, paddingTop: 16, paddingBottom: 48 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  words: { gap: 6 },
  username: { color: Brand.silver, fontSize: 15 },
  name: { color: Brand.white, fontSize: 20, fontWeight: '700' },
  chip: { alignSelf: 'flex-start', backgroundColor: Brand.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { color: Brand.silver, fontSize: 13 },
  bio: { color: Brand.white, fontSize: 16, lineHeight: 22 },
  buttons: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
  soon: { backgroundColor: Brand.surface, borderRadius: 16, padding: 20, alignItems: 'center' },
  soonText: { color: Brand.gray, fontSize: 14 },
});
