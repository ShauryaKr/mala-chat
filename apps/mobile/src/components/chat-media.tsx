import Ionicons from '@expo/vector-icons/Ionicons';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { sizeText, useSignedUrl } from '@/lib/media';

type Item = {
  kind: 'image' | 'video' | 'file';
  media_path: string | null;
  media_name: string | null;
  media_size: number | null;
  duration_seconds: number | null;
};

/** A photo, video or file inside a chat bubble. Videos and files open in the phone's own viewer. */
export function ChatMedia({ item, mine }: { item: Item; mine: boolean }) {
  const url = useSignedUrl('chat-media', item.media_path);
  const open = () => url && Linking.openURL(url);
  const ink = mine ? Brand.onSaffron : Brand.white;

  if (item.kind === 'image') {
    return (
      <Pressable accessibilityRole="imagebutton" accessibilityLabel="Open photo" onPress={open} style={styles.photo}>
        {url ? <Image source={{ uri: url }} style={styles.photo} resizeMode="cover" /> : <View style={[styles.photo, styles.loading]} />}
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
          {[video && item.duration_seconds ? `${item.duration_seconds}s` : '', sizeText(item.media_size), 'Tap to open']
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  photo: { width: 220, height: 220, borderRadius: 12 },
  loading: { backgroundColor: Brand.raised },
  tile: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 200, minHeight: 44 },
  words: { flexShrink: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600' },
  sub: { fontSize: 13 },
});
