import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, Platform, Pressable as Plain, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { Button, LinkButton } from '@/components/form';
import { GlassRing } from '@/components/glass-ring';
import { canPlayVideo } from '@/components/media-viewer';
import { PageList } from '@/components/page-list';
import { PostPeople, TranslatedNote } from '@/components/post-actions';
import { usePostSheets, type PostSheet } from '@/components/post-sheets';
import { Pressable } from '@/components/pressable';
import { ReelsIcon } from '@/components/reels-icon';
import { PillButton, RoundTool } from '@/components/stage';
import { Shade, StoryBack } from '@/components/story-words';
import { Night } from '@/constants/brand';
import { tick } from '@/lib/haptics';
import { useDesktop } from '@/lib/layout';
import { goBack } from '@/lib/nav';
import { translateIfForeign } from '@/lib/post-ai';
import { noteView } from '@/lib/post-views';
import { followAuthor, likePost, loadPost, readsTranslated, REELS, savePost, useKnownPost, usePosts, type Post } from '@/lib/posts';

const PostVideo = canPlayVideo || Platform.OS === 'web' ? (require('@/components/post-video') as typeof import('@/components/post-video')).PostVideo : undefined;
const LIKED = '#FF3B4E';
const DOUBLE_MS = 260;
const HOLD_MS = 280;
/** Videos about as tall as a phone fill the screen. Wider ones are shown whole, with themselves blurred behind. */
const FILLS = 0.72;
const short = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

// Reels start with sound. Turning it off, or a browser that refuses it, counts for all of them.
let sound = true;
const listeners = new Set<() => void>();
const setSound = (on: boolean) => {
  sound = on;
  listeners.forEach((listener) => listener());
};
const useSound = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => sound,
    () => true,
  );

function Act({ label, count, onPress, children }: { label: string; count?: number; onPress: () => void; children: ReactNode }) {
  return (
    <View style={styles.act}>
      <RoundTool label={count ? `${label}, ${count}` : label} onPress={onPress}>{children}</RoundTool>
      {count ? <Text style={styles.count}>{short.format(count)}</Text> : null}
    </View>
  );
}

