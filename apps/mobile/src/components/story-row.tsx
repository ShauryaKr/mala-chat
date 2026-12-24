import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Pressable } from '@/components/pressable';
import { PAPERS, Shade } from '@/components/story-words';
import { Brand, ink, themed } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { useRail, type RailPerson } from '@/lib/stories';
import { supabase } from '@/lib/supabase';

const CLOSE = '#1FA463';
const open = (user: string) => router.push({ pathname: '/stories/[user]', params: { user } });
const create = () => router.push({ pathname: '/create', params: { mode: 'story' } });

/** Tall card, not a circle. A saffron edge means there is something new; a green one, new for Close Friends. */
function Card({ person }: { person: RailPerson }) {
  const edge = person.fresh ? (person.close ? CLOSE : Brand.saffron) : ink(0.22);
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel={person.mine ? 'Your story' : `${person.name}’s story${person.fresh ? ', new' : ''}`} onPress={() => open(person.user_id)} style={[styles.card, { borderColor: edge, backgroundColor: PAPERS[person.background] ?? PAPERS[0] }]}>
        {person.thumbUrl ? <Image source={{ uri: person.thumbUrl, cacheKey: person.thumbKey ?? undefined }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" /> : <Text style={styles.words} numberOfLines={4}>{person.words}</Text>}
        <Shade at="bottom" height={56} />
        <View style={styles.face}><Avatar path={person.avatar_path} name={person.name} size={28} /></View>
        <Text style={styles.name} numberOfLines={1}>{person.mine ? 'Your story' : person.name}</Text>
      </Pressable>
      {person.mine ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Add to your story" hitSlop={8} onPress={create} style={styles.add}><Ionicons name="add" size={18} color={Brand.onSaffron} /></Pressable>
      ) : null}
    </View>
  );
}

/** The row of stories at the top of Home: mine first, then people I follow, new ones first. */
export function StoryRow() {
  const people = useRail() ?? [];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {people.some((person) => person.mine) ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel="Your story" onPress={create} style={[styles.card, styles.own]}>
          <Ionicons name="add" size={30} color={Brand.accent} />
          <Text style={styles.ownName} numberOfLines={1}>Your story</Text>
        </Pressable>
      )}
      {people.map((person) => <Card key={person.user_id} person={person} />)}
    </ScrollView>
  );
}

/** The photo on a profile. With a story it gets a ring, and tapping it opens the story. */
export function StoryFace({ user, path, name, size }: { user: string; path: string | null; name: string; size: number }) {
  const { profile } = useSession();
  const [state, setState] = useState<'none' | 'seen' | 'new'>('none');
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      supabase.rpc('story_state', { p_user: user }).then(({ data }) => alive && setState(data === 'new' || data === 'seen' ? data : 'none'));
      return () => {
        alive = false;
      };
    }, [user]),
  );
  const face = <Avatar path={path} name={name} size={size} circle />;
  if (state === 'none') return face;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={user === profile?.id ? 'See your story' : `See the story of ${name}`} onPress={() => open(user)} style={[styles.ring, { borderRadius: size, borderColor: state === 'new' || user === profile?.id ? Brand.saffron : ink(0.3) }]}>
      {face}
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { gap: 10, paddingVertical: 8 },
  card: { width: 84, height: 120, borderRadius: 20, borderWidth: 2, overflow: 'hidden', justifyContent: 'flex-end', padding: 6 },
  own: { backgroundColor: Brand.surface, borderColor: Brand.raised, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ownName: { color: Brand.text, fontSize: 12, fontWeight: '600' },
  words: { position: 'absolute', left: 8, right: 8, top: 40, color: Brand.onPhoto, fontSize: 11, fontWeight: '700', textAlign: 'center' },
  face: { position: 'absolute', left: 6, top: 6, borderRadius: 9, overflow: 'hidden' },
  name: { color: Brand.onPhoto, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  add: { position: 'absolute', right: -5, top: -5, width: 28, height: 28, borderRadius: 10, backgroundColor: Brand.saffron, borderWidth: 2, borderColor: Brand.base, alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: 3, padding: 3 },
}));
