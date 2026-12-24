import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, type StyleProp, type TextStyle, type ViewStyle, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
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
            style={[styles.link, { color: mine ? Brand.onSaffron : Brand.accent }]}>
            {piece.text}
          </Text>
        ) : (
          piece.text
        ),
      )}
    </Text>
  );
}

/** A picture that fills its box; a link icon shows if there is none or it fails to load. */
function Picture({ image, style, iconSize }: { image: string | null | undefined; style: StyleProp<ViewStyle>; iconSize: number }) {
  const [broken, setBroken] = useState(false);
  if (!image || broken) {
    return (
      <View style={[style, styles.thumbEmpty]}>
        <Ionicons name="link" size={iconSize} color={Brand.gray} />
      </View>
    );
  }
  return (
    <View style={[style, styles.pictureBack]}>
      <Image source={{ uri: image }} onError={() => setBroken(true)} style={StyleSheet.absoluteFill} contentFit="cover" />
    </View>
  );
}

/** The card for a link inside a message: a wide picture on top, or a small square one on the left. */
export function LinkCard({ preview, mine, onLongPress }: { preview: LinkPreview; mine: boolean; onLongPress?: () => void }) {
  const host = hostOf(preview.url);
  const wide = !!preview.image && !preview.small;
  const ink = mine ? styles.inkMine : undefined;
  const words = (
    <>
      <Text style={[styles.cardTitle, ink]} numberOfLines={wide ? 3 : 2}>{preview.title ?? host}</Text>
      {wide && preview.description ? <Text style={[styles.cardAbout, mine && styles.aboutMine]} numberOfLines={4}>{preview.description}</Text> : null}
      <View style={styles.hostRow}>
        <Ionicons name="link" size={15} color={mine ? Brand.onSaffron : Brand.silver} />
        <Text style={[styles.cardHost, ink]} numberOfLines={1}>{host}</Text>
        {wide && preview.icon ? <Image source={{ uri: preview.icon }} style={styles.siteIcon} contentFit="contain" /> : null}
      </View>
    </>
  );
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open ${preview.title ?? host}`}
      onPress={() => openLink(preview.url)}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={[styles.card, mine ? styles.cardMine : styles.cardTheirs]}>
      {wide ? (
        <View>
          <Picture image={preview.image} style={styles.hero} iconSize={40} />
          <View style={styles.wideWords}>{words}</View>
        </View>
      ) : (
        <View style={styles.smallRow}>
          {preview.image ? <Picture image={preview.image} style={styles.square} iconSize={32} /> : null}
          <View style={styles.smallWords}>{words}</View>
        </View>
      )}
    </Pressable>
  );
}

/** The card that appears above the message box while a link is being typed. While the site is still answering it shows the address. */
export function LinkPreviewBar({ preview, loading, onClose }: { preview: LinkPreview | null; loading?: string; onClose: () => void }) {
  const url = preview?.url ?? loading ?? '';
  const host = hostOf(url);
  return (
    <View style={styles.bar} accessibilityLabel="Link preview">
      <Picture image={preview?.image} style={styles.barPicture} iconSize={30} />
      <View style={styles.barWords}>
        {preview ? (
          <>
            <Text style={styles.barTitle} numberOfLines={2}>{preview.title ?? host}</Text>
            <Text style={styles.barHost} numberOfLines={1}>{host}</Text>
          </>
        ) : (
          <Text style={styles.barHost} numberOfLines={1}>{url}</Text>
        )}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Remove link preview" onPress={onClose} hitSlop={10} style={styles.close}>
        <Ionicons name="close" size={24} color={Brand.text} />
      </Pressable>
    </View>
  );
}

const CARD = 270;
const styles = themed(() => StyleSheet.create({
  link: { textDecorationLine: 'underline' },
  pictureBack: { backgroundColor: '#FFFFFF' },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.raised },
  card: { width: CARD, maxWidth: '100%', borderRadius: 14, overflow: 'hidden' },
  cardMine: { backgroundColor: 'rgba(11,11,13,0.16)' },
  cardTheirs: { backgroundColor: Brand.raised },
  hero: { width: '100%', height: 150 },
  wideWords: { padding: 12, gap: 6 },
  smallRow: { flexDirection: 'row', alignItems: 'stretch' },
  square: { width: 96, minHeight: 96 },
  smallWords: { flex: 1, padding: 10, gap: 6, justifyContent: 'center' },
  cardTitle: { color: Brand.text, fontSize: 16, fontWeight: '700' },
  cardAbout: { color: Brand.silver, fontSize: 14, lineHeight: 19 },
  aboutMine: { color: Brand.onSaffron, opacity: 0.8 },
  hostRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardHost: { color: Brand.silver, fontSize: 14, flex: 1 },
  siteIcon: { width: 22, height: 22, borderRadius: 4 },
  inkMine: { color: Brand.onSaffron },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 8, backgroundColor: Brand.bubble, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Brand.raised, minHeight: 64, overflow: 'hidden' },
  barPicture: { width: 64, alignSelf: 'stretch', minHeight: 64 },
  barWords: { flex: 1, gap: 2, paddingVertical: 8 },
  barTitle: { color: Brand.text, fontSize: 15, fontWeight: '700' },
  barHost: { color: Brand.silver, fontSize: 14 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
}));
