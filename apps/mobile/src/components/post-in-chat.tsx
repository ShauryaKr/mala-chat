import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { GlassRing } from '@/components/glass-ring';
import { Pressable } from '@/components/pressable';
import { ReelsIcon } from '@/components/reels-icon';
import { Brand, themed } from '@/constants/brand';
import { frameShape, knownPost, loadPost, type Post } from '@/lib/posts';

const WIDTH = 230;
/** The same post in several bubbles is asked for once. */
const asking = new Map<string, Promise<Post | null>>();
const ask = (id: string) => {
  const busy = asking.get(id);
  if (busy) return busy;
  const request = loadPost(id).finally(() => asking.delete(id));
  asking.set(id, request);
  return request;
};

/** A post someone sent in a chat. Each person's own app asks for it, so a private post stays private. */
export function PostInChat({ id, mine, onLongPress }: { id: string; mine: boolean; onLongPress?: () => void }) {
  const [post, setPost] = useState<Post | null | undefined>(() => knownPost(id));
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (post !== undefined) return;
    let alive = true;
    ask(id).then((got) => alive && setPost(got), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [id, post, turn]);
  const color = mine ? Brand.onSaffron : Brand.text;
  if (!post) {
    return (
      <Pressable accessibilityRole="button" disabled={!failed} onLongPress={onLongPress} onPress={() => { setFailed(false); setTurn(turn + 1); }} style={[styles.card, styles.wait]}>
        {post === null ? <Text style={[styles.words, { color }]}>This post isn’t available.</Text> : failed ? <Text style={[styles.words, { color }]}>Couldn’t load the post. Tap to try again.</Text> : <GlassRing size={32} />}
      </Pressable>
    );
  }
  const first = post.media[0];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open the ${post.kind} by ${post.name}`} onLongPress={onLongPress} delayLongPress={350} onPress={() => router.push({ pathname: '/post/[id]', params: { id } })} style={styles.card}>
      <View style={styles.head}>
        <Avatar path={post.avatar_path} name={post.name} size={26} />
        <Text style={[styles.name, { color }]} numberOfLines={1}>{post.name}</Text>
      </View>
      <View style={[styles.picture, { height: WIDTH / Math.max(0.8, frameShape(first.width, first.height)) }]}>
        <Image source={{ uri: first.thumbUrl, cacheKey: first.thumbKey }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
        {post.kind === 'reel' ? <View style={styles.mark}><ReelsIcon size={18} color={Brand.onPhoto} /></View> : null}
      </View>
      {post.caption ? <Text style={[styles.words, { color }]} numberOfLines={2}>{post.caption}</Text> : null}
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { width: WIDTH, maxWidth: '100%', gap: 8 },
  wait: { minHeight: 72, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 14, fontWeight: '700' },
  picture: { width: '100%', borderRadius: 12, overflow: 'hidden', backgroundColor: Brand.raised },
  mark: { position: 'absolute', top: 8, right: 8, width: 28, height: 28, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  words: { fontSize: 14, lineHeight: 19 },
}));
