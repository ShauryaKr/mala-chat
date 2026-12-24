import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import type { PostSheet } from '@/components/post-sheets';
import { Pressable } from '@/components/pressable';
import { Brand, ink, Night, themed } from '@/constants/brand';
import { likePost, readsTranslated, savePost, showWords, type Post } from '@/lib/posts';

const LIKED = '#FF3B4E';
const short = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

function Act({ label, count, color, onPress, children, on }: { label: string; count?: number; color: string; onPress: () => void; children: ReactNode; on?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={count ? `${label}, ${count}` : label} accessibilityState={on === undefined ? undefined : { selected: on }} onPress={onPress} hitSlop={{ top: 6, bottom: 6 }} style={styles.act}>
      {children}
      {count ? <Text style={[styles.count, { color }]}>{short.format(count)}</Text> : null}
    </Pressable>
  );
}

/** Ask AI, like, comment, repost, send and save. `night` is for on top of a photo, where it is always dark. */
export function PostActions({ post, night, onSheet, onProblem }: { post: Post; night?: boolean; onSheet: (sheet: PostSheet) => void; onProblem: (words: string) => void }) {
  const { width } = useWindowDimensions();
  // On a small phone with big numbers the button says only "AI", so everything keeps fitting.
  const letters = [post.likes, post.comments, post.shares].reduce((sum, count) => sum + (count ? short.format(count).length : 0), 0);
  const tight = width < 720 && width - 56 - 16 - 92 < 5 * 36 + letters * 9;
  const color = night ? Night.text : Brand.text;
  const tell = (problem: Error) => onProblem(problem.message);
  return (
    <View style={[styles.bar, night && styles.barNight]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Ask AI" style={styles.ai} onPress={() => onSheet('ai')}>
        <Ionicons name="sparkles" size={16} color={Brand.onSaffron} />
        <Text style={styles.aiText}>{tight ? 'AI' : 'Ask AI'}</Text>
      </Pressable>
      <View style={styles.icons}>
        <Act label={post.liked ? 'Unlike' : 'Like'} on={!!post.liked} count={post.likes} color={color} onPress={() => void likePost(post.id, !post.liked).catch(tell)}>
          <Ionicons name={post.liked ? 'heart' : 'heart-outline'} size={26} color={post.liked ? LIKED : color} />
        </Act>
        <Act label="Comments" count={post.comments} color={color} onPress={() => onSheet('comments')}>
          <MaterialCommunityIcons name="message-text-outline" size={23} color={color} />
        </Act>
        <Act label="Repost" color={color} onPress={() => onProblem('Repost is coming later.')}>
          <MaterialCommunityIcons name="repeat-variant" size={24} color={color} />
        </Act>
        <Act label="Send to a chat" count={post.shares} color={color} onPress={() => onSheet('share')}>
          <MaterialCommunityIcons name="share-outline" size={24} color={color} />
        </Act>
        <Act label={post.saved ? 'Remove from saved' : 'Save'} on={!!post.saved} color={color} onPress={() => void savePost(post.id, !post.saved).then(() => onProblem(post.saved ? 'Removed from saved.' : 'Saved. Find it on your profile.'), tell)}>
          <MaterialCommunityIcons name={post.saved ? 'bookmark' : 'bookmark-outline'} size={24} color={post.saved ? Brand.saffron : color} />
        </Act>
      </View>
    </View>
  );
}

/** "Translated · See original", when the caption was translated (or could be shown translated again). */
export function TranslatedNote({ post, night }: { post: Post; night?: boolean }) {
  const reading = readsTranslated(post);
  if (!reading && post.show !== 'original') return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={reading ? 'See original' : 'See translation'} onPress={() => showWords(post.id, reading ? 'original' : 'translation')} hitSlop={8} style={styles.note}>
      <Text style={[styles.noteText, night && { color: Night.accent }]}>{reading ? 'Translated by AI · See original' : 'See translation'}</Text>
    </Pressable>
  );
}

/** "With Asha and Ravi": the people tagged in a post. */
export function PostPeople({ post, night }: { post: Post; night?: boolean }) {
  const [all, setAll] = useState(false);
  const people = post.tags ?? [];
  if (!people.length) return null;
  const shown = all ? people : people.slice(0, 2);
  const look = [styles.noteText, night && { color: Night.accent }];
  const quiet = [styles.with, night && { color: Night.silver }];
  return (
    <View style={styles.people} accessibilityLabel={`With ${people.map((one) => one.name).join(', ')}`}>
      <Text style={quiet}>With</Text>
      {shown.map((one, i) => (
        <Pressable key={one.id} accessibilityRole="button" accessibilityLabel={`Open the profile of ${one.name}`} hitSlop={6} onPress={() => router.push({ pathname: '/person/[id]', params: { id: one.id } })}>
          <Text style={look}>{one.name}{i < shown.length - 1 ? ',' : ''}</Text>
        </Pressable>
      ))}
      {people.length > shown.length ? <Pressable accessibilityRole="button" accessibilityLabel="Show everyone" hitSlop={6} onPress={() => setAll(true)}><Text style={look}>and {people.length - shown.length} more</Text></Pressable> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', backgroundColor: Brand.raised, borderRadius: 18, paddingHorizontal: 8, minHeight: 50, borderWidth: StyleSheet.hairlineWidth, borderColor: ink(0.1) },
  barNight: { backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.16)' },
  ai: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Brand.saffron, borderRadius: 12, paddingHorizontal: 11, height: 36 },
  aiText: { color: Brand.onSaffron, fontSize: 13, fontWeight: '800' },
  icons: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  act: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, minWidth: 34, minHeight: 44, paddingHorizontal: 4 },
  count: { fontSize: 13, fontWeight: '700' },
  note: { alignSelf: 'flex-start' },
  people: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  with: { color: Brand.silver, fontSize: 13 },
  noteText: { color: Brand.accent, fontSize: 13, fontWeight: '600' },
}));
