import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Image, Keyboard, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button, ErrorText, Field, LinkButton } from '@/components/form';
import { GlassDialog } from '@/components/glass';
import { canPlayVideo } from '@/components/media-viewer';
import { Page, pageScroll } from '@/components/page';
import { Pressable } from '@/components/pressable';
import { TrimStrip } from '@/components/trim-strip';
import { useVideoPoster } from '@/components/video-poster';
import { Brand, themed } from '@/constants/brand';
import { pickForPost, takeWithCamera, type Attachment, type Picked } from '@/lib/media';
import { goBack } from '@/lib/nav';
import { addShared, frameShape, MAX_CAPTION } from '@/lib/posts';
import { useSession } from '@/lib/session';
import { pictureSize, POST_MAX, POST_VIDEO, sharePost, type Uploaded } from '@/lib/share-post';
import { clock } from '@/lib/trim-math';
import { canEditVideo, chosenRange, videoFrames, videoLength } from '@/lib/video-edit';

const PreviewVideo = canPlayVideo || Platform.OS === 'web' ? (require('@/components/preview-video') as typeof import('@/components/preview-video')).PreviewVideo : undefined;
const posterKey = (file: Attachment) => `pending-${file.uri}`;
const nameOf = (file: Attachment) => (file.kind === 'video' ? 'Video' : 'Photo');

