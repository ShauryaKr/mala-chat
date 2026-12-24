import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Image, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CropPhoto, FramedPhoto } from '@/components/crop-photo';
import { LoopVideo, posterKey, useTrim, type Seek } from '@/components/loop-video';
import { PictureCount } from '@/components/post-pictures';
import { Pressable } from '@/components/pressable';
import { PillButton, RoundTool } from '@/components/stage';
import { TrimStrip } from '@/components/trim-strip';
import { useVideoPoster } from '@/components/video-poster';
import { Night } from '@/constants/brand';
import { MAX_ZOOM, settle, WHOLE } from '@/lib/crop-math';
import { DESKTOP_MIN_WIDTH } from '@/lib/layout';
import type { Attachment } from '@/lib/media';
import { frameShape } from '@/lib/posts';
import { pictureSize, POST_MAX, POST_VIDEO } from '@/lib/share-post';

/** The shapes a post can have. "Original" is the shape of its first photo or video. */
const SHAPES: [string, number | undefined][] = [['Original', undefined], ['1:1', 1], ['4:5', 0.8], ['3:4', 0.75], ['16:9', 16 / 9]];
const kindOf = (file: Attachment) => (file.kind === 'video' ? 'Video' : 'Photo');

/** The shape of each photo (from the picture itself) and the shape the whole post gets. */
export function useShapes(items: Attachment[], frame: number | undefined) {
  const [known, setKnown] = useState<Record<string, number>>({});
  const first = items[0];
  const firstPoster = useVideoPoster(first ? posterKey(first) : 'none', first?.kind === 'video' ? first.uri : undefined);
  const wanted = items.map((item) => (item.kind === 'image' ? item.uri : item === first ? firstPoster : undefined)).filter((uri): uri is string => !!uri && !known[uri]).join('\n');
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    for (const uri of wanted.split('\n')) {
      pictureSize(uri).then(({ width, height }) => alive && setKnown((old) => ({ ...old, [uri]: width / height || 1 })), () => undefined);
    }
    return () => {
      alive = false;
    };
  }, [wanted]);
  const own = first && known[first.kind === 'image' ? first.uri : (firstPoster ?? '')];
  return { shape: frame ?? (own ? frameShape(own, 1) : 0.8), photoShape: (item: Attachment) => (item.kind === 'image' ? known[item.uri] : undefined) };
}

