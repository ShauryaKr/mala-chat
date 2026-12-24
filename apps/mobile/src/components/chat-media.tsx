import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { useVideoPoster } from '@/components/video-poster';
import { MediaViewer } from '@/components/media-viewer';
import { useDocumentOpener } from '@/components/document-viewer';
import { canCache, sourceFor, useChatMedia, type MediaMode } from '@/lib/media-cache';
import { sizeText, useSignedUrl } from '@/lib/media';
import { useSession } from '@/lib/session';

type Item = {
  kind: 'image' | 'video' | 'file';
  media_path: string | null;
  media_name: string | null;
  media_size: number | null;
  duration_seconds: number | null;
};

/**
 * A photo, video or file inside a chat bubble. Depending on the chat's media setting it is shown from the internet,
 * kept on the phone, or hidden behind a download button with its size.
 */
type Props = { item: Item; mine: boolean; conversation: string; messageId: string; mode: MediaMode; onLongPress?: () => void };

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function ChatMedia(props: Props) {
  const [viewer, setViewer] = useState<string>();
  const docs = useDocumentOpener();
  // The full-screen viewer sits beside the bubble content, not inside it, so taps on it never reach the bubble.
  return (
    <>
      <MediaBody {...props} showViewer={setViewer} openDoc={docs.open} />
      {docs.viewer}
      {viewer ? <MediaViewer kind={props.item.kind === 'video' ? 'video' : 'image'} uri={viewer} onClose={() => setViewer(undefined)} /> : null}
    </>
  );
}

