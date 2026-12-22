import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, type StyleProp, type TextStyle, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { hostOf, openLink, splitLinks, type LinkPreview } from '@/lib/link-preview';

/** Message text where every web link is underlined and can be tapped. Holding still opens the message menu. */
export function LinkText({ text, style, mine, onLongPress }: { text: string; style?: StyleProp<TextStyle>; mine?: boolean; onLongPress?: () => void }) {
  const pieces = splitLinks(text);
  return (
    <Text style={style}>
      {pieces.map((piece, index) =>
        piece.url ? (
          <Text
            key={index}
            accessibilityRole="link"
            onPress={() => openLink(piece.url!)}
            onLongPress={onLongPress}
            style={[styles.link, { color: mine ? Brand.onSaffron : Brand.saffron }]}>
            {piece.text}
          </Text>
        ) : (
          piece.text
        ),
      )}
    </Text>
  );
}

function Thumb({ image, size }: { image: string | null; size: number }) {
  const [broken, setBroken] = useState(false);
  if (!image || broken) {
    return (
      <View style={[styles.thumb, styles.thumbEmpty, { width: size, height: size }]}>
        <Ionicons name="link" size={size / 3} color={Brand.gray} />
      </View>
    );
  }
  return <Image source={{ uri: image }} onError={() => setBroken(true)} style={[styles.thumb, { width: size, height: size }]} resizeMode="cover" />;
}

/** The card above a link inside a message bubble. */
export function LinkCard({ preview, mine, onLongPress }: { preview: LinkPreview; mine: boolean; onLongPress?: () => void }) {
  const host = hostOf(preview.url);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open ${preview.title ?? host}`}
      onPress={() => openLink(preview.url)}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={[styles.card, mine ? styles.cardMine : styles.cardTheirs]}>
      {preview.image ? <Thumb image={preview.image} size={72} /> : null}
      <View style={styles.cardWords}>
        <Text style={[styles.cardTitle, mine && styles.inkMine]} numberOfLines={2}>{preview.title ?? host}</Text>
        <View style={styles.hostRow}>
          <Ionicons name="link" size={14} color={mine ? Brand.onSaffron : Brand.silver} />
          <Text style={[styles.cardHost, mine && styles.inkMine]} numberOfLines={1}>{host}</Text>
        </View>
      </View>
    </Pressable>
  );
}

/** The card that appears above the message box while a link is being typed. */
export function LinkPreviewBar({ preview, onClose }: { preview: LinkPreview; onClose: () => void }) {
  const host = hostOf(preview.url);
  return (
    <View style={styles.bar} accessibilityLabel="Link preview">
      <Thumb image={preview.image} size={48} />
      <View style={styles.cardWords}>
        <Text style={styles.barTitle} numberOfLines={1}>{preview.title ?? host}</Text>
        <Text style={styles.barHost} numberOfLines={1}>{host}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Remove link preview" onPress={onClose} hitSlop={10} style={styles.close}>
        <Ionicons name="close" size={24} color={Brand.white} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  link: { textDecorationLine: 'underline' },
  thumb: { borderRadius: 10, backgroundColor: Brand.raised },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, padding: 8, minWidth: 220 },
  cardMine: { backgroundColor: 'rgba(11,11,13,0.14)' },
  cardTheirs: { backgroundColor: Brand.raised },
  cardWords: { flex: 1, flexShrink: 1, gap: 4 },
  cardTitle: { color: Brand.white, fontSize: 15, fontWeight: '700' },
  hostRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardHost: { color: Brand.silver, fontSize: 13, flexShrink: 1 },
  inkMine: { color: Brand.onSaffron },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: Brand.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Brand.raised },
  barTitle: { color: Brand.white, fontSize: 15, fontWeight: '700' },
  barHost: { color: Brand.silver, fontSize: 13 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
