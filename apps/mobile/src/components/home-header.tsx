import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { Beads } from '@/components/beads';
import { Pressable } from '@/components/pressable';
import { Brand, ink, themed } from '@/constants/brand';
import { WORDMARK } from '@/constants/wordmark';
import { badgeText } from '@/lib/unread';

export const HEADER_TALL = 58;
const HEADER_SMALL = 28;

/**
 * Home's glass header: + on the left, the name in the middle, the bell on the right. Once the page is scrolled (`small`)
 * they fade away and a thin strip with only the bead logo stays. Everything returns at the very top.
 */
export function HomeHeader({ small, news }: { small: boolean; news: number }) {
  const [shrink] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(shrink, { toValue: small ? 1 : 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [small, shrink]);
  const away = shrink.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0, 0] });
  const part = { opacity: away, transform: [{ scale: shrink.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }) }] };
  const hidden = { pointerEvents: small ? 'none' : 'auto', accessibilityElementsHidden: small, importantForAccessibility: small ? 'no-hide-descendants' : 'auto', 'aria-hidden': small } as const;
  return (
    <Animated.View
      style={[styles.bar, { height: shrink.interpolate({ inputRange: [0, 1], outputRange: [HEADER_TALL, HEADER_SMALL] }), borderRadius: shrink.interpolate({ inputRange: [0, 1], outputRange: [24, 14] }) }]}>
      <BlurView intensity={45} tint={Brand.scheme} blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
      <View style={styles.middle} pointerEvents="none">
        <Animated.View {...hidden} style={[part, { transform: [...part.transform, { translateY: shrink.interpolate({ inputRange: [0, 1], outputRange: [0, -18] }) }] }]}>
          <Text style={styles.name} accessibilityRole="header" accessibilityLabel="Mala.chat">Mala.chat</Text>
        </Animated.View>
      </View>
      <Animated.View style={[styles.middle, { opacity: shrink.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 0, 1] }), transform: [{ translateY: shrink.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]} pointerEvents="none">
        <Beads gap={8} />
      </Animated.View>
      <Animated.View {...hidden} style={[styles.left, part]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Create" style={[styles.icon, styles.create]} onPress={() => router.push('/new-post')}>
          <Ionicons name="add" size={26} color={Brand.onSaffron} />
        </Pressable>
      </Animated.View>
      <Animated.View {...hidden} style={[styles.right, part]}>
        <Pressable accessibilityRole="button" accessibilityLabel={news > 0 ? `Notifications, ${news} new` : 'Notifications'} style={[styles.icon, styles.bell]} onPress={() => router.push('/notifications')}>
          <Ionicons name="notifications-outline" size={24} color={Brand.text} />
          {news > 0 ? <View style={styles.badge}><Text style={styles.badgeText}>{badgeText(news)}</Text></View> : null}
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

const styles = themed(() => StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: -8, right: -8, overflow: 'hidden', backgroundColor: Brand.bar, borderWidth: 1, borderColor: ink(0.1) },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  name: { color: Brand.accent, fontFamily: WORDMARK, fontSize: 28, lineHeight: 50, paddingHorizontal: 6 },
  left: { position: 'absolute', left: 8, top: 6 },
  right: { position: 'absolute', right: 8, top: 6 },
  icon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  create: { backgroundColor: Brand.saffron },
  bell: { backgroundColor: ink(0.1) },
  badge: { position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: Brand.onSaffron, fontSize: 11, fontWeight: '800' },
}));
