import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Page } from '@/components/page';
import { Brand } from '@/constants/brand';
import { badgeText } from '@/lib/unread';
import { useLiveReload } from '@/lib/live';
import { supabase } from '@/lib/supabase';

// DEMO: the people, stories and posts below are made-up samples to show the layout.
// Only the bell works. Real posts and stories come later.
const STORIES = [
  { name: 'Priya', tint: '#3A2616' },
  { name: 'Arjun', tint: '#16303A' },
  { name: 'Meera', tint: '#3A1620' },
  { name: 'Kabir', tint: '#26163A' },
  { name: 'Anaya', tint: '#163A2A' },
  { name: 'Rohan', tint: '#3A3416' },
  { name: 'Sana', tint: '#16223A' },
];
const POSTS = [
  { name: 'Priya Sharma', place: 'Patna', lang: 'हिन्दी', text: 'सुबह की चाय और बारिश ☕🌧️', translation: 'Morning tea and the rain ☕🌧️', likes: 1284, comments: 96, tint: '#2A1F14' },
  { name: 'Arjun Reddy', place: 'Hyderabad', lang: 'English', text: 'Weekend trek done. Worth every step. 🏔️', translation: '', likes: 842, comments: 41, tint: '#14222A' },
  { name: 'Meera Nair', place: 'Kochi', lang: 'മലയാളം', text: 'ഇന്നത്തെ സൂര്യാസ്തമയം 🌅', translation: 'Today’s sunset 🌅', likes: 2310, comments: 188, tint: '#2A1417' },
];

/** A little string of beads: the Mala.chat mark. */
function Beads() {
  return (
    <View style={styles.beads} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[5, 7, 9, 7, 5].map((size, index) => (
        <View key={index} style={[styles.bead, { width: size, height: size, borderRadius: size / 2, opacity: 0.45 + index * 0.1 }]} />
      ))}
    </View>
  );
}

/** Tall card, not a circle. A saffron edge means there is something new. */
function Story({ name, tint, own }: { name: string; tint?: string; own?: boolean }) {
  return (
    <View style={styles.story} accessibilityLabel={own ? 'Your story' : `${name}'s story`}>
      <View style={[styles.storyCard, own ? styles.storyOwn : { backgroundColor: tint, borderColor: Brand.saffron }]}>
        {own ? <Ionicons name="add" size={30} color={Brand.saffron} /> : <Text style={styles.storyInitial}>{name[0]}</Text>}
        <Text style={styles.storyName} numberOfLines={1}>{own ? 'Your story' : name}</Text>
      </View>
    </View>
  );
}

function Post({ post }: { post: (typeof POSTS)[number] }) {
  const [translated, setTranslated] = useState(false);
  const canTranslate = post.translation !== '';
  return (
    <View style={styles.post}>
      <View style={styles.postHead}>
        <Avatar name={post.name} size={42} />
        <View style={styles.flex}>
          <Text style={styles.postName}>{post.name}</Text>
          <View style={styles.chips}>
            <View style={styles.chip}><Text style={styles.chipText}>{post.lang}</Text></View>
            <View style={styles.chip}><Ionicons name="location-outline" size={11} color={Brand.silver} /><Text style={styles.chipText}>{post.place}</Text></View>
          </View>
        </View>
        <Ionicons name="ellipsis-horizontal" size={20} color={Brand.silver} />
      </View>
      <View style={[styles.postBody, { backgroundColor: post.tint }]}>
        <Text style={styles.postText}>{translated ? post.translation : post.text}</Text>
        {translated ? <Text style={styles.postNote}>Translated from {post.lang}</Text> : null}
      </View>
      <View style={styles.bar}>
        {canTranslate ? (
          <Pressable accessibilityRole="button" accessibilityLabel={translated ? 'See original' : 'Translate'} style={styles.translate} onPress={() => setTranslated((on) => !on)}>
            <MaterialCommunityIcons name="translate" size={18} color={Brand.onSaffron} />
            <Text style={styles.translateText}>{translated ? 'See original' : 'Translate'}</Text>
          </Pressable>
        ) : null}
        <View style={styles.barIcons}>
          <MaterialCommunityIcons name="hand-heart-outline" size={24} color={Brand.white} />
          <MaterialCommunityIcons name="message-text-outline" size={23} color={Brand.white} />
          <MaterialCommunityIcons name="repeat-variant" size={24} color={Brand.white} />
          <MaterialCommunityIcons name="share-outline" size={24} color={Brand.white} />
          <MaterialCommunityIcons name="bookmark-outline" size={24} color={Brand.white} />
        </View>
      </View>
      <Text style={styles.counts}>{post.likes.toLocaleString('en-IN')} likes · {post.comments} comments</Text>
    </View>
  );
}