const Reel = memo(function Reel({ post, near, playing, width, height, foot, onSheet, onProblem }: {
  post: Post;
  /** This one, or the one before or after it: its video is loaded, so it starts at once. */
  near: boolean;
  playing: boolean;
  width: number;
  height: number;
  /** Room for what floats at the bottom of the page. */
  foot: number;
  onSheet: (id: string, sheet: PostSheet) => void;
  onProblem: (words: string) => void;
}) {
  const loud = useSound();
  const item = post.media[0];
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState('');
  const [held, setHeld] = useState(false);
  const [share, setShare] = useState(0);
  const [more, setMore] = useState(false);
  const [flash, setFlash] = useState(false);
  const [heart] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (playing) void translateIfForeign(post);
  }, [playing, post]);
  useEffect(() => {
    if (!near) return () => undefined;
    return () => {
      setReady(false);
      setShare(0);
    };
  }, [near]);
  useEffect(() => {
    if (!flash) return;
    const wait = setTimeout(() => setFlash(false), 700);
    return () => clearTimeout(wait);
  }, [flash, loud]);

  const broken = failed === item.url;
  const fills = item.width / item.height <= FILLS;
  const tell = (problem: Error) => onProblem(problem.message);
  const like = () => {
    if (!post.liked) void likePost(post.id, true).catch(tell);
    tick();
    heart.setValue(0);
    Animated.sequence([
      Animated.spring(heart, { toValue: 1, friction: 5, tension: 160, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(heart, { toValue: 0, duration: 220, delay: 260, useNativeDriver: Platform.OS !== 'web' }),
    ]).start();
  };
  /** Once: sound on or off. Twice: like. */
  const tap = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = undefined;
      return like();
    }
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setSound(!sound);
      setFlash(true);
    }, DOUBLE_MS);
  };
  const words = readsTranslated(post) ? post.translation : post.caption;
  const person = () => (post.follow === 'me' ? router.dismissTo('/profile') : router.push({ pathname: '/person/[id]', params: { id: post.author_id } }));
  const follows = post.follow === 'yes' ? 'Following' : post.follow === 'requested' ? 'Requested' : 'Follow';
  // Someone I already followed needs no button; someone I follow here keeps it, so it can be undone.
  const [asked] = useState(post.follow !== 'yes' && post.follow !== 'me');
  const poster = <Image source={{ uri: item.thumbUrl, cacheKey: item.thumbKey }} style={StyleSheet.absoluteFill} contentFit={fills ? 'cover' : 'contain'} cachePolicy="memory-disk" />;
  return (
    <View style={[styles.reel, { width, height }]} accessibilityLabel={`Reel by ${post.name}`}>
      {fills ? null : <StoryBack picture={item.thumbUrl} cacheKey={item.thumbKey} />}
      {near && PostVideo && !broken ? (
        <PostVideo cover={fills} uri={item.url} playing={playing && !held} muted={!loud} onReady={() => setReady(true)} onFail={() => setFailed(item.url)} onSilenced={() => setSound(false)} onTime={setShare} />
      ) : null}
      {ready ? null : poster}
      {playing && !ready && !broken && PostVideo ? <View style={styles.middle} pointerEvents="none"><GlassRing size={48} /></View> : null}
      {broken || !PostVideo ? <View style={styles.middle} pointerEvents="none"><Text style={styles.quiet}>{PostVideo ? 'This video can’t be played right now.' : 'Update the app to play videos.'}</Text></View> : null}
      <Plain accessibilityRole="button" accessibilityLabel={loud ? 'Turn sound off' : 'Turn sound on'} accessibilityHint="Tap twice to like, hold to pause" style={StyleSheet.absoluteFill} testID="reel-tap"
        onPress={tap} delayLongPress={HOLD_MS} onLongPress={() => setHeld(true)} onPressOut={() => setHeld(false)} />
      <View style={[StyleSheet.absoluteFill, held && styles.away]} pointerEvents="box-none">
        <Shade at="bottom" height={foot + 190} />
        <Animated.View pointerEvents="none" style={[styles.middle, { opacity: heart, transform: [{ scale: heart.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}>
          <Ionicons name="heart" size={110} color={Night.text} style={styles.shadow} />
        </Animated.View>
        {flash ? <View style={styles.middle} pointerEvents="none"><View style={styles.flash}><Ionicons name={loud ? 'volume-high' : 'volume-mute'} size={30} color={Night.text} /></View></View> : null}

        <View style={[styles.side, { bottom: foot }]} pointerEvents="box-none">
          <Act label={post.liked ? 'Unlike' : 'Like'} count={post.likes} onPress={() => void likePost(post.id, !post.liked).catch(tell)}>
            <Ionicons name={post.liked ? 'heart' : 'heart-outline'} size={26} color={post.liked ? LIKED : Night.text} />
          </Act>
          <Act label="Comments" count={post.comments} onPress={() => onSheet(post.id, 'comments')}><MaterialCommunityIcons name="message-text-outline" size={23} color={Night.text} /></Act>
          <Act label="Send to a chat" count={post.shares} onPress={() => onSheet(post.id, 'share')}><MaterialCommunityIcons name="share-outline" size={25} color={Night.text} /></Act>
          <Act label={post.saved ? 'Remove from saved' : 'Save'} onPress={() => void savePost(post.id, !post.saved).then(() => onProblem(post.saved ? 'Removed from saved.' : 'Saved. Find it on your profile.'), tell)}>
            <MaterialCommunityIcons name={post.saved ? 'bookmark' : 'bookmark-outline'} size={24} color={post.saved ? Night.saffron : Night.text} />
          </Act>
          <Act label="Ask AI" onPress={() => onSheet(post.id, 'ai')}><Ionicons name="sparkles" size={21} color={Night.saffron} /></Act>
          <Act label={`More about the reel by ${post.name}`} onPress={() => onSheet(post.id, 'menu')}><Ionicons name="ellipsis-horizontal" size={22} color={Night.text} /></Act>
        </View>

        <View style={[styles.words, { bottom: foot }]} pointerEvents="box-none">
          <View style={styles.head} pointerEvents="box-none">
            <Pressable accessibilityRole="button" accessibilityLabel={`Open the profile of ${post.name}`} style={styles.who} onPress={person}>
              <Avatar path={post.avatar_path} name={post.name} size={38} circle />
              <Text style={styles.name} numberOfLines={1}>{post.username ?? post.name}</Text>
            </Pressable>
            {asked && post.follow !== 'me' ? <PillButton label={follows} onPress={() => void followAuthor(post.author_id, post.follow === 'no').catch(tell)} style={styles.follow} /> : null}
          </View>
          {post.place ? (
            <View style={styles.place} pointerEvents="none"><Ionicons name="location-outline" size={14} color={Night.text} /><Text style={styles.small} numberOfLines={1}>{post.place}</Text></View>
          ) : null}
          {words ? (
            <Pressable accessibilityRole="button" accessibilityLabel={more ? 'Show less' : 'Show the whole caption'} onPress={() => setMore(!more)}>
              <Text style={styles.caption} numberOfLines={more ? 12 : 2}>{words}</Text>
            </Pressable>
          ) : null}
          <TranslatedNote post={post} night />
          <PostPeople post={post} night />
        </View>
      </View>
      <View style={[styles.track, { bottom: Math.max(0, foot - 14) }]} pointerEvents="none"><View style={[styles.done, { width: `${Math.min(100, share * 100)}%` }]} /></View>
    </View>
  );
});

/**
 * Reels, one over the whole screen at a time; swipe up for the next. Without `start` it is the Reels page, with the bar
 * under it. With `start` it is a page of its own that opens on that reel, for one tapped on Home or a profile.
 */
export function ReelFeed({ start, bar = 0 }: { start?: string; /** Height of the floating bar and the gap under it. */ bar?: number }) {
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const { posts, more, load, loadMore } = usePosts(REELS);
  const first = useKnownPost(start);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [index, setIndex] = useState(0);
  const [focused, setFocused] = useState(false);
  const [problem, setProblem] = useState('');
  /** Opened from a link: whether that one reel can be seen. */
  const [gone, setGone] = useState(false);
  const list = useRef<{ scrollToOffset: (to: { offset: number; animated: boolean }) => void } | null>(null);
  const sheets = usePostSheets({ bottom: bar + 20, onDeleted: start ? () => goBack() : undefined });

  const reels = useMemo(() => {
    const all = posts ?? [];
    if (!start) return all;
    return first ? [first, ...all.filter((post) => post.id !== start)] : [];
  }, [posts, first, start]);
  const ask = useCallback((work: () => Promise<unknown>) => work().then(() => setProblem(''), (caught: Error) => setProblem(caught.message)), []);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void ask(load);
      return () => setFocused(false);
    }, [ask, load]),
  );
  const missing = !!start && !first;
  useEffect(() => {
    if (missing && !gone) void ask(() => loadPost(start!).then((post) => setGone(!post)));
  }, [missing, gone, start, ask]);

  // On a computer the reel is a phone-shaped box in the middle.
  const height = Math.round(desktop ? box.height - 32 : box.height);
  const width = Math.round(desktop ? Math.min(box.width, (height * 9) / 16) : box.width);
  const at = Math.min(index, Math.max(0, reels.length - 1));
  const now = reels[at];
  const go = useCallback((to: number, animated = true) => list.current?.scrollToOffset({ offset: to * height, animated }), [height]);
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (height > 0) setIndex(Math.max(0, Math.round(event.nativeEvent.contentOffset.y / height)));
  };
  // A new list starts at its top; a window that changes size stays on the same reel.
  const head = reels[0]?.id;
  const place = useRef(0);
  useEffect(() => {
    place.current = at;
  }, [at]);
  useEffect(() => {
    if (!head) return;
    setIndex(0);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [head]);
  useEffect(() => {
    if (height > 0 && place.current) go(place.current, false);
  }, [height, go]);

  // How long each one was watched: Reels brings new ones first, and learns what you like.
  const id = focused ? now?.id : undefined;
  useEffect(() => {
    if (!id) return;
    const from = Date.now();
    return () => noteView(id, Date.now() - from);
  }, [id]);
  const left = reels.length - at;
  useEffect(() => {
    if (focused && posts?.length && more && left <= 3) void ask(loadMore);
  }, [focused, posts?.length, more, left, ask, loadMore]);

  const latest = useRef({ at, total: reels.length, go });
  useEffect(() => {
    latest.current = { at, total: reels.length, go };
  });
  const step = (by: 1 | -1) => {
    const to = latest.current.at + by;
    if (to >= 0 && to < latest.current.total) latest.current.go(to);
  };
  const { open, say, busy } = sheets;
  useEffect(() => {
    if (Platform.OS !== 'web' || !focused || busy) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as Element | null)?.matches?.('input, textarea')) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        step(event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Escape' && start) goBack();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [focused, busy, start]);

  const setList = useCallback((node: unknown) => {
    list.current = node as typeof list.current;
  }, []);
  const foot = (desktop ? 0 : bar || insets.bottom) + 22;
  const empty = start ? gone : !!posts && !posts.length;
  return (
    <View style={styles.screen}>
      {focused ? <StatusBar style="light" /> : null}
      <View style={styles.fill} onLayout={(event) => setBox({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}>
        {reels.length && height > 0 ? (
          <View style={desktop ? [styles.phone, { width, height }] : styles.fill}>
            <PageList<Post>
              flush
              topSpace={insets.top + 44}
              onList={setList}
              onRefresh={() => ask(() => load(true))}
              data={reels}
              extraData={`${at}${focused}`}
              keyExtractor={(post) => post.id}
              pagingEnabled
              decelerationRate="fast"
              showsVerticalScrollIndicator={false}
              onScroll={onScroll}
              getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
              initialNumToRender={2}
              maxToRenderPerBatch={2}
              windowSize={5}
              renderItem={({ item, index: i }) => <Reel post={item} near={Math.abs(i - at) <= 1} playing={focused && i === at} width={width} height={height} foot={foot} onSheet={open} onProblem={say} />}
            />
          </View>
        ) : empty ? (
          <View style={styles.middle}>
            <ReelsIcon size={44} color={Night.saffron} />
            <Text style={styles.title}>{start ? 'This reel isn’t available' : 'No reels yet'}</Text>
            {start ? null : <><Text style={styles.quiet}>Share the first one. A single video becomes a reel.</Text><View style={styles.make}><Button label="Make a reel" onPress={() => router.push({ pathname: '/create', params: { mode: 'reel' } })} /></View></>}
          </View>
        ) : (
          <View style={styles.middle}>
            {problem ? <><Text style={styles.quiet}>{problem}</Text><LinkButton label="Try again" onPress={() => void ask(() => (start ? loadPost(start) : load(true)))} /></> : <GlassRing size={56} />}
          </View>
        )}
      </View>
      <View style={[styles.top, { top: insets.top + 8 }, desktop && width > 0 && { left: (box.width - width) / 2 + 14, right: (box.width - width) / 2 + 14, top: 28 }]} pointerEvents="box-none">
        {start ? <RoundTool icon="chevron-back" label="Back" onPress={() => goBack()} /> : <Text style={styles.heading} accessibilityRole="header">Reels</Text>}
        <RoundTool icon="camera-outline" label="Make a reel" onPress={() => router.push({ pathname: '/create', params: { mode: 'reel' } })} />
      </View>
      {desktop && reels.length ? (
        <View style={[styles.steps, { left: (box.width + width) / 2 + 20 }]}>
          <RoundTool icon="chevron-up" label="Previous reel" disabled={at === 0} onPress={() => step(-1)} />
          <RoundTool icon="chevron-down" label="Next reel" disabled={at >= reels.length - 1} onPress={() => step(1)} />
        </View>
      ) : null}
      {sheets.node}
    </View>
  );
}

const SHADOW = { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 5, textShadowOffset: { width: 0, height: 1 } };
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  fill: { flex: 1 },
  phone: { marginTop: 16, alignSelf: 'center', borderRadius: 18, overflow: 'hidden' },
  reel: { overflow: 'hidden', backgroundColor: '#000' },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 28 },
  away: { opacity: 0 },
  title: { color: Night.text, fontSize: 19, fontWeight: '800' },
  quiet: { color: Night.text, fontSize: 15, textAlign: 'center' },
  make: { width: 220, marginTop: 6 },
  shadow: { textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 14, textShadowOffset: { width: 0, height: 2 } },
  flash: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  side: { position: 'absolute', right: 12, alignItems: 'center', gap: 12 },
  act: { alignItems: 'center', gap: 3 },
  count: { color: Night.text, fontSize: 12, fontWeight: '700', ...SHADOW },
  words: { position: 'absolute', left: 14, right: 76, gap: 7 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  who: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  name: { flexShrink: 1, color: Night.text, fontSize: 15, fontWeight: '800', ...SHADOW },
  follow: { height: 36, borderRadius: 13 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  small: { flexShrink: 1, color: Night.text, fontSize: 13, fontWeight: '600', ...SHADOW },
  caption: { color: Night.text, fontSize: 15, lineHeight: 21, ...SHADOW },
  track: { position: 'absolute', left: 14, right: 14, height: 2, borderRadius: 1, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.28)' },
  done: { height: 2, backgroundColor: Night.saffron },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { color: Night.text, fontSize: 24, fontWeight: '800', ...SHADOW },
  steps: { position: 'absolute', top: '50%', marginTop: -56, gap: 14 },
});
