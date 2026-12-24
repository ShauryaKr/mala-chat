import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canPlayVideo, MediaViewer } from '@/components/media-viewer';
// The website plays the chosen video inside this screen too (expo-video works there).
const canPlayInline = canPlayVideo || Platform.OS === 'web';
const PreviewVideo = canPlayInline ? (require('@/components/preview-video') as typeof import('@/components/preview-video')).PreviewVideo : undefined;
import { Pressable } from '@/components/pressable';
import { useVideoPoster } from '@/components/video-poster';
import { Night as Brand } from '@/constants/brand';
import { TrimStrip } from '@/components/trim-strip';
import { limitOf, sizeText } from '@/lib/media';
import { canEditVideo, chosenRange, estimateSend, videoFrames, videoLength } from '@/lib/video-edit';
import { clock as timeText, type Range } from '@/lib/trim-math';
import type { Attachment } from '@/lib/media';


function Glass({ children, onPress, label, wide, on }: { children: React.ReactNode; onPress: () => void; label: string; wide?: boolean; on?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={on === undefined ? undefined : { selected: on }} onPress={onPress} style={[styles.glass, wide && styles.glassWide]}>
      <BlurView intensity={40} tint="dark" blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
      {children}
    </Pressable>
  );
}

/** One small picture in the row at the bottom. A video gets a still from the video. */
function Thumb({ file, current, onPress, onRemove }: { file: Attachment; current: boolean; onPress: () => void; onRemove: () => void }) {
  const poster = useVideoPoster(`pending-${file.uri}`, file.kind === 'video' ? file.uri : undefined);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${file.kind === 'image' ? 'Photo' : file.kind === 'video' ? 'Video' : 'File'} ${file.name}`} accessibilityState={{ selected: current }} onPress={onPress} style={[styles.thumb, current && styles.thumbOn]}>
      {file.kind === 'image' ? <Image source={{ uri: file.uri }} style={styles.thumbImage} resizeMode="cover" /> : null}
      {file.kind === 'video' ? (poster ? <Image source={{ uri: poster }} style={styles.thumbImage} resizeMode="cover" /> : <View style={[styles.thumbImage, styles.thumbBlank]} />) : null}
      {file.kind === 'file' ? <View style={[styles.thumbImage, styles.thumbBlank]}><Ionicons name="document-text" size={26} color={Brand.accent} /></View> : null}
      {file.kind === 'video' ? <Ionicons name="videocam" size={14} color={Brand.text} style={styles.thumbVideo} /> : null}
      {current ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} onPress={onRemove} style={styles.thumbBin}>
          <Ionicons name="trash" size={22} color={Brand.text} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

/**
 * Full-screen look at what you are about to send: big picture, a caption for each item, a row of everything chosen
 * (the current one has a bin to remove it), HD for photos, and Send.
 */
export function MediaPreview({ items, onChange, onClose, onAdd, onSend, sending, progress, error }: {
  items: Attachment[];
  onChange: (items: Attachment[]) => void;
  onClose: () => void;
  onAdd: () => void;
  onSend: (hd: boolean) => void;
  sending: boolean;
  progress: string;
  error: string;
}) {
  const safe = useSafeAreaInsets();
  // Never let buttons slide under the clock/notch or the home bar, even if the phone reports no safe area inside a pop-up.
  const insets = { top: Math.max(safe.top, Platform.OS === 'web' ? 0 : 50), bottom: Math.max(safe.bottom, Platform.OS === 'web' ? 0 : 24) };
  const { width: screenWidth } = useWindowDimensions();
  // On a computer the controls stay in a phone-sized column in the middle instead of stretching across the screen.
  const width = Math.min(screenWidth, 640);
  const gutter = (screenWidth - width) / 2 + 16;
  const [index, setIndex] = useState(0);
  const [hd, setHd] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [seek, setSeek] = useState<{ ms: number; n: number } | null>(null);
  const jump = (ms: number) => setSeek((current) => ({ ms, n: (current?.n ?? 0) + 1 }));
  const at = Math.min(index, Math.max(items.length - 1, 0));
  const file = items[at];
  const editable = canEditVideo && file?.kind === 'video';
  // On a phone that can play videos the video plays right here in the preview.
  const inline = !!PreviewVideo && file?.kind === 'video';
  const [frames, setFrames] = useState<Record<string, (string | undefined)[]>>({});
  const setItem = (position: number, change: Partial<Attachment>) => onChange(items.map((item, i) => (i === position ? { ...item, ...change } : item)));
  // Learn the exact length of a video, then fetch the little pictures for its trim strip.
  useEffect(() => {
    if (!editable || !file) return;
    let alive = true;
    const uri = file.uri;
    (async () => {
      let total = file.durationMs ?? 0;
      if (!total) {
        total = await videoLength(uri);
        if (alive && total) setItem(at, { durationMs: total });
      }
      if (frames[uri] || !total) return;
      const got: (string | undefined)[] = [];
      await videoFrames(uri, total, 10, (position, picture) => {
        got[position] = picture;
        setFrames((current) => ({ ...current, [uri]: [...got] }));
      }, () => alive);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.uri, editable]);
  const poster = useVideoPoster(`pending-${file?.uri}`, file?.kind === 'video' ? file.uri : undefined);
  useEffect(() => {
    setPlaying(false);
    setSeek(null);
    setPlayhead(0);
  }, [at, file?.uri]);
  useEffect(() => {
    if (index > items.length - 1) setIndex(Math.max(items.length - 1, 0));
  }, [index, items.length]);
  if (!file) return null;

  const setCaption = (caption: string) => onChange(items.map((item, i) => (i === at ? { ...item, caption } : item)));
  const remove = () => {
    if (items.length === 1) return onClose();
    onChange(items.filter((_, i) => i !== at));
  };
  const hasPhoto = items.some((item) => item.kind === 'image' || (item.kind === 'video' && canEditVideo));
  const total = file.kind === 'video' ? (file.durationMs ?? (file.seconds ?? 0) * 1000) : 0;
  const range: Range = chosenRange(file, total);
  const span = range.end - range.start;
  const chip = file.kind === 'video'
    ? [total ? timeText(editable ? span : total) : '', editable ? `~${sizeText(Math.round(estimateSend(file, total, hd)))}` : sizeText(file.size)].filter(Boolean).join(' · ')
    : [file.kind === 'image' ? '' : file.name, sizeText(file.size)].filter(Boolean).join(' · ');

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.screen}>
        <View style={styles.stage}>
          {playing && file.kind === 'video' && !inline ? <MediaViewer kind="video" uri={file.uri} onClose={() => setPlaying(false)} /> : null}
          {file.kind === 'image' ? (
            <Image source={{ uri: file.uri }} accessibilityLabel="Preview" style={styles.fill} resizeMode="contain" />
          ) : file.kind === 'video' ? (
            <>
              {poster ? <Image source={{ uri: poster }} style={styles.fill} resizeMode="contain" /> : null}
              {inline && PreviewVideo ? (
                <PreviewVideo
                  key={file.uri}
                  uri={file.uri}
                  start={range.start}
                  end={range.end}
                  muted={!!file.muted}
                  playing={playing}
                  seek={seek}
                  onTime={setPlayhead}
                  onEnded={() => setPlaying(false)}
                  onReady={() => undefined}
                />
              ) : null}
              {/* Tapping the picture plays or pauses; the big button shows only while paused. */}
              <Pressable accessibilityRole="button" accessibilityLabel={playing && inline ? 'Pause video' : 'Play video'} onPress={() => setPlaying((on) => (inline ? !on : true))} style={styles.tapArea}>
                {playing && inline ? null : (
                  <View style={styles.play}>
                    <Ionicons name="play" size={44} color="#3A3A3E" style={styles.playIcon} />
                  </View>
                )}
              </Pressable>
            </>
          ) : (
            <View style={styles.fileBox}>
              <Ionicons name="document-text" size={90} color={Brand.accent} />
              <Text style={styles.fileName} numberOfLines={3}>{file.name}</Text>
            </View>
          )}
        </View>

        <View style={[styles.top, { top: insets.top + 6, left: gutter, right: gutter }]} pointerEvents="box-none">
          <Glass label="Close" onPress={onClose}><Ionicons name="close" size={26} color={Brand.text} /></Glass>
          {hasPhoto ? (
            <Glass label={hd ? 'HD on' : 'HD off'} on={hd} onPress={() => setHd((value) => !value)}>
              <Text style={[styles.hd, hd && styles.hdOn]}>HD</Text>
            </Glass>
          ) : null}
        </View>

        {editable && total > 0 ? (
          <View style={[styles.stripBox, { top: insets.top + 68, left: gutter, right: gutter }]}>
            <TrimStrip
              frames={frames[file.uri] ?? []}
              total={total}
              range={range}
              maxSpan={limitOf(file).seconds * 1000}
              width={width - 32}
              playhead={inline ? playhead : undefined}
              onDragStart={() => setPlaying(false)}
              onScrub={inline ? jump : undefined}
              onChange={(next) => setItem(at, { trimStart: next.start, trimEnd: next.end })}
            />
          </View>
        ) : null}
        {chip ? (
          <View style={[styles.infoRow, { top: insets.top + 68 + (editable && total > 0 ? 82 : 0), left: gutter, right: gutter }]} pointerEvents="box-none">
            {editable ? (
              <Glass label={file.muted ? 'Sound off' : 'Sound on'} on={!file.muted} onPress={() => setItem(at, { muted: !file.muted })}>
                <Ionicons name={file.muted ? 'volume-mute' : 'volume-high'} size={22} color={Brand.text} />
              </Glass>
            ) : null}
            <View style={styles.chip} pointerEvents="none">
              <BlurView intensity={40} tint="dark" blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
              <Text style={styles.chipText}>{chip}</Text>
            </View>
          </View>
        ) : null}

        <View style={[styles.bottom, { paddingBottom: insets.bottom + 6, paddingHorizontal: gutter - 16 }]}>
          {progress ? <Text style={styles.note}>{progress}</Text> : error ? <Text style={styles.error}>{error}</Text> : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.row} contentContainerStyle={styles.rowContent}>
            {items.map((item, i) => (
              <Thumb key={`${item.uri}-${i}`} file={item} current={i === at} onPress={() => setIndex(i)} onRemove={remove} />
            ))}
          </ScrollView>
          <View style={styles.captionRow}>
            <View style={[styles.caption, { width: width - 32 - 56 }]}>
              <BlurView intensity={40} tint="dark" blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
              <Pressable accessibilityRole="button" accessibilityLabel="Add more" onPress={onAdd} hitSlop={8} disabled={sending}>
                <Ionicons name="add-circle-outline" size={26} color={Brand.text} />
              </Pressable>
              <TextInput
                value={file.caption ?? ''}
                onChangeText={setCaption}
                placeholder="Add a caption"
                placeholderTextColor={Brand.silver}
                accessibilityLabel="Caption"
                maxLength={1000}
                style={styles.captionInput}
              />
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={() => onSend(hd)} disabled={sending} style={styles.send}>
              {sending ? <ActivityIndicator color={Brand.onSaffron} /> : <Ionicons name="send" size={22} color={Brand.onSaffron} />}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  stage: { flex: 1, backgroundColor: '#000' },
  fill: { ...StyleSheet.absoluteFill },
  tapArea: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: { alignSelf: 'center', width: 84, height: 84, borderRadius: 42, backgroundColor: 'rgba(240,230,228,0.92)', alignItems: 'center', justifyContent: 'center' },
  playIcon: { marginLeft: 5 },
  fileBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
  fileName: { color: Brand.text, fontSize: 18, fontWeight: '600', textAlign: 'center' },
  top: { position: 'absolute', flexDirection: 'row', justifyContent: 'space-between' },
  glass: { width: 48, height: 48, borderRadius: 24, overflow: 'hidden', backgroundColor: 'rgba(40,40,44,0.45)', alignItems: 'center', justifyContent: 'center' },
  glassWide: { width: 72 },
  hd: { color: Brand.text, fontSize: 15, fontWeight: '800', opacity: 0.7 },
  hdOn: { color: Brand.accent, opacity: 1 },
  stripBox: { position: 'absolute' },
  infoRow: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 10 },
  chip: { borderRadius: 12, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: 'rgba(40,40,44,0.45)' },
  chipText: { color: Brand.text, fontSize: 15, fontWeight: '600' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: 10 },
  note: { color: Brand.text, textAlign: 'center', fontSize: 14 },
  error: { color: Brand.danger, textAlign: 'center', fontSize: 14, paddingHorizontal: 16 },
  row: { flexGrow: 0, height: 76 },
  rowContent: { gap: 6, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  thumb: { width: 60, height: 60, borderRadius: 8, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent' },
  thumbOn: { borderColor: Brand.text, width: 68, height: 68 },
  thumbImage: { width: '100%', height: '100%' },
  thumbBlank: { backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  thumbVideo: { position: 'absolute', left: 4, bottom: 4 },
  thumbBin: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  caption: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 26, overflow: 'hidden', paddingHorizontal: 14, backgroundColor: 'rgba(30,30,34,0.55)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.2)' },
  captionInput: { flex: 1, color: Brand.text, fontSize: 16, minHeight: 48 },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
});
