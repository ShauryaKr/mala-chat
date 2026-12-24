import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Animated, StyleSheet } from 'react-native';

import { besideOf, FAR, FAST, releaseSwipe, swipeHeld } from '@/lib/swipes';

type Gestures = typeof import('react-native-gesture-handler');
function loadGestures(): Gestures | undefined {
  try {
    return require('react-native-gesture-handler') as Gestures;
  } catch {
    // An app build without it: the bar still works.
    return undefined;
  }
}
const gestures = loadGestures();

/**
 * Swiping sideways on a main page goes to the page beside it. The phone's own gesture system decides who gets a finger:
 * something that scrolls sideways (the photos of a post, the stories) starts first and keeps it, and so does scrolling
 * up and down.
 */
export function TabSwipe({ page, children }: { page: string; children: ReactNode }) {
  return gestures ? <Swipe kit={gestures} page={page}>{children}</Swipe> : children;
}

function Swipe({ kit, page, children }: { kit: Gestures; page: string; children: ReactNode }) {
  const [shift] = useState(() => new Animated.Value(0));
  const pan = kit.usePanGesture({
    disableReanimated: true,
    runOnJS: true,
    maxPointers: 1,
    activeOffsetX: [-22, 22],
    failOffsetY: [-14, 14],
    // The page leans a little after the finger, so you feel that it can move.
    onUpdate: (event) => {
      if (swipeHeld()) return;
      const open = besideOf(page, event.translationX < 0 ? 1 : -1);
      shift.setValue(event.translationX * (open ? 0.28 : 0.08));
    },
    onDeactivate: (event) => {
      const { translationX: x, velocityX: speed } = event;
      const far = Math.abs(x) > FAR || (Math.abs(speed) > FAST && Math.sign(speed) === Math.sign(x) && Math.abs(x) > 30);
      const to = far && !event.canceled && !swipeHeld() ? besideOf(page, x < 0 ? 1 : -1) : undefined;
      Animated.spring(shift, { toValue: 0, friction: 9, tension: 90, useNativeDriver: true }).start();
      if (to === '/new-post') router.push(to);
      else if (to) router.navigate(to as Href);
    },
    // Runs last, however the touch ended.
    onFinalize: releaseSwipe,
  });
  return (
    <kit.GestureHandlerRootView style={styles.fill}>
      <kit.GestureDetector gesture={pan}>
        <Animated.View collapsable={false} style={[styles.fill, { transform: [{ translateX: shift }] }]}>{children}</Animated.View>
      </kit.GestureDetector>
    </kit.GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