function Thumb({ file, place, current, onPress }: { file: Attachment; place: number; current: boolean; onPress: () => void }) {
  const poster = useVideoPoster(posterKey(file), file.kind === 'video' ? file.uri : undefined);
  const picture = file.kind === 'video' ? poster : file.uri;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${nameOf(file)} ${place}`} accessibilityState={{ selected: current }} onPress={onPress} style={[styles.thumb, current && styles.thumbOn]}>
      {picture ? <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      {file.kind === 'video' ? <Ionicons name="videocam" size={14} color={Brand.onPhoto} style={styles.thumbMark} /> : null}
      <View style={styles.place}><Text style={styles.placeText}>{place}</Text></View>
    </Pressable>
  );
}

/** The chosen photo or video, large, in the frame it will have in the feed. Videos can be played, trimmed and muted. */
function Stage({ file, shape, width, onChange }: { file: Attachment; shape: number; width: number; onChange: (change: Partial<Attachment>) => void }) {
  const { height: screen } = useWindowDimensions();
  const height = Math.min(width / shape, screen * 0.52);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [seek, setSeek] = useState<{ ms: number; n: number } | null>(null);
  const [frames, setFrames] = useState<(string | undefined)[]>([]);
  const poster = useVideoPoster(posterKey(file), file.kind === 'video' ? file.uri : undefined);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  const video = file.kind === 'video';
  const known = file.durationMs;
  useEffect(() => {
    if (!video || !canEditVideo) return;
    let alive = true;
    (async () => {
      const total = known || (await videoLength(file.uri));
      if (!alive || !total) return;
      if (!known) latest.current({ durationMs: total });
      const got: (string | undefined)[] = [];
      await videoFrames(file.uri, total, 10, (i, picture) => {
        got[i] = picture;
        setFrames([...got]);
      }, () => alive);
    })();
    return () => {
      alive = false;
    };
    // The little pictures are made once for each video.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.uri]);
  const total = file.durationMs ?? (file.seconds ?? 0) * 1000;
  const range = chosenRange(file, total);
  return (
    <View style={styles.gap}>
      <View style={[styles.stage, { width: height * shape, height }]} accessibilityLabel="Preview">
        {!video ? <Image source={{ uri: file.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
        {video && poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
        {video && PreviewVideo ? (
          <PreviewVideo cover uri={file.uri} start={range.start} end={range.end} muted={!!file.muted} playing={playing} seek={seek} onTime={setPlayhead} onEnded={() => setPlaying(false)} onReady={() => undefined} />
        ) : null}
        {video ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel={playing ? 'Pause video' : 'Play video'} onPress={() => setPlaying((on) => !on)} style={styles.tap}>
              {playing ? null : <View style={styles.play}><Ionicons name="play" size={30} color={Brand.onPhoto} style={styles.playIcon} /></View>}
            </Pressable>
            {canEditVideo ? (
              <Pressable accessibilityRole="button" accessibilityLabel={file.muted ? 'Turn sound on' : 'Turn sound off'} onPress={() => onChange({ muted: !file.muted })} style={styles.sound}>
                <Ionicons name={file.muted ? 'volume-mute' : 'volume-high'} size={20} color={Brand.onPhoto} />
              </Pressable>
            ) : null}
            {total ? <View style={styles.length} pointerEvents="none"><Text style={styles.lengthText}>{clock(range.end - range.start)}</Text></View> : null}
          </>
        ) : null}
      </View>
      {video && canEditVideo && total > 0 ? (
        <View style={styles.trim}>
          <TrimStrip frames={frames} total={total} range={range} maxSpan={POST_VIDEO.seconds * 1000} width={Math.min(width, 480)} playhead={playhead}
            onDragStart={() => setPlaying(false)}
            onScrub={(ms) => setSeek((last) => ({ ms, n: (last?.n ?? 0) + 1 }))}
            onChange={(next) => onChange({ trimStart: next.start, trimEnd: next.end })} />
        </View>
      ) : null}
    </View>
  );
}

/** Choose photos and videos, put them in order, write a caption and share. */
export default function NewPost() {
  const { profile } = useSession();
  const [items, setItems] = useState<Attachment[]>([]);
  const [current, setCurrent] = useState(0);
  const [caption, setCaption] = useState('');
  const [error, setError] = useState('');
  const [step, setStep] = useState<{ words: string; share: number }>();
  const [leaving, setLeaving] = useState(false);
  const [width, setWidth] = useState(0);
  const [shape, setShape] = useState(4 / 5);
  // What is already uploaded, for when sharing has to be tried again.
  const [done] = useState(() => new Map<string, Uploaded>());
  const busy = !!step;
  const at = Math.min(current, items.length - 1);
  const file = items[at];

  async function add(pick: (room: number) => Promise<Picked>) {
    setError('');
    try {
      const { files, skipped } = await pick(POST_MAX - items.length);
      const fresh = files.filter((one) => one.kind !== 'file' && !items.some((old) => old.uri === one.uri));
      if (fresh.length) {
        setItems([...items, ...fresh].slice(0, POST_MAX));
        setCurrent(items.length);
      }
      setError(skipped.join(' '));
    } catch {
      setError('Couldn’t open that. Try again.');
    }
  }
  const gallery = () => add((room) => pickForPost(room, POST_VIDEO));
  const camera = () => add((room) => takeWithCamera(room, POST_VIDEO));

  // On a phone the photo library opens by itself, once the page has finished sliding in.
  const opened = useRef(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const timer = setTimeout(() => {
      if (opened.current) return;
      opened.current = true;
      gallery();
    }, 450);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The first photo or video sets the frame for the whole post.
  const first = items[0];
  const firstPoster = useVideoPoster(first ? posterKey(first) : 'none', first?.kind === 'video' ? first.uri : undefined);
  const firstPicture = first?.kind === 'image' ? first.uri : firstPoster;
  useEffect(() => {
    if (!firstPicture) return;
    let alive = true;
    pictureSize(firstPicture).then((size) => alive && setShape(frameShape(size.width, size.height)), () => undefined);
    return () => {
      alive = false;
    };
  }, [firstPicture]);

  const move = (by: -1 | 1) => {
    const to = at + by;
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    [next[at], next[to]] = [next[to], next[at]];
    setItems(next);
    setCurrent(to);
  };
  const remove = () => {
    setItems(items.filter((_, i) => i !== at));
    setCurrent(Math.max(0, at - 1));
  };
  const back = () => {
    if (busy) return;
    if (items.length || caption.trim()) return setLeaving(true);
    goBack();
  };
  const latestBack = useRef(back);
  useEffect(() => {
    latestBack.current = back;
  });
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      latestBack.current();
      return true;
    });
    return () => listener.remove();
  }, []);

  async function share() {
    Keyboard.dismiss();
    setError('');
    setStep({ words: 'Getting ready…', share: 0 });
    try {
      const id = await sharePost(items, caption, done, (words, part) => setStep({ words, share: part }));
      await addShared(id, profile!.id);
      router.dismissTo('/profile');
    } catch (problem) {
      setError((problem as Error).message);
      setStep(undefined);
    }
  }

  const room = POST_MAX - items.length;
  const reel = items.length === 1 && first.kind === 'video';
  return (
    <Page title="New post" back onBack={back}>
      <ScrollView style={pageScroll.list} contentContainerStyle={[styles.content, pageScroll.sheet]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
        <View style={styles.gap} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} pointerEvents={busy ? 'none' : 'auto'}>
          {file && width ? <Stage key={file.uri} file={file} shape={shape} width={width} onChange={(change) => setItems((all) => all.map((one) => (one.uri === file.uri ? { ...one, ...change } : one)))} /> : null}
          {file ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbs}>
                {items.map((one, i) => <Thumb key={one.uri} file={one} place={i + 1} current={i === at} onPress={() => setCurrent(i)} />)}
                {room > 0 ? (
                  <>
                    <Pressable accessibilityRole="button" accessibilityLabel="Add from gallery" onPress={gallery} style={[styles.thumb, styles.more]}><Ionicons name="images-outline" size={24} color={Brand.accent} /></Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel="Add with camera" onPress={camera} style={[styles.thumb, styles.more]}><Ionicons name="camera-outline" size={24} color={Brand.accent} /></Pressable>
                  </>
                ) : null}
              </ScrollView>
              <View style={styles.tools}>
                {items.length > 1 ? (
                  <>
                    <Tool icon="arrow-back" label="Move earlier" off={at === 0} onPress={() => move(-1)} />
                    <Tool icon="arrow-forward" label="Move later" off={at === items.length - 1} onPress={() => move(1)} />
                  </>
                ) : null}
                <Tool icon="trash-outline" label="Remove" onPress={remove} />
                <Text style={styles.count}>{reel ? 'Shared as a reel' : `${items.length} of ${POST_MAX}`}</Text>
              </View>
              <Field value={caption} onChangeText={setCaption} placeholder="Write a caption (optional)" accessibilityLabel="Caption" multiline maxLength={MAX_CAPTION} style={styles.caption} />
              {caption.length > MAX_CAPTION - 200 ? <Text style={styles.left}>{MAX_CAPTION - caption.length} left</Text> : null}
            </>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.title}>What do you want to share?</Text>
              <Text style={styles.hint}>Up to {POST_MAX} photos and videos in one post. Videos can be up to {POST_VIDEO.seconds} seconds. One video on its own becomes a reel.</Text>
              <View style={styles.choices}>
                <Pressable accessibilityRole="button" accessibilityLabel="Gallery" onPress={gallery} style={styles.choice}><Ionicons name="images-outline" size={34} color={Brand.accent} /><Text style={styles.choiceText}>Gallery</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Camera" onPress={camera} style={styles.choice}><Ionicons name="camera-outline" size={34} color={Brand.accent} /><Text style={styles.choiceText}>Camera</Text></Pressable>
              </View>
            </View>
          )}
        </View>
        <ErrorText message={error} />
        {file ? (
          step ? (
            <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={step.words} accessibilityValue={{ min: 0, max: 100, now: Math.round(step.share * 100) }}>
              <View style={styles.progressTop}><Text style={styles.progressText}>{step.words}</Text><Text style={styles.progressText}>{Math.round(step.share * 100)}%</Text></View>
              <View style={styles.track}><View style={[styles.done, { width: `${Math.round(step.share * 100)}%` }]} /></View>
              <Text style={styles.hint}>Keep Mala.chat open until it’s done.</Text>
            </View>
          ) : (
            <Button label="Share" onPress={share} />
          )
        ) : null}
      </ScrollView>
      <GlassDialog visible={leaving} onClose={() => setLeaving(false)}>
        <Text style={styles.title}>Discard this post?</Text>
        <Text style={styles.hint}>Your photos stay in your gallery, but this post isn’t saved.</Text>
        <Button label="Discard" onPress={() => { setLeaving(false); setTimeout(goBack, Platform.OS === 'ios' ? 350 : 0); }} />
        <LinkButton label="Keep editing" onPress={() => setLeaving(false)} />
      </GlassDialog>
    </Page>
  );
}

function Tool({ icon, label, onPress, off }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; off?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off }} disabled={off} onPress={onPress} style={[styles.tool, off && styles.off]}>
      <Ionicons name={icon} size={20} color={Brand.text} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 16, paddingTop: 12, paddingBottom: 40 },
  gap: { gap: 14 },
  stage: { alignSelf: 'center', borderRadius: 20, overflow: 'hidden', backgroundColor: '#000' },
  tap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: { width: 66, height: 66, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  playIcon: { marginLeft: 4 },
  sound: { position: 'absolute', right: 10, top: 10, width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  length: { position: 'absolute', left: 10, top: 10, borderRadius: 9, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: 'rgba(0,0,0,0.5)' },
  lengthText: { color: Brand.onPhoto, fontSize: 13, fontWeight: '700' },
  trim: { alignItems: 'center' },
  thumbs: { gap: 8, alignItems: 'center' },
  thumb: { width: 64, height: 80, borderRadius: 12, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent', backgroundColor: Brand.raised },
  thumbOn: { borderColor: Brand.saffron },
  thumbMark: { position: 'absolute', left: 6, bottom: 6 },
  place: { position: 'absolute', right: 5, top: 5, minWidth: 20, height: 20, borderRadius: 7, paddingHorizontal: 4, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  placeText: { color: Brand.onPhoto, fontSize: 12, fontWeight: '700' },
  more: { alignItems: 'center', justifyContent: 'center' },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tool: { width: 46, height: 44, borderRadius: 13, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.35 },
  count: { flex: 1, textAlign: 'right', color: Brand.gray, fontSize: 14, fontWeight: '600' },
  caption: { minHeight: 96, maxHeight: 200, textAlignVertical: 'top' },
  left: { color: Brand.gray, fontSize: 13, textAlign: 'right' },
  empty: { gap: 10, paddingVertical: 24 },
  title: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  hint: { color: Brand.gray, fontSize: 14, lineHeight: 20 },
  choices: { flexDirection: 'row', gap: 12, marginTop: 8 },
  choice: { flex: 1, minHeight: 120, borderRadius: 20, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center', gap: 8 },
  choiceText: { color: Brand.text, fontSize: 16, fontWeight: '600' },
  progress: { gap: 8 },
  progressTop: { flexDirection: 'row', justifyContent: 'space-between' },
  progressText: { color: Brand.text, fontSize: 15, fontWeight: '600' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: Brand.raised },
  done: { height: 8, borderRadius: 4, backgroundColor: Brand.saffron },
}));
