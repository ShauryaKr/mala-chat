import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { createElement, useEffect, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canPlayVideo, NativeVideo } from '@/components/media-viewer';
import { useVideoPoster } from '@/components/video-poster';
import { Brand } from '@/constants/brand';
import { sizeText } from '@/lib/media';
import type { Attachment } from '@/lib/media';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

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
      {file.kind === 'file' ? <View style={[styles.thumbImage, styles.thumbBlank]}><Ionicons name="document-text" size={26} color={Brand.saffron} /></View> : null}
      {file.kind === 'video' ? <Ionicons name="videocam" size={14} color={Brand.white} style={styles.thumbVideo} /> : null}
      {current ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} onPress={onRemove} style={styles.thumbBin}>
          <Ionicons name="trash" size={22} color={Brand.white} />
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
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const [hd, setHd] = useState(false);
  const [playing, setPlaying] = useState(false);
  const at = Math.min(index, Math.max(items.length - 1, 0));
  const file = items[at];
  const poster = useVideoPoster(`pending-${file?.uri}`, file?.kind === 'video' ? file.uri : undefined);
  useEffect(() => setPlaying(false), [at, file?.uri]);
  useEffect(() => {
    if (index > items.length - 1) setIndex(Math.max(items.length - 1, 0));
  }, [index, items.length]);
  if (!file) return null;

  const setCaption = (caption: string) => onChange(items.map((item, i) => (i === at ? { ...item, caption } : item)));
  const remove = () => {
    if (items.length === 1) return onClose();
    onChange(items.filter((_, i) => i !== at));
  };
  const hasPhoto = items.some((item) => item.kind === 'image');
  const chip = file.kind === 'video' ? [file.seconds ? clock(file.seconds) : '', sizeText(file.size)].filter(Boolean).join(' · ') : [file.kind === 'image' ? '' : file.name, sizeText(file.size)].filter(Boolean).join(' · ');

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.screen}>
        <View style={styles.stage}>
          {file.kind === 'image' ? (
            <Image source={{ uri: file.uri }} accessibilityLabel="Preview" style={styles.fill} resizeMode="contain" />
          ) : file.kind === 'video' ? (
            playing && Platform.OS === 'web' ? (
              createElement('video', { src: file.uri, controls: true, autoPlay: true, playsInline: true, style: { width: '100%', height: '100%', background: '#000' } })
            ) : playing && NativeVideo ? (
              <NativeVideo uri={file.uri} />
            ) : (
              <>
                {poster ? <Image source={{ uri: poster }} style={styles.fill} resizeMode="contain" /> : null}
                {Platform.OS === 'web' || canPlayVideo ? (
                  <Pressable accessibilityRole="button" accessibilityLabel="Play video" onPress={() => setPlaying(true)} style={styles.play}>
                    <Ionicons name="play" size={44} color="#3A3A3E" style={styles.playIcon} />
                  </Pressable>
                ) : null}
              </>
            )
          ) : (
            <View style={styles.fileBox}>
              <Ionicons name="document-text" size={90} color={Brand.saffron} />
              <Text style={styles.fileName} numberOfLines={3}>{file.name}</Text>
            </View>
          )}
        </View>

        <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
          <Glass label="Close" onPress={onClose}><Ionicons name="close" size={26} color={Brand.white} /></Glass>
          {hasPhoto ? (
            <Glass label={hd ? 'HD on' : 'HD off'} on={hd} onPress={() => setHd((value) => !value)}>
              <Text style={[styles.hd, hd && styles.hdOn]}>HD</Text>
            </Glass>
          ) : null}
        </View>

        {chip ? (
          <View style={[styles.chip, { top: insets.top + 76 }]} pointerEvents="none">
            <BlurView intensity={40} tint="dark" blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
            <Text style={styles.chipText}>{chip}</Text>
          </View>
        ) : null}

        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 12) }]}>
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
                <Ionicons name="add-circle-outline" size={26} color={Brand.white} />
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
  play: { position: 'absolute', alignSelf: 'center', top: '42%', width: 84, height: 84, borderRadius: 42, backgroundColor: 'rgba(240,230,228,0.92)', alignItems: 'center', justifyContent: 'center' },
  playIcon: { marginLeft: 5 },
  fileBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
  fileName: { color: Brand.white, fontSize: 18, fontWeight: '600', textAlign: 'center' },
  top: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  glass: { width: 48, height: 48, borderRadius: 24, overflow: 'hidden', backgroundColor: 'rgba(40,40,44,0.45)', alignItems: 'center', justifyContent: 'center' },
  glassWide: { width: 72 },
  hd: { color: Brand.white, fontSize: 15, fontWeight: '800', opacity: 0.7 },
  hdOn: { color: Brand.saffron, opacity: 1 },
  chip: { position: 'absolute', left: 16, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: 'rgba(40,40,44,0.45)' },
  chipText: { color: Brand.white, fontSize: 15, fontWeight: '600' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: 10 },
  note: { color: Brand.white, textAlign: 'center', fontSize: 14 },
  error: { color: Brand.danger, textAlign: 'center', fontSize: 14, paddingHorizontal: 16 },
  row: { flexGrow: 0, height: 76 },
  rowContent: { gap: 6, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', flexGrow: 1 },
  thumb: { width: 60, height: 60, borderRadius: 8, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent' },
  thumbOn: { borderColor: Brand.white, width: 68, height: 68 },
  thumbImage: { width: '100%', height: '100%' },
  thumbBlank: { backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  thumbVideo: { position: 'absolute', left: 4, bottom: 4 },
  thumbBin: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  caption: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 26, overflow: 'hidden', paddingHorizontal: 14, backgroundColor: 'rgba(30,30,34,0.55)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.2)' },
  captionInput: { flex: 1, color: Brand.white, fontSize: 16, minHeight: 48 },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
});
