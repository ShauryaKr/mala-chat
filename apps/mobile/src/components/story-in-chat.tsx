import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { GlassRing } from '@/components/glass-ring';
import { Pressable } from '@/components/pressable';
import { PAPERS, StoryWord } from '@/components/story-words';
import { Brand, themed } from '@/constants/brand';
import { loadStory, type Story } from '@/lib/stories';

const WIDTH = 150;
const HEIGHT = 240;
const SMALL = 66;
const SMALL_TALL = 106;
const known = new Map<string, { story: Story | null; at: number }>();
const asking = new Map<string, Promise<Story | null>>();
/** Its links work for two hours; after half an hour it is asked again, also because it may be over. */
const KEEP_MS = 30 * 60_000;
const fresh = (id: string) => {
  const had = known.get(id);
  return had && Date.now() - had.at < KEEP_MS ? had.story : undefined;
};
const ask = (id: string) => {
  const busy = asking.get(id);
  if (busy) return busy;
  const request = loadStory(id)
    .then((story) => {
      known.set(id, { story, at: Date.now() });
      return story;
    })
    .finally(() => asking.delete(id));
  asking.set(id, request);
  return request;
};

/** A story someone sent in a chat. Each person's own app asks for it, and after 24 hours it is gone. */
export function StoryInChat({ id, mine, onLongPress }: { id: string; mine: boolean; onLongPress?: () => void }) {
  const [story, setStory] = useState<Story | null | undefined>(() => fresh(id));
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (story !== undefined) return;
    let alive = true;
    ask(id).then((got) => alive && setStory(got), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [id, story, turn]);
  const color = mine ? Brand.onSaffron : Brand.text;
  if (!story) {
    return (
      <Pressable accessibilityRole="button" disabled={!failed} onLongPress={onLongPress} onPress={() => { setFailed(false); setTurn(turn + 1); }} style={styles.wait}>
        {story === null ? <Text style={[styles.text, { color }]}>This story has ended or isn’t available.</Text> : failed ? <Text style={[styles.text, { color }]}>Couldn’t load the story. Tap to try again.</Text> : <GlassRing size={32} />}
      </Pressable>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open the story by ${story.name}`} onLongPress={onLongPress} delayLongPress={350} onPress={() => router.push({ pathname: '/story/[id]', params: { id } })} style={styles.card}>
      <View style={styles.head}>
        <Avatar path={story.avatar_path} name={story.name} size={24} circle />
        <Text style={[styles.name, { color }]} numberOfLines={1}>{story.name}</Text>
      </View>
      <View style={[styles.picture, { backgroundColor: PAPERS[story.background] ?? PAPERS[0] }]}>
        {story.thumbUrl ? <Image source={{ uri: story.thumbUrl, cacheKey: story.thumbKey ?? undefined }} style={StyleSheet.absoluteFill} contentFit={story.fit} cachePolicy="memory-disk" /> : null}
        {story.texts.map((item, i) => <StoryWord key={i} item={item} width={WIDTH} height={HEIGHT} />)}
      </View>
      <Text style={[styles.text, { color }]} numberOfLines={2}>{story.caption ?? 'Story · 24 hours'}</Text>
    </Pressable>
  );
}

/** Above a reply to a story: whose it was and a small picture, for as long as the story lasts. */
export function StoryQuote({ id, mine, emoji }: { id: string; /** I wrote the reply, so the story is theirs. */ mine: boolean; emoji: boolean }) {
  const [story, setStory] = useState<Story | null | undefined>(() => fresh(id));
  useEffect(() => {
    if (story !== undefined) return;
    let alive = true;
    ask(id).then((got) => alive && setStory(got), () => undefined);
    return () => {
      alive = false;
    };
  }, [id, story]);
  const said = emoji ? (mine ? 'You reacted to their story' : 'Reacted to your story') : mine ? 'You replied to their story' : 'Replied to your story';
  return (
    <View style={[styles.quote, { alignItems: mine ? 'flex-end' : 'flex-start' }]}>
      <Text style={styles.said}>{said}</Text>
      {story ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Open the story" onPress={() => router.push({ pathname: '/story/[id]', params: { id } })} style={[styles.small, { backgroundColor: PAPERS[story.background] ?? PAPERS[0] }]}>
          {story.thumbUrl ? <Image source={{ uri: story.thumbUrl, cacheKey: story.thumbKey ?? undefined }} style={StyleSheet.absoluteFill} contentFit={story.fit} cachePolicy="memory-disk" /> : null}
          {story.texts.map((item, i) => <StoryWord key={i} item={item} width={SMALL} height={SMALL_TALL} />)}
        </Pressable>
      ) : story === null ? <Text style={styles.said}>The story has ended</Text> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { width: WIDTH, gap: 8 },
  wait: { width: WIDTH + 40, minHeight: 60, alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 14, fontWeight: '700' },
  picture: { width: WIDTH, height: HEIGHT, borderRadius: 14, overflow: 'hidden' },
  text: { fontSize: 14, lineHeight: 19 },
  quote: { gap: 4, marginBottom: 2 },
  said: { color: Brand.onPhoto, fontSize: 12, fontWeight: '600', overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 9, paddingHorizontal: 8, paddingVertical: 3 },
  small: { width: SMALL, height: SMALL_TALL, borderRadius: 12, overflow: 'hidden' },
}));