function Thumb({ file, place, current, onPress }: { file: Attachment; place: number; current: boolean; onPress: () => void }) {
  const poster = useVideoPoster(posterKey(file), file.kind === 'video' ? file.uri : undefined);
  const picture = file.kind === 'video' ? poster : file.uri;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${kindOf(file)} ${place}`} accessibilityState={{ selected: current }} onPress={onPress} style={[styles.thumb, current && styles.thumbOn]}>
      {picture ? <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      {file.kind === 'video' ? <Ionicons name="videocam" size={14} color={Night.onPhoto} style={styles.thumbMark} /> : null}
    </Pressable>
  );
}

/** The chosen photos and videos, large. Swipe through them, crop, cut, put them in order, add more. */
export function CreatePost({ items, start, frame, note, onItems, onFrame, onAdd, onCamera, onBack, onNext }: {
  items: Attachment[];
  start: number;
  frame: number | undefined;
  note: string;
  onItems: (change: (items: Attachment[]) => Attachment[]) => void;
  onFrame: (frame: number | undefined) => void;
  onAdd: () => void;
  onCamera: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const screen = useWindowDimensions();
  const [current, setCurrent] = useState(start);
  const [doing, setDoing] = useState<'crop' | 'trim' | null>(null);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const [playing, setPlaying] = useState(true);
  const [seek, setSeek] = useState<Seek>(null);
  const [playhead, setPlayhead] = useState(0);
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const at = Math.min(current, items.length - 1);
  const file = items[at];
  const { shape, photoShape } = useShapes(items, frame);
  const change = (part: Partial<Attachment>) => onItems((all) => all.map((one) => (one.uri === file.uri ? { ...one, ...part } : one)));
  const trim = useTrim(file, (ms) => change({ durationMs: ms }));

  // As big as the space allows, in the shape it will have on Home.
  const width = Math.floor(Math.min(space.width, space.height * shape));
  const size = { width, height: Math.floor(width / shape) };
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const page = space.width;
  const seen = useRef(start);
  const go = (to: number, animated = true) => {
    setCurrent(to);
    setDoing(null);
    setPlaying(true);
    seen.current = to;
    pager.current?.scrollTo({ x: to * page, animated });
  };
  useEffect(() => {
    if (page) pager.current?.scrollTo({ x: seen.current * page, animated: false });
  }, [page, doing]);
  // Put in another order: stay on the one that was moved, not on what is now in its old place.
  const order = items.map((item) => item.uri).join('\n');
  const wanted = useRef<number>(undefined);
  useEffect(() => {
    if (wanted.current === undefined) return;
    pager.current?.scrollTo({ x: wanted.current * page, animated: false });
    wanted.current = undefined;
  }, [order, page]);
  // New ones: show the first of them.
  const count = useRef(items.length);
  useEffect(() => {
    if (items.length > count.current) go(count.current, false);
    count.current = items.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length]);
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!page) return;
    const to = Math.min(items.length - 1, Math.max(0, Math.round(event.nativeEvent.contentOffset.x / page)));
    if (to === seen.current) return;
    seen.current = to;
    setCurrent(to);
    setPlaying(true);
  };
  const move = (by: -1 | 1) => {
    const to = at + by;
    onItems((all) => {
      const next = [...all];
      [next[at], next[to]] = [next[to], next[at]];
      return next;
    });
    wanted.current = to;
    seen.current = to;
    setCurrent(to);
    setPlaying(true);
  };
  const remove = () => {
    if (items.length === 1) return onBack();
    onItems((all) => all.filter((_, i) => i !== at));
    go(Math.max(0, at - 1), false);
  };
  const photo = file.kind === 'image';
  const zoom = (by: number) => {
    const own = photoShape(file);
    if (own) change({ crop: settle({ ...(file.crop ?? WHOLE), zoom: Math.min(MAX_ZOOM, (file.crop?.zoom ?? 1) * by) }, own, shape) });
  };
  const view = (item: Attachment, i: number) => {
    const active = i === at;
    if (item.kind === 'image') return <FramedPhoto uri={item.uri} crop={item.crop} photo={photoShape(item)} size={size} />;
    if (!active) return <StillOf file={item} />;
    return (
      <>
        <LoopVideo file={item} range={trim.range} cover playing={playing && focused} seek={seek} onTime={doing === 'trim' ? setPlayhead : undefined} />
        <Pressable accessibilityRole="button" accessibilityLabel={playing ? 'Pause video' : 'Play video'} onPress={() => setPlaying(!playing)} style={styles.tap}>
          {playing ? null : <View style={styles.play}><Ionicons name="play" size={30} color={Night.onPhoto} style={styles.playIcon} /></View>}
        </Pressable>
      </>
    );
  };
  return (
    <SafeAreaView style={styles.screen}>
      <View style={[styles.column, screen.width >= DESKTOP_MIN_WIDTH && Platform.OS === 'web' && styles.wide]}>
        <View style={styles.head}>
          <RoundTool icon="chevron-back" label="Back" onPress={() => (doing ? setDoing(null) : onBack())} />
          <Text style={styles.title} accessibilityRole="header">{doing === 'crop' ? 'Crop' : doing === 'trim' ? 'Trim' : items.length > 1 ? `${at + 1} of ${items.length}` : items[0].kind === 'video' ? 'New reel' : 'New post'}</Text>
          <PillButton label={doing ? 'Done' : 'Next'} strong onPress={() => (doing ? setDoing(null) : onNext())} />
        </View>
        <View style={styles.space} onLayout={({ nativeEvent: { layout } }) => setSpace({ width: layout.width, height: layout.height })}>
          {!width ? null : doing === 'crop' && photo ? (
            <View style={styles.page}><View style={[styles.frame, size]} accessibilityLabel="Preview"><CropPhoto uri={file.uri} crop={file.crop} photo={photoShape(file)} size={size} onChange={(crop) => change({ crop })} /></View></View>
          ) : (
            <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16} scrollEnabled={items.length > 1 && !doing} style={styles.fill}>
              {items.map((item, i) => (
                <View key={item.uri} style={[styles.page, { width: page }]}>
                  <View style={[styles.frame, size]} accessibilityLabel={i === at ? 'Preview' : undefined}>
                    {view(item, i)}
                    {items.length > 1 ? <View style={styles.count} pointerEvents="none"><PictureCount index={i} total={items.length} /></View> : null}
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
        {note ? <Text style={styles.note} accessibilityRole="alert">{note}</Text> : null}
        {doing === 'crop' ? (
          <View style={styles.panel}>
            <Text style={styles.hint}>{photo ? 'Drag to move, pinch to make it bigger.' : 'The middle of the video is shown in this shape.'} The shape is for the whole post.</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.tools}>
              {photo ? <RoundTool icon="remove" label="Smaller" onPress={() => zoom(1 / 1.25)} disabled={(file.crop?.zoom ?? 1) <= 1} /> : null}
              {photo ? <RoundTool icon="add" label="Bigger" onPress={() => zoom(1.25)} disabled={(file.crop?.zoom ?? 1) >= MAX_ZOOM} /> : null}
              {SHAPES.map(([label, value]) => (
                <Pressable key={label} accessibilityRole="radio" accessibilityLabel={`Shape ${label}`} accessibilityState={{ checked: frame === value }} aria-checked={frame === value} onPress={() => onFrame(value)} style={[styles.shape, frame === value && styles.shapeOn]}>
                  <View style={[styles.shapeMark, { aspectRatio: value ?? 0.9 }, frame === value && { borderColor: Night.onSaffron }, !value && styles.dashed]} />
                  <Text style={[styles.shapeText, frame === value && { color: Night.onSaffron }]}>{label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : doing === 'trim' && trim.canCut ? (
          <View style={styles.panel}>
            <TrimStrip frames={trim.frames} total={trim.total} range={trim.range} maxSpan={POST_VIDEO.seconds * 1000} width={Math.min(space.width || screen.width, 560) - 32} playhead={playhead}
              onDragStart={() => setPlaying(false)}
              onScrub={(ms) => setSeek((last) => ({ ms, n: (last?.n ?? 0) + 1 }))}
              onChange={(next) => change({ trimStart: next.start, trimEnd: next.end })} />
          </View>
        ) : (
          <View style={styles.panel}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.tools}>
              <Tool icon="crop-outline" label="Crop" onPress={() => setDoing('crop')} />
              {trim.canCut ? <Tool icon="cut-outline" label="Trim" onPress={() => setDoing('trim')} /> : null}
              {trim.canCut ? <Tool icon={file.muted ? 'volume-mute' : 'volume-high'} label={file.muted ? 'Sound off' : 'Sound on'} onPress={() => change({ muted: !file.muted })} /> : null}
              {items.length > 1 ? <Tool icon="arrow-back" label="Earlier" off={at === 0} onPress={() => move(-1)} /> : null}
              {items.length > 1 ? <Tool icon="arrow-forward" label="Later" off={at === items.length - 1} onPress={() => move(1)} /> : null}
              <Tool icon="trash-outline" label="Remove" onPress={remove} />
            </ScrollView>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.thumbs}>
              {items.map((item, i) => <Thumb key={item.uri} file={item} place={i + 1} current={i === at} onPress={() => go(i)} />)}
              {items.length < POST_MAX ? (
                <>
                  <Pressable accessibilityRole="button" accessibilityLabel="Add from gallery" onPress={onAdd} style={[styles.thumb, styles.more]}><Ionicons name="images-outline" size={22} color={Night.text} /></Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel="Add with camera" onPress={onCamera} style={[styles.thumb, styles.more]}><Ionicons name="camera-outline" size={22} color={Night.text} /></Pressable>
                </>
              ) : null}
            </ScrollView>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

export function StillOf({ file }: { file: Attachment }) {
  const poster = useVideoPoster(posterKey(file), file.uri);
  return poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null;
}

function Tool({ icon, label, onPress, off }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; off?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off }} disabled={off} onPress={onPress} style={[styles.tool, off && styles.off]}>
      <Ionicons name={icon} size={22} color={Night.text} />
      <Text style={styles.toolText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  column: { flex: 1, width: '100%', alignSelf: 'center' },
  wide: { maxWidth: 720, paddingVertical: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 8 },
  title: { color: Night.text, fontSize: 17, fontWeight: '700' },
  space: { flex: 1 },
  fill: { flex: 1 },
  page: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  frame: { overflow: 'hidden', backgroundColor: '#101012' },
  count: { position: 'absolute', top: 12, right: 12 },
  tap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: { width: 66, height: 66, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  playIcon: { marginLeft: 4 },
  note: { color: Night.text, fontSize: 14, textAlign: 'center', paddingHorizontal: 20, paddingTop: 8 },
  panel: { paddingVertical: 12, gap: 12, alignItems: 'center' },
  hint: { color: Night.silver, fontSize: 13, textAlign: 'center', paddingHorizontal: 20 },
  strip: { flexGrow: 0, alignSelf: 'stretch' },
  tools: { gap: 8, paddingHorizontal: 14, alignItems: 'center', flexGrow: 1, justifyContent: 'center' },
  tool: { minWidth: 72, height: 58, borderRadius: 17, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.18)' },
  toolText: { color: Night.text, fontSize: 12, fontWeight: '600' },
  off: { opacity: 0.35 },
  thumbs: { gap: 8, paddingHorizontal: 14, alignItems: 'center', flexGrow: 1, justifyContent: 'center' },
  thumb: { width: 54, height: 66, borderRadius: 13, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent', backgroundColor: '#1B1B20' },
  thumbOn: { borderColor: Night.saffron },
  thumbMark: { position: 'absolute', left: 5, bottom: 4 },
  more: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  shape: { minWidth: 62, height: 58, borderRadius: 17, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.12)' },
  shapeOn: { backgroundColor: Night.saffron },
  shapeMark: { height: 18, borderWidth: 2, borderRadius: 4, borderColor: Night.text },
  dashed: { borderStyle: 'dashed' },
  shapeText: { color: Night.text, fontSize: 12, fontWeight: '700' },
});
