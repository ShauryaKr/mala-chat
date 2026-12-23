import Ionicons from '@expo/vector-icons/Ionicons';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { ReelsIcon } from '@/components/reels-icon';
import { Brand, themed, ink } from '@/constants/brand';
import { useDesktop } from '@/lib/layout';
import { tapHere } from '@/lib/page-top';
import { useSession } from '@/lib/session';
import { badgeText, useUnread } from '@/lib/unread';

/** Room to leave at the bottom of a tab's list so the floating bar never covers the last row. */
export const TAB_BAR_SPACE = 120;

const MAX_WIDTH = 420;
const HEIGHT = 58;
const PADDING = 6;

// Real "liquid glass" exists only on iPhones with iOS 26 or newer, and only in apps built
// with expo-glass-effect. Everywhere else the bar is a dark translucent pill that looks alike.
type GlassModule = typeof import('expo-glass-effect');
function loadGlass(): GlassModule | undefined {
  if (Platform.OS !== 'ios') return undefined;
  try {
    const glass = require('expo-glass-effect') as GlassModule;
    return glass.isLiquidGlassAvailable() ? glass : undefined;
  } catch {
    return undefined;
  }
}
const glass = loadGlass();

type Meta = { label: string; icon: keyof typeof Ionicons.glyphMap };
const TABS: Record<string, Meta> = {
  index: { label: 'Home', icon: 'home' },
  reels: { label: 'Reels', icon: 'film' },
  chats: { label: 'Chats', icon: 'chatbubbles' },
  communities: { label: 'Communities', icon: 'people' },
  search: { label: 'Search', icon: 'search' },
  profile: { label: 'Profile', icon: 'person-circle' },
};

export function FloatingTabBar(props: BottomTabBarProps) {
  const desktop = useDesktop();
  // Wide screens use SideMenu, which floats over every page (see the root layout).
  return desktop ? null : <PhoneTabBar {...props} />;
}

function PhoneTabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { profile } = useSession();
  const unread = useUnread();
  const [width, setWidth] = useState(0);
  const slide = useRef(new Animated.Value(0)).current;

  const routes = state.routes.filter((route) => TABS[route.name]);
  const active = Math.max(0, routes.findIndex((route) => route.key === state.routes[state.index]?.key));
  // `width` is already the inside of the pill (the padding is outside it), so no padding is taken off again.
  const cell = width > 0 ? width / routes.length : 0;

  useEffect(() => {
    Animated.timing(slide, {
      toValue: active * cell,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [active, cell, slide]);

  // Missed calls count on Chats too, since Calls now sits inside it.
  const badges: Record<string, number> = { chats: unread.messages + unread.missedCalls, communities: unread.communities };

  const pill: ViewStyle[] = [styles.pill, glass ? styles.pillGlass : styles.pillFlat];
  const body = (
    <View style={styles.row} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {cell > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.highlight, { width: cell, transform: [{ translateX: slide }] }]}
        />
      ) : null}
      {routes.map((route, index) => {
        const meta = TABS[route.name];
        const focused = index === active;
        const color = focused ? Brand.accent : Brand.silver;
        const count = badges[route.name] ?? 0;
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={count > 0 ? `${meta.label}, ${count} unread` : meta.label}
            style={styles.tab}
            onPress={() => {
              if (focused) tapHere();
              else navigateToTab(route.key);
            }}>
            <View style={styles.iconBox}>
              {route.name === 'profile' && profile ? (
                <View style={[styles.phonePhoto, focused && styles.photoOn]}>
                  <Avatar path={profile.avatar_path} name={profile.display_name} size={26} circle />
                </View>
              ) : route.name === 'reels' ? (
                <ReelsIcon size={25} color={color} filled={focused} />
              ) : (
                <Ionicons name={focused ? meta.icon : (`${meta.icon}-outline` as keyof typeof Ionicons.glyphMap)} size={25} color={color} />
              )}
              {count > 0 ? (
                <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <Text style={styles.badgeText}>{badgeText(count)}</Text>
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 12) }]}>
      {glass ? (
        <glass.GlassView glassEffectStyle="regular" colorScheme={Brand.scheme} style={pill}>
          {body}
        </glass.GlassView>
      ) : (
        <View style={pill}>{body}</View>
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  pill: { width: '100%', maxWidth: MAX_WIDTH, height: HEIGHT, borderRadius: HEIGHT / 2, padding: PADDING, overflow: 'hidden' },
  pillGlass: {},
  pillFlat: {
    backgroundColor: Platform.OS === 'web' ? Brand.glass : Brand.scheme === 'dark' ? 'rgba(31,31,36,0.94)' : 'rgba(255,255,255,0.94)',
    borderWidth: 1,
    borderColor: ink(0.10),
    ...(Platform.OS === 'android' ? { elevation: 10 } : {}),
    ...(Platform.OS === 'web' ? ({ backdropFilter: 'blur(20px) saturate(1.4)', boxShadow: '0 8px 24px rgba(0,0,0,0.5)' } as object) : {}),
    ...(Platform.OS === 'ios' ? { shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } } : {}),
  },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  highlight: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: (HEIGHT - PADDING * 2) / 2,
    backgroundColor: ink(0.12),
  },
  tab: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 44 },
  iconBox: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  phonePhoto: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  photoOn: { borderColor: Brand.saffron },
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: Brand.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: Brand.onSaffron, fontSize: 11, fontWeight: '800' },
}));
