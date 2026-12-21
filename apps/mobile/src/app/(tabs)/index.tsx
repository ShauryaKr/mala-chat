import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Page } from '@/components/page';
import { Brand } from '@/constants/brand';
import { badgeText } from '@/lib/unread';
import { useLiveReload } from '@/lib/live';
import { supabase } from '@/lib/supabase';

// DEMO: the people, stories and posts below are made-up samples to show the layout.
// Only the bell works. Real posts and stories come later.
const STORIES = ['Priya', 'Arjun', 'Meera', 'Kabir', 'Anaya', 'Rohan', 'Sana'];
const POSTS = [
  { name: 'Priya Sharma', place: 'Patna', text: 'सुबह की चाय और बारिश ☕🌧️', likes: 1284, comments: 96, tint: '#2A1F14' },
  { name: 'Arjun Reddy', place: 'Hyderabad', text: 'Weekend trek done. Worth every step. 🏔️', likes: 842, comments: 41, tint: '#14222A' },
  { name: 'Meera Nair', place: 'Kochi', text: 'ഇന്നത്തെ സൂര്യാസ്തമയം 🌅', likes: 2310, comments: 188, tint: '#2A1417' },
];

function Story({ name, own }: { name: string; own?: boolean }) {
  return (
    <View style={styles.story} accessibilityLabel={own ? 'Your story' : `${name}'s story`}>
      <View style={[styles.ring, own && styles.ringOwn]}>
        <View style={styles.storyFace}>
          {own ? <Ionicons name="add" size={26} color={Brand.saffron} /> : <Text style={styles.storyInitial}>{name[0]}</Text>}
        </View>
      </View>
      <Text style={styles.storyName} numberOfLines={1}>{own ? 'Your story' : name}</Text>
    </View>
  );
}

function Post({ post }: { post: (typeof POSTS)[number] }) {
  return (
    <View style={styles.post}>
      <View style={styles.postHead}>
        <View style={styles.postFace}><Text style={styles.storyInitial}>{post.name[0]}</Text></View>
        <View style={styles.flex}>
          <Text style={styles.postName}>{post.name}</Text>
          <Text style={styles.postPlace}>{post.place}</Text>
        </View>
        <Ionicons name="ellipsis-horizontal" size={20} color={Brand.silver} />
      </View>
      <View style={[styles.postBody, { backgroundColor: post.tint }]}>
        <Text style={styles.postText}>{post.text}</Text>
      </View>
      <View style={styles.actions}>
        <View style={styles.actionsLeft}>
          <Ionicons name="heart-outline" size={26} color={Brand.white} />
          <Ionicons name="chatbubble-outline" size={24} color={Brand.white} />
          <Ionicons name="repeat-outline" size={26} color={Brand.white} />
          <Ionicons name="paper-plane-outline" size={24} color={Brand.white} />
        </View>
        <Ionicons name="bookmark-outline" size={24} color={Brand.white} />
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
        <Pressable accessibilityRole="button" accessibilityLabel="Create" style={styles.icon}>
          <Ionicons name="add-circle-outline" size={28} color={Brand.white} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={news > 0 ? `Notifications, ${news} new` : 'Notifications'}
          style={styles.icon}
          onPress={() => router.push('/notifications')}>
          <Ionicons name="notifications-outline" size={26} color={Brand.white} />
          {news > 0 ? (
            <View style={styles.badge}><Text style={styles.badgeText}>{badgeText(news)}</Text></View>
          ) : null}
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE }} showsVerticalScrollIndicator={false}>
        <Text style={styles.demo}>Demo layout: posts and stories are coming soon.</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stories}>
          <Story name="You" own />
          {STORIES.map((name) => <Story key={name} name={name} />)}
        </ScrollView>
        {POSTS.map((post) => <Post key={post.name} post={post} />)}
      </ScrollView>
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  brand: { flex: 1, color: Brand.saffron, fontSize: 26, fontWeight: '800' },
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: Brand.onSaffron, fontSize: 11, fontWeight: '800' },
  demo: { color: Brand.gray, fontSize: 13, marginBottom: 8 },
  stories: { gap: 14, paddingVertical: 8 },
  story: { width: 68, alignItems: 'center', gap: 6 },
  ring: { width: 66, height: 66, borderRadius: 33, borderWidth: 2.5, borderColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  ringOwn: { borderColor: Brand.raised, borderStyle: 'dashed' },
  storyFace: { width: 56, height: 56, borderRadius: 28, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  storyInitial: { color: Brand.white, fontSize: 18, fontWeight: '700' },
  storyName: { color: Brand.silver, fontSize: 12 },
  post: { marginTop: 16, gap: 10 },
  postHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  postFace: { width: 40, height: 40, borderRadius: 20, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  postName: { color: Brand.white, fontSize: 15, fontWeight: '700' },
  postPlace: { color: Brand.gray, fontSize: 12 },
  postBody: { height: 300, borderRadius: 16, alignItems: 'center', justifyContent: 'center', padding: 24 },
  postText: { color: Brand.white, fontSize: 24, fontWeight: '600', textAlign: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actionsLeft: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  counts: { color: Brand.silver, fontSize: 13 },
});
