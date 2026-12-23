import Ionicons from '@expo/vector-icons/Ionicons';
import { goBack } from '@/lib/nav';
import type { ReactNode } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Brand } from '@/constants/brand';
import { MENU_SPACE, useDesktop } from '@/lib/layout';

type Action = { label: string; icon?: keyof typeof Ionicons.glyphMap; onPress: () => void };

const closeKeyboard = Platform.OS === 'web' ? undefined : () => Keyboard.dismiss();
const EDGE = 16;

/**
 * For the main scrolling area of a page. It reaches both edges of the screen, so a thumb at the very left or right
 * scrolls too, while the content keeps its margins.
 */
export const pageScroll = StyleSheet.create({
  list: { marginHorizontal: -EDGE },
  content: { paddingHorizontal: EDGE },
});

export function Page({ title, subtitle, back, leading, action, onTitlePress, under, background, mini, children }: {
  title: string;
  subtitle?: string;
  back?: boolean;
  /** Something small before the title, such as a photo. */
  leading?: ReactNode;
  /** Buttons on the right. With an icon, the label is only read out by screen readers. */
  action?: Action | Action[];
  /** Makes the title a button (for example, to open the other person's profile). */
  onTitlePress?: () => void;
  /** A line that belongs to the header, just below it. */
  under?: ReactNode;
  /** A picture behind everything below the header. It fills the whole width. */
  background?: ReactNode;
  /** Draws a small window's header (photo, name, minimise, close) instead of a page's. */
  mini?: { face: ReactNode; onFull: () => void; onMinimise: () => void; onClose: () => void };
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const side = desktop && !mini && styles.beside;
  if (mini) {
    return (
      <View style={styles.safe}>
        <View style={styles.miniHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${title} as a full page`} onPress={mini.onFull} style={styles.miniWho}>
            {mini.face}
            <View style={styles.titles}>
              <Text style={styles.miniTitle} numberOfLines={1}>{title}</Text>
              {subtitle ? <Text style={styles.miniSub} numberOfLines={1}>{subtitle}</Text> : null}
            </View>
          </Pressable>
          {[action ?? []].flat().filter((item) => item.icon === 'call-outline').map((item) => (
            <Pressable key={item.label} accessibilityRole="button" accessibilityLabel={item.label} onPress={item.onPress} style={styles.miniTap}>
              <Ionicons name={item.icon!} size={20} color={Brand.saffron} />
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel="Minimise chat" onPress={mini.onMinimise} style={styles.miniTap}>
            <Ionicons name="remove" size={24} color={Brand.saffron} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Close chat" onPress={mini.onClose} style={styles.miniTap}>
            <Ionicons name="close" size={24} color={Brand.saffron} />
          </Pressable>
        </View>
        <View style={styles.body}>
          {background}
          <View style={[styles.column, styles.miniColumn]}>{children}</View>
        </View>
      </View>
    );
  }
  const header = (
    <>
        {title || back || action ? (
        <Pressable accessible={false} style={styles.header} onPress={closeKeyboard}>
          {back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={styles.tap}
              onPress={() => goBack()}>
              <Text style={styles.back}>‹</Text>
            </Pressable>
          ) : null}
          {leading}
          <Pressable style={styles.titles} disabled={!onTitlePress} onPress={onTitlePress} accessibilityRole={onTitlePress ? 'button' : undefined} accessibilityLabel={onTitlePress ? `${title}, open profile` : undefined}>
            <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
            {subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
          </Pressable>
          {[action ?? []].flat().map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              style={styles.tap}
              onPress={item.onPress}>
              {item.icon ? (
                <Ionicons name={item.icon} size={24} color={Brand.white} />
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
  if (background) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <View style={side}><View style={[styles.column, styles.top]}>{header}</View></View>
        <View style={styles.body}>
          {background}
          <View style={[styles.flex, side]}>
            <View style={[styles.column, { paddingBottom: insets.bottom }]}>{children}</View>
          </View>
        </View>
      </SafeAreaView>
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

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.black },
  column: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: EDGE },
  // The header above a background picture is only as tall as its content.
  top: { flex: 0, flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  body: { flex: 1, overflow: 'hidden' },
  flex: { flex: 1 },
  // Room for the website's floating menu, the same on both sides so the page stays centred.
  beside: { paddingHorizontal: MENU_SPACE },
  miniHeader: { flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingLeft: 10, paddingRight: 6, backgroundColor: Brand.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Brand.raised },
  miniWho: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  miniTitle: { color: Brand.white, fontSize: 16, fontWeight: '700' },
  miniSub: { color: Brand.gray, fontSize: 12 },
  miniTap: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  miniColumn: { paddingHorizontal: EDGE },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: 8 },
  tap: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  back: { color: Brand.white, fontSize: 32 },
  titles: { flex: 1 },
  title: { color: Brand.white, fontSize: 22, fontWeight: '700' },
  subtitle: { color: Brand.gray, fontSize: 13 },
  action: { color: Brand.saffron, fontSize: 16, fontWeight: '600' },
});
