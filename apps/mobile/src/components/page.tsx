import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable } from '@/components/pressable';
import { goBack } from '@/lib/nav';
import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { Keyboard, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Brand, ink, themed } from '@/constants/brand';
import { MENU_SPACE, useDesktop } from '@/lib/layout';

type Action = { label: string; icon?: keyof typeof Ionicons.glyphMap; onPress: () => void };

const closeKeyboard = Platform.OS === 'web' ? undefined : () => Keyboard.dismiss();
const EDGE = 16;

/**
 * For the main scrolling area of a page. It reaches both edges of the screen, so a thumb at the very left or right
 * scrolls too, while the content keeps its margins. `sheet` is `content` on a pane of glass when a picture is behind.
 */
export const pageScroll = themed(() => StyleSheet.create({
  list: { marginHorizontal: -EDGE },
  content: { paddingHorizontal: EDGE },
  sheet: Brand.picture
    ? { marginHorizontal: EDGE / 2, paddingHorizontal: EDGE / 2, marginTop: 8, marginBottom: 12, borderRadius: 22, backgroundColor: Brand.sheet }
    : { paddingHorizontal: EDGE },
  /** The same for the five main pages: the room for the floating bar is below the glass, not inside it. */
  tabSheet: Brand.picture
    ? { marginHorizontal: EDGE / 2, paddingHorizontal: EDGE / 2, marginTop: 8, paddingBottom: 12, marginBottom: 120, borderRadius: 22, backgroundColor: Brand.sheet }
    : { paddingHorizontal: EDGE },
  /** A pane of glass for words that sit outside a list, such as a page's own top row. */
  strip: Brand.picture ? { marginHorizontal: -EDGE / 2, paddingHorizontal: EDGE / 2, marginTop: 6, borderRadius: 22, backgroundColor: Brand.sheet } : {},
}));

