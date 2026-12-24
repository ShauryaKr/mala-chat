import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ListViewToken as ViewToken } from 'react-native';

import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Button, LinkButton } from '@/components/form';
import { GlassRing } from '@/components/glass-ring';
import { HEADER_TALL, HomeHeader } from '@/components/home-header';
import { Page, pageScroll } from '@/components/page';
import { PageList } from '@/components/page-list';
import { PostCard } from '@/components/post-card';
import { usePostSheets } from '@/components/post-sheets';
import { Brand, themed } from '@/constants/brand';
import { useLiveReload } from '@/lib/live';
import { noteView } from '@/lib/post-views';
import { HOME, usePosts, type Post } from '@/lib/posts';
import { supabase } from '@/lib/supabase';

// DEMO: these people and stories are made up, to show the layout. Real stories come later.
const STORIES = [
  { name: 'Priya', tint: '#3A2616' },
  { name: 'Arjun', tint: '#16303A' },
  { name: 'Meera', tint: '#3A1620' },
  { name: 'Kabir', tint: '#26163A' },
  { name: 'Anaya', tint: '#163A2A' },
  { name: 'Rohan', tint: '#3A3416' },
  { name: 'Sana', tint: '#16223A' },
];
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

/** A post is the one being looked at when it covers nearly half of the screen, or is all visible. */
const LOOKING = { viewAreaCoveragePercentThreshold: 45, minimumViewTime: 200 };

const CaughtUp = () => (
  <View style={styles.caught}>
    <Ionicons name="checkmark-circle-outline" size={30} color={Brand.accent} />
    <Text style={styles.title}>You’re all caught up</Text>
    <Text style={styles.text}>Below are posts you’ve already seen.</Text>
  </View>
);

export default function Home() {
  const [news, setNews] = useState(0);
  const [small, setSmall] = useState(false);
  const { posts, more, load, loadMore } = usePosts(HOME);
  const [problem, setProblem] = useState('');
  const sheets = usePostSheets({ bottom: TAB_BAR_SPACE - 12 });
  const [focused, setFocused] = useState(true);
  const [active, setActive] = useState<string>();

  // The dot on the bell: new followers, likes, comments and requests since Notifications was last opened.
  const loadNews = useCallback(async () => {
    const { data } = await supabase.rpc('notification_count');
    setNews(typeof data === 'number' ? data : 0);
  }, []);
  const loadPosts = useCallback(
    (again?: boolean) => load(again).then(() => setProblem(''), (caught: Error) => setProblem(caught.message)),
    [load],
  );
  const next = () => {
    loadMore().then(() => setProblem(''), (caught: Error) => setProblem(caught.message));
  };

  // How long each post stays on the screen. Posts already seen come last the next time.
  const since = useRef(new Map<string, number>());
  const [onViewable] = useState(() => ({ viewableItems, changed }: { viewableItems: ViewToken[]; changed: ViewToken[] }) => {
    for (const { item, isViewable } of changed) {
      const from = since.current.get(item.id);
      if (isViewable) since.current.set(item.id, Date.now());
      else if (from) {
        since.current.delete(item.id);
        noteView(item.id, Date.now() - from);
      }
    }
    setActive((viewableItems[0]?.item as Post | undefined)?.id);
  });
  useFocusEffect(
    useCallback(() => {
      const looking = since.current;
      setFocused(true);
      loadNews();
      void loadPosts();
      for (const id of looking.keys()) looking.set(id, Date.now());
      return () => {
        setFocused(false);
        looking.forEach((from, id) => noteView(id, Date.now() - from));
      };
    }, [loadNews, loadPosts]),
  );
  useLiveReload(loadNews);

  // The header is full size only at the very top.
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    setSmall((was) => (was ? y > 6 : y > 28));
  }, []);

  const looking = focused && !sheets.busy ? active : undefined;
  return (
    <Page title="">
      <View style={styles.flex}>
        <PageList<Post>
          onRefresh={() => Promise.all([loadNews(), loadPosts(true)])}
          topSpace={HEADER_TALL}
          onScroll={onScroll}
          data={posts ?? []}
          extraData={looking}
          keyExtractor={(post) => post.id}
          // Posts are tall and full of pictures, so fewer are kept ready than in other lists.
          initialNumToRender={3}
          maxToRenderPerBatch={3}
          windowSize={7}
          viewabilityConfig={LOOKING}
          onViewableItemsChanged={onViewable}
          onEndReachedThreshold={1.2}
          onEndReached={() => (more && !problem ? next() : undefined)}
          contentContainerStyle={[{ paddingTop: HEADER_TALL + 10, paddingBottom: TAB_BAR_SPACE }, pageScroll.content]}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stories}>
              <Story name="You" own />
              {STORIES.map((story) => <Story key={story.name} name={story.name} tint={story.tint} />)}
            </ScrollView>
          }
          renderItem={({ item: post, index }) => (
            <>
              {post.seen && !posts?.[index - 1]?.seen ? <CaughtUp /> : null}
              <PostCard post={post} active={looking === post.id} onSheet={sheets.open} onProblem={sheets.say} />
            </>
          )}
          ListEmptyComponent={
            !posts ? (
              problem ? <View style={styles.middle}><Text style={styles.text}>{problem}</Text><LinkButton label="Try again" onPress={() => void loadPosts(true)} /></View> : <View style={styles.middle}><GlassRing size={56} /></View>
            ) : (
              <View style={styles.caught}>
                <Ionicons name="images-outline" size={34} color={Brand.accent} />
                <Text style={styles.title}>No posts yet</Text>
                <Text style={styles.text}>Share the first one, or find people to follow.</Text>
                <View style={styles.wide}><Button label="New post" onPress={() => router.push('/new-post')} /></View>
                <LinkButton label="Find people" onPress={() => router.navigate('/search')} />
              </View>
            )
          }
          ListFooterComponent={
            !posts?.length ? undefined : problem ? (
              <View style={styles.middle}><Text style={styles.text}>{problem}</Text><LinkButton label="Try again" onPress={next} /></View>
            ) : more ? <ActivityIndicator color={Brand.accent} style={styles.wait} /> : undefined
          }
        />
        <HomeHeader small={small} news={news} />
        {sheets.node}
      </View>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  stories: { gap: 10, paddingVertical: 8 },
  story: { width: 84 },
  storyCard: { height: 120, borderRadius: 20, borderWidth: 2, alignItems: 'center', justifyContent: 'space-between', paddingTop: 30, paddingBottom: 8 },
  storyOwn: { backgroundColor: Brand.surface, borderColor: Brand.raised, borderStyle: 'dashed', justifyContent: 'center', paddingTop: 0, gap: 8 },
  storyInitial: { color: Brand.onPhoto, fontSize: 30, fontWeight: '800' },
  storyName: { color: Brand.text, fontSize: 12, fontWeight: '600' },
  caught: { marginTop: 16, alignItems: 'center', gap: 6, backgroundColor: Brand.surface, borderRadius: 24, paddingVertical: 24, paddingHorizontal: 20 },
  middle: { alignItems: 'center', gap: 6, paddingVertical: 48 },
  title: { color: Brand.text, fontSize: 17, fontWeight: '700' },
  text: { color: Brand.silver, fontSize: 14, textAlign: 'center' },
  wide: { alignSelf: 'stretch', marginTop: 10 },
  wait: { paddingVertical: 28 },
}));