export default function Home() {
  const [news, setNews] = useState(0);

  // The dot on the bell: new followers and follow requests since Notifications was last opened.
  const loadNews = useCallback(() => {
    supabase.rpc('notification_count').then(({ data }) => setNews(typeof data === 'number' ? data : 0));
  }, []);
  useFocusEffect(loadNews);
  useLiveReload(loadNews);

  return (
    <Page title="">
      <View style={styles.top}>
        <Text style={styles.brand} accessibilityRole="header">Mala.chat</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Create" style={[styles.icon, styles.create]}>
          <Ionicons name="add" size={26} color={Brand.onSaffron} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={news > 0 ? `Notifications, ${news} new` : 'Notifications'}
          style={[styles.icon, styles.bell]}
          onPress={() => router.push('/notifications')}>
          <Ionicons name="notifications-outline" size={26} color={Brand.white} />
          {news > 0 ? (
            <View style={styles.badge}><Text style={styles.badgeText}>{badgeText(news)}</Text></View>
          ) : null}
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE }} showsVerticalScrollIndicator={false}>
        <Beads />
        <Text style={styles.demo}>Demo layout: posts and stories are coming soon.</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stories}>
          <Story name="You" own />
          {STORIES.map((story) => <Story key={story.name} name={story.name} tint={story.tint} />)}
        </ScrollView>
        {POSTS.map((post) => <Post key={post.name} post={post} />)}
      </ScrollView>
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 },
  brand: { flex: 1, color: Brand.saffron, fontSize: 26, fontWeight: '800' },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  create: { backgroundColor: Brand.saffron },
  bell: { backgroundColor: Brand.raised },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: Brand.black },
  badgeText: { color: Brand.onSaffron, fontSize: 11, fontWeight: '800' },
  beads: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  bead: { backgroundColor: Brand.saffron },
  demo: { color: Brand.gray, fontSize: 13, marginBottom: 8 },
  stories: { gap: 10, paddingVertical: 8 },
  story: { width: 84 },
  storyCard: { height: 120, borderRadius: 20, borderWidth: 2, alignItems: 'center', justifyContent: 'space-between', paddingTop: 30, paddingBottom: 8 },
  storyOwn: { backgroundColor: Brand.surface, borderColor: Brand.raised, borderStyle: 'dashed', justifyContent: 'center', paddingTop: 0, gap: 8 },
  storyInitial: { color: Brand.white, fontSize: 30, fontWeight: '800' },
  storyName: { color: Brand.white, fontSize: 12, fontWeight: '600' },
  post: { marginTop: 16, gap: 10, backgroundColor: Brand.surface, borderRadius: 24, padding: 12 },
  postHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  postName: { color: Brand.white, fontSize: 15, fontWeight: '700' },
  chips: { flexDirection: 'row', gap: 6, marginTop: 3 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: Brand.raised, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  chipText: { color: Brand.silver, fontSize: 11, fontWeight: '600' },
  postBody: { height: 280, borderRadius: 18, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  postText: { color: Brand.white, fontSize: 24, fontWeight: '600', textAlign: 'center' },
  postNote: { color: Brand.silver, fontSize: 12 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Brand.raised, borderRadius: 18, paddingHorizontal: 10, minHeight: 48 },
  translate: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Brand.saffron, borderRadius: 12, paddingHorizontal: 12, height: 34 },
  translateText: { color: Brand.onSaffron, fontSize: 13, fontWeight: '800' },
  barIcons: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 16 },
  counts: { color: Brand.silver, fontSize: 13, paddingHorizontal: 4 },
});