function MediaBody({ item, mine, conversation, messageId, mode, onLongPress, showViewer, openDoc }: Props & { showViewer: (uri: string) => void; openDoc: (chat: string, id: string, path: string, name: string) => Promise<string | undefined> }) {
  const { profile } = useSession();
  const media = useChatMedia({ chat: conversation, id: messageId, path: item.media_path, kind: item.kind, mode, me: profile!.id });
  const remote = useSignedUrl('chat-media', media.hidden || item.kind === 'file' ? null : item.media_path);
  const [opening, setOpening] = useState(false);
  const poster = useVideoPoster(`${messageId}`, item.kind === 'video' ? (media.uri ?? remote) : undefined);
  const [problem, setProblem] = useState('');
  // Photos and videos open full screen inside the app; documents go to the phone's "Open in…" sheet.
  const open = async () => {
    if (!item.media_path || opening) return;
    setProblem('');
    if (item.kind === 'file') {
      setOpening(true);
      const failed = await openDoc(conversation, messageId, item.media_path, item.media_name ?? 'file');
      setOpening(false);
      if (failed) setProblem(failed);
      return;
    }
    const found = media.uri ?? remote ?? (await sourceFor(conversation, messageId, item.media_path));
    if (found) showViewer(found);
    else setProblem('Couldn’t open. Check your internet.');
  };
  const hold = { onLongPress, delayLongPress: 350 };
  const ink = mine ? Brand.onSaffron : Brand.text;
  const size = sizeText(item.media_size);

  if (canCache && (media.hidden || media.busy)) {
    // Not on the phone yet: a glass tile with the download button and the size.
    const pill = (
      <View style={styles.pill}>
        {media.busy ? <ActivityIndicator color={Brand.onPhoto} /> : <Ionicons name="arrow-down" size={22} color={Brand.onPhoto} />}
        <Text style={styles.pillText}>{media.busy ? 'Downloading…' : size || 'Download'}</Text>
      </View>
    );
    if (item.kind === 'file') {
      return (
        <Pressable accessibilityRole="button" accessibilityLabel={`Download ${item.media_name ?? 'file'}, ${size}`} disabled={media.busy} onPress={media.download} {...hold} style={styles.tile}>
          {media.busy ? <ActivityIndicator color={mine ? Brand.onSaffron : Brand.accent} /> : <Ionicons name="arrow-down-circle" size={36} color={mine ? Brand.onSaffron : Brand.accent} />}
          <View style={styles.words}>
            <Text style={[styles.name, { color: ink }]} numberOfLines={1}>{item.media_name ?? 'File'}</Text>
            <Text style={[styles.sub, { color: mine ? Brand.onSaffron : Brand.silver }]}>{[size, media.error || 'Tap to download'].filter(Boolean).join(' · ')}</Text>
          </View>
        </Pressable>
      );
    }
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`Download ${item.kind === 'video' ? 'video' : 'photo'}, ${size}`} disabled={media.busy} onPress={media.download} {...hold} style={[styles.photo, styles.hiddenTile]}>
        {pill}
        {item.kind === 'video' ? <Ionicons name="videocam" size={18} color={Brand.silver} style={styles.cornerIcon} /> : null}
        {media.error ? <Text style={styles.error}>{media.error}</Text> : null}
      </Pressable>
    );
  }

  const source = media.uri ?? remote;
  if (item.kind === 'image') {
    return (
      <Pressable accessibilityRole="imagebutton" accessibilityLabel="Open photo" onPress={open} {...hold} style={styles.photo}>
        {source ? <Image source={{ uri: source, cacheKey: media.uri ? undefined : `chat-media/${item.media_path}` }} style={[styles.photo, styles.loading]} contentFit="cover" cachePolicy="memory-disk" transition={0} /> : <View style={[styles.photo, styles.loading]} />}
      </Pressable>
    );
  }
  const video = item.kind === 'video';
  if (video) {
    // A real still from the video with a play button and the length, like a photo.
    return (
      <Pressable accessibilityRole="button" accessibilityLabel="Open video" onPress={open} {...hold} style={[styles.photo, styles.hiddenTile]}>
        {poster ? <Image source={{ uri: poster }} style={[styles.photo, styles.loading]} contentFit="cover" transition={0} /> : null}
        <View style={styles.playDisc}>
          <Ionicons name="play" size={28} color="#3A3A3E" style={styles.playNudge} />
        </View>
        <View style={styles.lengthTag}>
          <Ionicons name="videocam" size={14} color={Brand.onPhoto} />
          <Text style={styles.lengthText}>{[item.duration_seconds ? clock(item.duration_seconds) : '', size].filter(Boolean).join(' · ')}</Text>
        </View>
        {problem ? <Text style={styles.error}>{problem}</Text> : null}
      </Pressable>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={video ? 'Open video' : 'Open file'} onPress={open} {...hold} style={styles.tile}>
      <Ionicons name={video ? 'play-circle' : 'document-text'} size={36} color={mine ? Brand.onSaffron : Brand.accent} />
      <View style={styles.words}>
        <Text style={[styles.name, { color: ink }]} numberOfLines={1}>
          {video ? 'Video' : (item.media_name ?? 'File')}
        </Text>
        <Text style={[styles.sub, { color: mine ? Brand.onSaffron : Brand.silver }]}>
          {[video && item.duration_seconds ? `${item.duration_seconds}s` : '', size, opening ? 'Opening…' : problem || 'Tap to open'].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  photo: { width: 220, height: 220, borderRadius: 12 },
  loading: { backgroundColor: Brand.raised },
  hiddenTile: { backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: 'rgba(30,30,34,0.85)' },
  pillText: { color: Brand.onPhoto, fontSize: 15, fontWeight: '600' },
  playDisc: { position: 'absolute', width: 60, height: 60, borderRadius: 30, backgroundColor: 'rgba(240,230,228,0.92)', alignItems: 'center', justifyContent: 'center' },
  playNudge: { marginLeft: 3 },
  lengthTag: { position: 'absolute', left: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  lengthText: { color: Brand.onPhoto, fontSize: 13, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 4 },
  cornerIcon: { position: 'absolute', left: 10, bottom: 10 },
  error: { position: 'absolute', bottom: 8, color: Brand.danger, fontSize: 12, paddingHorizontal: 8, textAlign: 'center' },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 200, minHeight: 44 },
  words: { flexShrink: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600' },
  sub: { fontSize: 13 },
}));
