import { BlurView } from 'expo-blur';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Modal, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/pressable';
import { Brand } from '@/constants/brand';

export type Rect = { x: number; y: number; width: number; height: number };

const GAP = 10;
const EDGE = 12;
const PANEL_WIDTH = 300;

/**
 * The hold menu: the message you held floats forward where it was, everything else is dimmed and blurred,
 * the reactions sit above it and the actions below. If there isn't room, the whole stack slides to fit.
 * Without a position (an older call path) it simply centres the panels.
 */
export function LiftedMenu({ rect, mine, bubble, reactions, children, onClose }: {
  rect?: Rect;
  mine: boolean;
  bubble: ReactNode;
  reactions?: ReactNode;
  children: ReactNode;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [above, setAbove] = useState(0);
  const [stack, setStack] = useState(0);
  const lift = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.spring(lift, { toValue: 1.035, useNativeDriver: true, friction: 7, tension: 140 }).start();
  }, [lift]);

  const panel = Math.min(PANEL_WIDTH, width - EDGE * 2);
  const side = rect
    ? mine
      ? { alignSelf: 'flex-end' as const, marginRight: Math.max(EDGE, width - (rect.x + rect.width)) }
      : { alignSelf: 'flex-start' as const, marginLeft: Math.max(EDGE, rect.x) }
    : { alignSelf: 'center' as const };
  // Where the stack starts: so the message stays where it was, unless the stack would run off the screen.
  const wanted = rect ? rect.y - above - (above ? GAP : 0) : 0;
  const top = rect ? Math.min(Math.max(wanted, insets.top + EDGE), height - insets.bottom - EDGE - stack) : 0;
  const ready = !rect || stack > 0;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <BlurView intensity={40} tint={Brand.scheme} blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
      <Pressable accessibilityLabel="Close menu" onPress={onClose} style={[StyleSheet.absoluteFill, styles.dim]} />
      <View
        pointerEvents="box-none"
        onLayout={(event) => setStack(event.nativeEvent.layout.height)}
        style={[rect ? styles.stack : styles.centered, rect ? { top, opacity: ready ? 1 : 0 } : null]}>
        {reactions ? (
          <View onLayout={(event) => setAbove(event.nativeEvent.layout.height)} style={[side, { width: panel, marginBottom: GAP }]}>
            {reactions}
          </View>
        ) : null}
        {rect ? (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.lifted, { marginLeft: rect.x, width: rect.width, maxHeight: Math.round(height * 0.4), transform: [{ scale: lift }] }]}>
            {bubble}
          </Animated.View>
        ) : null}
        <View style={[side, { width: panel, marginTop: GAP }]}>{children}</View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.45)' },
  stack: { position: 'absolute', left: 0, right: 0 },
  centered: { flex: 1, justifyContent: 'center', gap: GAP },
  lifted: { overflow: 'hidden', borderRadius: 16 },
});