export function Page({ title, subtitle, detail, back, onBack, leading, action, onTitlePress, under, onOverlap, mini, children }: {
  title: string;
  subtitle?: string;
  /** One more small line under the subtitle. */
  detail?: string;
  back?: boolean;
  /** What Back does, when it isn't simply going back. */
  onBack?: () => void;
  /** Something small before the title, such as a photo. */
  leading?: ReactNode;
  /** Buttons on the right. With an icon, the label is only read out by screen readers. */
  action?: Action | Action[];
  /** Makes the title a button (for example, to open the other person's profile). */
  onTitlePress?: () => void;
  /** A line that belongs to the header, just below it. */
  under?: ReactNode;
  /** Makes the header float as glass over the page, and tells how tall it is (so a list can leave room for it). */
  onOverlap?: (height: number) => void;
  /** Draws a small window's header (photo, name, minimise, close) instead of a page's. */
  mini?: { face: ReactNode; onFull: () => void; onMinimise: () => void; onClose: () => void };
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const side = desktop && !mini && styles.beside;
  if (mini) {
    return (
      <View style={styles.miniGlass}>
        <BlurView intensity={70} tint={Brand.scheme} blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
        <View style={styles.miniHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title} as a full page`} onPress={mini.onFull} style={styles.miniWho}>
            {mini.face}
            <View style={styles.titles}>
              <Text style={styles.miniTitle} numberOfLines={1}>{title}</Text>
              {subtitle ? <Text style={styles.miniSub} numberOfLines={1}>{subtitle}</Text> : null}
              {detail ? <Text style={styles.miniSub} numberOfLines={1}>{detail}</Text> : null}
            </View>
          </Pressable>
          {[action ?? []].flat().filter((item) => item.icon === 'call-outline').map((item) => (
            <Pressable key={item.label} accessibilityRole="button" accessibilityLabel={item.label} onPress={item.onPress} style={styles.miniTap}>
              <Ionicons name={item.icon!} size={20} color={Brand.accent} />
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel="Minimise chat" onPress={mini.onMinimise} style={styles.miniTap}>
            <Ionicons name="remove" size={24} color={Brand.accent} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Close chat" onPress={mini.onClose} style={styles.miniTap}>
            <Ionicons name="close" size={24} color={Brand.accent} />
          </Pressable>
        </View>
        <View style={styles.body}>
          <View style={[styles.column, styles.miniColumn]}>{children}</View>
        </View>
      </View>
    );
  }
  const header = (
    <>
        {title || back || action ? (
        <Pressable accessible={false} style={[styles.header, !!detail && styles.tallHeader, !onOverlap && styles.pane]} onPress={closeKeyboard}>
          {back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={styles.tap}
              onPress={() => (onBack ? onBack() : goBack())}>
              <Text style={styles.back}>‹</Text>
            </Pressable>
          ) : null}
          {leading}
          <Pressable style={styles.titles} disabled={!onTitlePress} onPress={onTitlePress} accessibilityRole={onTitlePress ? 'button' : undefined} accessibilityLabel={onTitlePress ? `${title}, open profile` : undefined}>
            <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
            {subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
            {detail ? <Text style={styles.subtitle} numberOfLines={1}>{detail}</Text> : null}
          </Pressable>
          {[action ?? []].flat().map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              style={styles.tap}
              onPress={item.onPress}>
              {item.icon ? (
                <Ionicons name={item.icon} size={24} color={Brand.text} />
              ) : (
                <Text style={styles.action}>{item.label}</Text>
              )}
            </Pressable>
          ))}
        </Pressable>
        ) : null}
        {under}
    </>
  );
  // Never wrap the page in a Pressable: a touch on empty space would go to it, and iOS then refuses to scroll any
  // list inside. Lists close the keyboard themselves; the header and the space behind the page do it here.
  if (onOverlap) {
    return (
      <View style={styles.safe}>
        <View style={[styles.flex, side]}>
          <View style={[styles.column, { paddingBottom: insets.bottom }]}>{children}</View>
        </View>
        <View style={[styles.over, { paddingTop: insets.top }]} onLayout={(event) => onOverlap(event.nativeEvent.layout.height)}>
          <BlurView intensity={40} tint={Brand.scheme} blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
          <View style={side}><View style={[styles.column, styles.top]}>{header}</View></View>
        </View>
      </View>
    );
  }
  return (
    <SafeAreaView style={styles.safe}>
      <View style={[styles.flex, side]}>
      <View style={styles.column}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={closeKeyboard} />
        {header}
        {children}
      </View>
      </View>
    </SafeAreaView>
  );
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.page },
  column: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: EDGE },
  // The header above a background picture is only as tall as its content.
  top: { flex: 0, flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  body: { flex: 1, overflow: 'hidden' },
  flex: { flex: 1 },
  // Room for the website's floating menu, the same on both sides so the page stays centred.
  beside: { paddingHorizontal: MENU_SPACE },
  miniGlass: { flex: 1, backgroundColor: Brand.scheme === 'dark' ? 'rgba(18,20,22,0.62)' : 'rgba(255,255,255,0.62)' },
  miniHeader: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 4, paddingLeft: 10, paddingRight: 6, backgroundColor: ink(0.06), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ink(0.12) },
  miniWho: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  miniTitle: { color: Brand.text, fontSize: 16, fontWeight: '700' },
  miniSub: { color: Brand.gray, fontSize: 12 },
  miniTap: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  miniColumn: { paddingHorizontal: EDGE },
  over: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: Brand.bar, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: ink(0.12) },
  // Over a picture the header is its own pane of glass.
  pane: Brand.picture ? { marginHorizontal: -EDGE / 2, paddingHorizontal: EDGE / 2, marginTop: 6, borderRadius: 22, backgroundColor: Brand.sheet } : {},
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: 8 },
  tallHeader: { paddingVertical: 5 },
  tap: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  back: { color: Brand.text, fontSize: 32 },
  titles: { flex: 1 },
  title: { color: Brand.text, fontSize: 22, fontWeight: '700' },
  subtitle: { color: Brand.gray, fontSize: 13 },
  action: { color: Brand.accent, fontSize: 16, fontWeight: '600' },
}));
