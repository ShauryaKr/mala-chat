import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import { Animated, Platform, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { canPlayVideo } from '@/components/media-viewer';
import { PictureCount, PictureDots } from '@/components/post-pictures';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { useDesktop } from '@/lib/layout';
import { shapeOf, type Post, type PostItem } from '@/lib/posts';

const PostVideo = canPlayVideo || Platform.OS === 'web' ? (require('@/components/post-video') as typeof import('@/components/post-video')).PostVideo : undefined;

// Videos on Home start without sound. Turning it on for one turns it on for the next ones too.
let sound = false;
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
    () => false,
  );

const DOUBLE_MS = 260;
const nothing = () => undefined;

function Slide({ item, playing }: { item: PostItem; playing: boolean }) {
  const loud = useSound();
  const [ready, setReady] = useState(false);
  /** The link that didn't work. A newer link is tried again. */
  const [broken, setBroken] = useState('');
  const failed = broken === item.url;
  const video = item.kind === 'video';
  useEffect(() => {
    if (playing) return () => setReady(false);
  }, [playing]);
  const still = <Image source={{ uri: item.thumbUrl, cacheKey: item.thumbKey }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" recyclingKey={item.thumbKey} />;
  if (!video) {
    return failed ? still : (
      <Image source={{ uri: item.url, cacheKey: item.key }} placeholder={{ uri: item.thumbUrl, cacheKey: item.thumbKey }} placeholderContentFit="cover" style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" recyclingKey={item.key} transition={120} onError={() => setBroken(item.url)} />
    );
  }
  return (
    <>
      {playing && PostVideo && !failed ? <PostVideo cover uri={item.url} playing muted={!loud} onTime={nothing} onReady={() => setReady(true)} onFail={() => setBroken(item.url)} onSilenced={() => setSound(false)} /> : null}
      {ready && playing ? null : still}
      {playing && !failed ? null : <View style={styles.centre} pointerEvents="none"><View style={styles.play}><Ionicons name="play" size={26} color={Brand.onPhoto} style={styles.playIcon} /></View></View>}
    </>
  );
}

/**
 * The photos and videos of a post on Home. Swipe sideways for the next one, tap to see it full screen, tap twice to like.
 * A video plays by itself while its post is the one you are looking at (`active`).
 */
export function PostMedia({ post, active, onOpen, onLike }: { post: Post; active: boolean; onOpen: (index: number) => void; onLike: () => void }) {
  const desktop = useDesktop();
  const loud = useSound();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [heart] = useState(() => new Animated.Value(0));
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const total = post.media.length;
  const now = post.media[index] ?? post.media[0];

  const go = useCallback((to: number, animated: boolean) => list.current?.scrollTo({ x: to * width, animated }), [width]);
  // Stay on the same one when the window changes size.
  const at = useRef(0);
  useEffect(() => {
    if (width && at.current) go(at.current, false);
  }, [width, go]);
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const to = Math.min(total - 1, Math.max(0, Math.round(event.nativeEvent.contentOffset.x / width)));
    if (to === at.current) return;
    at.current = to;
    setIndex(to);
  };
  const tap = (i: number) => {
    if (!timer.current) {
      timer.current = setTimeout(() => {
        timer.current = undefined;
        onOpen(i);
      }, DOUBLE_MS);
      return;
    }
    clearTimeout(timer.current);
    timer.current = undefined;
    onLike();
    heart.setValue(0);
    Animated.sequence([
      Animated.spring(heart, { toValue: 1, friction: 5, tension: 160, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(heart, { toValue: 0, duration: 220, delay: 260, useNativeDriver: Platform.OS !== 'web' }),
    ]).start();
  };
  const slide = (item: PostItem, i: number) => (
    <Pressable
      key={item.key}
      accessibilityRole="button"
      accessibilityLabel={`Open ${item.kind === 'video' ? 'video' : 'photo'}${total > 1 ? ` ${i + 1} of ${total}` : ''} by ${post.name} full screen`}
      onPress={() => tap(i)}
      style={[styles.slide, total > 1 && { width }]}>
      {/* The ones further away wait, so a long post doesn't load everything at once. */}
      {Math.abs(i - index) <= 1 ? <Slide item={item} playing={active && i === index} /> : null}
    </Pressable>
  );
  return (
    <>
      <View style={[styles.media, { aspectRatio: shapeOf(post) }]} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {total === 1 ? slide(post.media[0], 0) : (
          <ScrollView ref={list} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16} style={styles.fill} accessibilityLabel={`${total} by ${post.name}`}>
            {width ? post.media.map(slide) : null}
          </ScrollView>
        )}
        {total > 1 ? <View style={styles.count} pointerEvents="none"><PictureCount index={index} total={total} /></View> : null}
        {desktop && index > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Previous picture" style={[styles.arrow, { left: 10 }]} onPress={() => go(index - 1, true)}><Ionicons name="chevron-back" size={20} color={Brand.onPhoto} /></Pressable>
        ) : null}
        {desktop && index < total - 1 ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Next picture" style={[styles.arrow, { right: 10 }]} onPress={() => go(index + 1, true)}><Ionicons name="chevron-forward" size={20} color={Brand.onPhoto} /></Pressable>
        ) : null}
        {now.kind === 'video' ? (
          <Pressable accessibilityRole="button" accessibilityLabel={loud ? 'Turn sound off' : 'Turn sound on'} hitSlop={8} style={styles.sound} onPress={() => setSound(!loud)}>
            <Ionicons name={loud ? 'volume-high' : 'volume-mute'} size={18} color={Brand.onPhoto} />
          </Pressable>
        ) : null}
        <Animated.View pointerEvents="none" style={[styles.centre, { opacity: heart, transform: [{ scale: heart.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}>
          <Ionicons name="heart" size={96} color={Brand.onPhoto} style={styles.heart} />
        </Animated.View>
      </View>
      {total > 1 ? <PictureDots index={index} total={total} /> : null}
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  media: { width: '100%', borderRadius: 18, overflow: 'hidden', backgroundColor: Brand.raised },
  slide: { height: '100%', width: '100%', overflow: 'hidden' },
  centre: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: { width: 58, height: 58, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  playIcon: { marginLeft: 3 },
  heart: { textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 14, textShadowOffset: { width: 0, height: 2 } },
  count: { position: 'absolute', top: 12, right: 12 },
  arrow: { position: 'absolute', top: '50%', marginTop: -18, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  sound: { position: 'absolute', right: 12, bottom: 12, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
}));
