import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { canCache, useChatMedia, type MediaMode } from '@/lib/media-cache';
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
export function ChatMedia({ item, mine, conversation, messageId, mode }: { item: Item; mine: boolean; conversation: string; messageId: string; mode: MediaMode }) {
  const { profile } = useSession();
  const media = useChatMedia({ chat: conversation, id: messageId, path: item.media_path, kind: item.kind, mode, me: profile!.id });
  const remote = useSignedUrl('chat-media', media.hidden ? null : item.media_path);
  const url = remote;
  const open = () => url && Linking.openURL(url);
  const ink = mine ? Brand.onSaffron : Brand.white;
  const size = sizeText(item.media_size);

  if (canCache && (media.hidden || media.busy)) {
    // Not on the phone yet: a glass tile with the download button and the size.
    const pill = (
      <View style={styles.pill}>
        {media.busy ? <ActivityIndicator color={Brand.white} /> : <Ionicons name="arrow-down" size={22} color={Brand.white} />}
        <Text style={styles.pillText}>{media.busy ? 'Downloading…' : size || 'Download'}</Text>
      </View>
    );
    if (item.kind === 'file') {
      return (
        <Pressable accessibilityRole="button" accessibilityLabel={`Download ${item.media_name ?? 'file'}, ${size}`} disabled={media.busy} onPress={media.download} style={styles.tile}>
          {media.busy ? <ActivityIndicator color={mine ? Brand.onSaffron : Brand.saffron} /> : <Ionicons name="arrow-down-circle" size={36} color={mine ? Brand.onSaffron : Brand.saffron} />}
          <View style={styles.words}>
            <Text style={[styles.name, { color: ink }]} numberOfLines={1}>{item.media_name ?? 'File'}</Text>
            <Text style={[styles.sub, { color: mine ? Brand.onSaffron : Brand.silver }]}>{[size, media.error || 'Tap to download'].filter(Boolean).join(' · ')}</Text>
          </View>
        </Pressable>
      );
    }
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`Download ${item.kind === 'video' ? 'video' : 'photo'}, ${size}`} disabled={media.busy} onPress={media.download} style={[styles.photo, styles.hiddenTile]}>
        {pill}
        {item.kind === 'video' ? <Ionicons name="videocam" size={18} color={Brand.silver} style={styles.cornerIcon} /> : null}
        {media.error ? <Text style={styles.error}>{media.error}</Text> : null}
      </Pressable>
    );
  }

  const source = media.uri ?? url;
  if (item.kind === 'image') {
    return (
      <Pressable accessibilityRole="imagebutton" accessibilityLabel="Open photo" onPress={open} style={styles.photo}>
        {source ? <Image source={{ uri: source }} style={styles.photo} resizeMode="cover" /> : <View style={[styles.photo, styles.loading]} />}
      </Pressable>
    );
  }
  const video = item.kind === 'video';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={video ? 'Open video' : 'Open file'} onPress={open} style={styles.tile}>
      <Ionicons name={video ? 'play-circle' : 'document-text'} size={36} color={mine ? Brand.onSaffron : Brand.saffron} />
      <View style={styles.words}>
        <Text style={[styles.name, { color: ink }]} numberOfLines={1}>
          {video ? 'Video' : (item.media_name ?? 'File')}
        </Text>
        <Text style={[styles.sub, { color: mine ? Brand.onSaffron : Brand.silver }]}>
          {[video && item.duration_seconds ? `${item.duration_seconds}s` : '', size, 'Tap to open'].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  photo: { width: 220, height: 220, borderRadius: 12 },
  loading: { backgroundColor: Brand.raised },
  hiddenTile: { backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: 'rgba(30,30,34,0.85)' },
  pillText: { color: Brand.white, fontSize: 15, fontWeight: '600' },
  cornerIcon: { position: 'absolute', left: 10, bottom: 10 },
  error: { position: 'absolute', bottom: 8, color: Brand.danger, fontSize: 12, paddingHorizontal: 8, textAlign: 'center' },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 200, minHeight: 44 },
  words: { flexShrink: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600' },
  sub: { fontSize: 13 },
});
