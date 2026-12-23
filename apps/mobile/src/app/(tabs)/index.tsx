import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Page, pageScroll } from '@/components/page';
import { Brand, themed } from '@/constants/brand';
import { DEMO_POSTS, feedAspect, type DemoPost } from '@/lib/demo-posts';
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
        {own ? <Ionicons name="add" size={30} color={Brand.accent} /> : <Text style={styles.storyInitial}>{name[0]}</Text>}
        <Text style={[styles.storyName, !own && { color: Brand.onPhoto }]} numberOfLines={1}>{own ? 'Your story' : name}</Text>
      </View>
    </View>
  );
}

function Post({ post }: { post: DemoPost }) {
  const [translated, setTranslated] = useState(false);
  const canTranslate = post.translation !== '';
  const caption = translated ? post.translation : post.caption;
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
      {/* The frame covers the edges when the media is taller or wider than the feed allows. Tap to see all of it. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${post.kind} by ${post.name} full screen`}
        onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
        style={[styles.media, { aspectRatio: feedAspect(post), backgroundColor: post.tint }]}>
        <Text style={styles.mediaLabel}>{post.label}</Text>
        {post.kind === 'video' ? (
          <>
            <View style={styles.play}><Ionicons name="play" size={26} color={Brand.onPhoto} /></View>
            <View style={styles.duration}><Text style={styles.durationText}>0:{String(post.seconds ?? 0).padStart(2, '0')}</Text></View>
          </>
        ) : null}
      </Pressable>
      <View style={styles.bar}>
        {canTranslate ? (
          <Pressable accessibilityRole="button" accessibilityLabel={translated ? 'See original' : 'Translate'} style={styles.translate} onPress={() => setTranslated((on) => !on)}>
            <MaterialCommunityIcons name="translate" size={18} color={Brand.onSaffron} />
            <Text style={styles.translateText}>{translated ? 'See original' : 'Translate'}</Text>
          </Pressable>
        ) : null}
        <View style={styles.barIcons}>
          <Ionicons name="heart-outline" size={26} color={Brand.text} />
          <MaterialCommunityIcons name="message-text-outline" size={23} color={Brand.text} />
          <MaterialCommunityIcons name="repeat-variant" size={24} color={Brand.text} />
          <MaterialCommunityIcons name="share-outline" size={24} color={Brand.text} />
          <MaterialCommunityIcons name="bookmark-outline" size={24} color={Brand.text} />
        </View>
      </View>
      <Text style={styles.counts}>{post.likes.toLocaleString('en-IN')} likes · {post.comments} comments</Text>
      <Text style={styles.caption} numberOfLines={2}><Text style={styles.captionName}>{post.name}  </Text>{caption}</Text>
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
      <View style={[styles.top, pageScroll.strip]}>
        <Text style={styles.brand} accessibilityRole="header">Mala.chat</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Create" style={[styles.icon, styles.create]}>
          <Ionicons name="add" size={26} color={Brand.onSaffron} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={news > 0 ? `Notifications, ${news} new` : 'Notifications'}
          style={[styles.icon, styles.bell]}
          onPress={() => router.push('/notifications')}>
          <Ionicons name="notifications-outline" size={26} color={Brand.text} />
          {news > 0 ? (
            <View style={styles.badge}><Text style={styles.badgeText}>{badgeText(news)}</Text></View>
          ) : null}
        </Pressable>
      </View>
      <ScrollView style={pageScroll.list} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[{ paddingBottom: TAB_BAR_SPACE }, pageScroll.content]} showsVerticalScrollIndicator={false}>
        <View style={[styles.intro, pageScroll.strip]}>
          <Beads />
          <Text style={styles.demo}>Demo layout: posts and stories are coming soon.</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stories}>
          <Story name="You" own />
          {STORIES.map((story) => <Story key={story.name} name={story.name} tint={story.tint} />)}
        </ScrollView>
        {DEMO_POSTS.map((post) => <Post key={post.id} post={post} />)}
      </ScrollView>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 },
  brand: { flex: 1, color: Brand.accent, fontSize: 26, fontWeight: '800' },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  create: { backgroundColor: Brand.saffron },
  bell: { backgroundColor: Brand.raised },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: Brand.page },
  badgeText: { color: Brand.onSaffron, fontSize: 11, fontWeight: '800' },
  beads: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  bead: { backgroundColor: Brand.saffron },
  intro: { paddingVertical: Brand.picture ? 8 : 0, marginBottom: 8 },
  demo: { color: Brand.gray, fontSize: 13 },
  stories: { gap: 10, paddingVertical: 8 },
  story: { width: 84 },
  storyCard: { height: 120, borderRadius: 20, borderWidth: 2, alignItems: 'center', justifyContent: 'space-between', paddingTop: 30, paddingBottom: 8 },
  storyOwn: { backgroundColor: Brand.surface, borderColor: Brand.raised, borderStyle: 'dashed', justifyContent: 'center', paddingTop: 0, gap: 8 },
  storyInitial: { color: Brand.onPhoto, fontSize: 30, fontWeight: '800' },
  storyName: { color: Brand.text, fontSize: 12, fontWeight: '600' },
  post: { marginTop: 16, gap: 10, backgroundColor: Brand.surface, borderRadius: 24, padding: 12 },
  postHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  postName: { color: Brand.text, fontSize: 15, fontWeight: '700' },
  chips: { flexDirection: 'row', gap: 6, marginTop: 3 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: Brand.raised, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  chipText: { color: Brand.silver, fontSize: 11, fontWeight: '600' },
  media: { width: '100%', borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  mediaLabel: { color: '#C9C9CF', fontSize: 13, fontWeight: '600', textAlign: 'center', paddingHorizontal: 16 },
  play: { position: 'absolute', width: 58, height: 58, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  duration: { position: 'absolute', right: 10, bottom: 10, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  durationText: { color: Brand.onPhoto, fontSize: 12, fontWeight: '700' },
  caption: { color: Brand.text, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  captionName: { fontWeight: '800' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: Brand.raised, borderRadius: 18, paddingHorizontal: 10, minHeight: 48 },
  translate: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Brand.saffron, borderRadius: 12, paddingHorizontal: 12, height: 34 },
  translateText: { color: Brand.onSaffron, fontSize: 13, fontWeight: '800' },
  barIcons: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 16 },
  counts: { color: Brand.silver, fontSize: 13, paddingHorizontal: 4 },
}));
