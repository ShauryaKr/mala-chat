import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, LinkButton } from '@/components/form';
import { GlassRing } from '@/components/glass-ring';
import { Pressable } from '@/components/pressable';
import { ReelsIcon } from '@/components/reels-icon';
import { Brand, themed } from '@/constants/brand';
import { usePosts, type Post } from '@/lib/posts';

const GAP = 4;

function Tile({ post, side }: { post: Post; side: number }) {
  const first = post.media[0];
  const many = post.media.length > 1;
  const what = post.kind === 'reel' ? 'Reel' : many ? `Post with ${post.media.length} photos and videos` : 'Photo';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${what}${post.caption ? `: ${post.caption.slice(0, 80)}` : ''}`}
      onPress={() => router.push(post.kind === 'reel' ? { pathname: '/reel/[id]', params: { id: post.id } } : { pathname: '/post/[id]', params: { id: post.id } })}
      style={({ pressed }) => [styles.tile, { width: side, height: Math.round(side * 1.25) }, pressed && styles.pressed]}>
      <Image source={{ uri: first.thumbUrl, cacheKey: first.thumbKey }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" recyclingKey={first.thumbKey} transition={120} />
      {post.kind === 'reel' || many ? (
        <View style={styles.mark} pointerEvents="none">
          {post.kind === 'reel' ? <ReelsIcon size={17} color={Brand.onPhoto} /> : <MaterialCommunityIcons name="checkbox-multiple-blank-outline" size={15} color={Brand.onPhoto} />}
        </View>
      ) : null}
    </Pressable>
  );
}

/** A person's posts (or your saved ones, with `user` SAVED), three across. `empty` is what shows when there are none. */
export function PostGrid({ user, empty }: { user: string; empty: ReactNode }) {
  const { posts, more, load, loadMore } = usePosts(user);
  const [width, setWidth] = useState(0);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const ask = (work: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    work().catch((caught: Error) => setProblem(caught.message)).finally(() => setBusy(false));
  };
  useEffect(() => {
    let alive = true;
    load().then(() => alive && setProblem(''), (caught: Error) => alive && setProblem(caught.message));
    return () => {
      alive = false;
    };
  }, [load]);
  const side = Math.floor((width - GAP * 2) / 3);
  // Always the same outer box, so its width is known before the posts arrive.
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {!posts ? (
        problem ? (
          <View style={styles.middle}>
            <Text style={styles.words}>{problem}</Text>
            <LinkButton label="Try again" onPress={() => ask(() => load(true))} disabled={busy} />
          </View>
        ) : (
          <View style={styles.middle}><GlassRing size={40} /></View>
        )
      ) : !posts.length ? empty : (
        <>
          <View style={styles.grid} accessibilityLabel="Posts">{side > 0 ? posts.map((post) => <Tile key={post.id} post={post} side={side} />) : null}</View>
          {problem ? <Text style={[styles.words, styles.under]}>{problem}</Text> : null}
          {more ? <View style={styles.under}><Button label="Show more" busy={busy} onPress={() => ask(loadMore)} /></View> : null}
        </>
      )}
    </View>
  );
}

/** Your own profile before the first post. */
export function NoPostsYet() {
  return (
    <View style={styles.none}>
      <Ionicons name="images-outline" size={34} color={Brand.accent} />
      <Text style={styles.title}>Share your first post</Text>
      <Text style={styles.words}>Photos, videos or both, up to 10 in one post.</Text>
      <View style={styles.wide}><Button label="New post" onPress={() => router.push({ pathname: '/create', params: { mode: 'post' } })} /></View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: 12, overflow: 'hidden', backgroundColor: Brand.raised },
  pressed: { opacity: 0.8 },
  mark: { position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  middle: { alignItems: 'center', gap: 4, paddingVertical: 32 },
  words: { color: Brand.gray, fontSize: 14, textAlign: 'center' },
  under: { marginTop: 14 },
  none: { backgroundColor: Brand.surface, borderRadius: 16, padding: 24, alignItems: 'center', gap: 8 },
  title: { color: Brand.text, fontSize: 17, fontWeight: '700' },
  wide: { alignSelf: 'stretch', marginTop: 8 },
}));
