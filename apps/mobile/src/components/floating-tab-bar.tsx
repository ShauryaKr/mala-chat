import Ionicons from '@expo/vector-icons/Ionicons';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Platform, StyleSheet, Text, useWindowDimensions, View, type PanResponderGestureState } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { Pressable } from '@/components/pressable';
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

/** How much the bubble grows while you slide it, and how much the icon inside it does. */
const LIFT = 0.42;
const ZOOM = 0.24;
const native = Platform.OS !== 'web';

function PhoneTabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { width: screen } = useWindowDimensions();
  const { profile } = useSession();
  const unread = useUnread();
  const [width, setWidth] = useState(0);

  const routes = state.routes.filter((route) => TABS[route.name]);
  const active = Math.max(0, routes.findIndex((route) => route.key === state.routes[state.index]?.key));
  // `width` is already the inside of the pill (the padding is outside it), so no padding is taken off again.
  const cell = width > 0 ? width / routes.length : 0;

  // `slide` is where the bubble belongs. `gap` is how far it still is from there: it starts under the page you are on
  // and catches up with a finger that went down somewhere else. `lift` is 0 at rest and 1 while you slide.
  const [slide] = useState(() => new Animated.Value(0));
  const [gap] = useState(() => new Animated.Value(0));
  const [lift] = useState(() => new Animated.Value(0));
  const [x] = useState(() => Animated.add(slide, gap));
  /** The icon under the finger while sliding. */
  const [over, setOver] = useState<number>();
  /** The glass look stays until the bubble has shrunk back. */
  const [lifted, setLifted] = useState(false);

  useEffect(() => {
    Animated.timing(slide, { toValue: active * cell, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [active, cell, slide]);

  const drag = {
    /** Where the bubble's left side goes for a finger at `pageX`. The bar is in the middle of the screen. */
    place: (pageX: number) => Math.min(width - cell, Math.max(0, pageX - (screen - width) / 2 - cell / 2)),
    nearest: (left: number) => (cell ? Math.round(left / cell) : active),
    start: (pageX: number) => {
      const left = drag.place(pageX);
      slide.stopAnimation();
      slide.setValue(left);
      gap.setValue(active * cell - left);
      Animated.timing(gap, { toValue: 0, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
      Animated.spring(lift, { toValue: 1, friction: 7, tension: 120, useNativeDriver: native }).start();
      setLifted(true);
      setOver(drag.nearest(left));
    },
    move: (pageX: number) => {
      const left = drag.place(pageX);
      slide.setValue(left);
      setOver(drag.nearest(left));
    },
    /** `pageX` is missing when something else took the touch away: then nothing opens. */
    end: (pageX?: number) => {
      const goal = pageX === undefined ? active : drag.nearest(drag.place(pageX));
      setOver(undefined);
      Animated.spring(slide, { toValue: goal * cell, friction: 8, tension: 90, useNativeDriver: native }).start();
      Animated.timing(lift, { toValue: 0, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start(({ finished }) => finished && setLifted(false));
      if (goal !== active && routes[goal]) navigateToTab(routes[goal].key);
    },
  };
  const latest = useRef(drag);
  useEffect(() => {
    latest.current = drag;
  });
  const [pan] = useState(() => {
    // A finger that moves takes over from the icon it went down on, so a slide is never also a tap.
    const sliding = (_: unknown, g: PanResponderGestureState) => Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy);
    return PanResponder.create({
      onMoveShouldSetPanResponder: sliding,
      onMoveShouldSetPanResponderCapture: sliding,
      onPanResponderGrant: (event) => latest.current.start(event.nativeEvent.pageX),
      onPanResponderMove: (_, g) => latest.current.move(g.moveX),
      onPanResponderRelease: (_, g) => latest.current.end(g.moveX),
      onPanResponderTerminate: () => latest.current.end(),
      onPanResponderTerminationRequest: () => false,
    });
  });

  // Missed calls count on Chats too, since Calls now sits inside it.
  const badges: Record<string, number> = { chats: unread.messages + unread.missedCalls, communities: unread.communities };
  const lit = over ?? active;
  const grow = lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + LIFT] });

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 12) }]}>
      <View style={styles.bar} {...pan.panHandlers}>
        {glass ? (
          <glass.GlassView glassEffectStyle="regular" colorScheme={Brand.scheme} style={styles.pill} />
        ) : (
          <View style={[styles.pill, styles.pillFlat]} />
        )}
        <View style={styles.row} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
          {cell > 0 ? (
            <Animated.View pointerEvents="none" testID="tab-bubble" style={[styles.highlight, { width: cell, transform: [{ translateX: x }, { scale: grow }] }]}>
              {lifted ? (
                <>
                  {glass ? <glass.GlassView glassEffectStyle="clear" colorScheme={Brand.scheme} style={styles.bubble} /> : null}
                  <View style={[styles.bubble, styles.rim]} />
                </>
              ) : null}
            </Animated.View>
          ) : null}
          {routes.map((route, index) => {
            const meta = TABS[route.name];
            const focused = index === active;
            const filled = index === lit;
            const color = filled ? Brand.accent : Brand.silver;
            const count = badges[route.name] ?? 0;
            // Grows as the bubble comes over it and shrinks as it leaves.
            const near = cell > 0 ? x.interpolate({ inputRange: [(index - 1) * cell, index * cell, (index + 1) * cell], outputRange: [0, ZOOM, 0], extrapolate: 'clamp' }) : 0;
            const zoom = Animated.add(1, Animated.multiply(lift, near));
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
                <Animated.View style={[styles.iconBox, { transform: [{ scale: zoom }] }]}>
                  {route.name === 'profile' && profile ? (
                    <View style={[styles.phonePhoto, filled && styles.photoOn]}>
                      <Avatar path={profile.avatar_path} name={profile.display_name} size={26} circle />
                    </View>
                  ) : route.name === 'reels' ? (
                    <ReelsIcon size={25} color={color} filled={filled} />
                  ) : (
                    <Ionicons name={filled ? meta.icon : (`${meta.icon}-outline` as keyof typeof Ionicons.glyphMap)} size={25} color={color} />
                  )}
                  {count > 0 ? (
                    <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      <Text style={styles.badgeText}>{badgeText(count)}</Text>
                    </View>
                  ) : null}
                </Animated.View>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  bar: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    height: HEIGHT,
    padding: PADDING,
    // On the website a slide along the bar must not scroll the page or select anything.
    ...(Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none' } as object) : {}),
  },
  pill: { ...StyleSheet.absoluteFill, borderRadius: HEIGHT / 2, overflow: 'hidden' },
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
  bubble: { ...StyleSheet.absoluteFill, borderRadius: (HEIGHT - PADDING * 2) / 2 },
  rim: { borderWidth: 1, borderColor: Brand.scheme === 'dark' ? 'rgba(255,255,255,0.30)' : 'rgba(255,255,255,0.90)', backgroundColor: ink(0.08) },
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
