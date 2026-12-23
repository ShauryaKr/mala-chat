import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand, themed } from '@/constants/brand';
import { BUBBLE } from '@/lib/bubble-layout';
import { badgeText } from '@/lib/unread';

export type Drag = { onStart: () => void; onMove: (dx: number, dy: number) => void; onEnd: (dx: number, dy: number) => void };

/**
 * One floating glass ball with a photo inside. It is dragged by moving and opened by tapping. The parent owns where it
 * is: `at` is its place, `pull` is how far the finger has moved it (zero when it isn't the one being dragged).
 */
export function ChatBubble({ at, pull, front, label, name, face, unread, count, still, quiet, onPress, onClose, drag }: {
  at: Animated.ValueXY;
  pull?: Animated.ValueXY;
  /** Drawn above the others. */
  front: number;
  label: string;
  name: string;
  face: ReactNode;
  unread: number;
  /** How many chats are in the pile, on its top bubble. */
  count?: number;
  /** Lies under another bubble of its pile: only to be seen. */
  still?: boolean;
  /** Shows the close button only under the mouse (website on a computer). */
  quiet: boolean;
  onPress: () => void;
  onClose: () => void;
  drag: Drag;
}) {
  const [over, setOver] = useState(false);
  const latest = useRef(drag);
  useEffect(() => {
    latest.current = drag;
  });
  // A drag must not count as a tap when the finger or mouse is let go.
  const moved = useRef(0);
  const [pan] = useState(() => {
    // Measured from where the finger first touched, so the bubble stays exactly under it.
    const from = { x: 0, y: 0 };
    const far = (g: { dx: number; dy: number }) => Math.abs(g.dx) + Math.abs(g.dy) > 6;
    const end = (_: unknown, g: { moveX: number; moveY: number }) => {
      moved.current = Date.now();
      latest.current.onEnd(g.moveX ? g.moveX - from.x : 0, g.moveX ? g.moveY - from.y : 0);
    };
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: (event) => {
        from.x = event.nativeEvent.pageX;
        from.y = event.nativeEvent.pageY;
        return false;
      },
      onMoveShouldSetPanResponder: (_, g) => far(g),
      onMoveShouldSetPanResponderCapture: (_, g) => far(g),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => latest.current.onStart(),
      onPanResponderMove: (_, g) => latest.current.onMove(g.moveX - from.x, g.moveY - from.y),
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  });
  // On the website a quick flick leaves the bubble before the drag is noticed, so there the pointer is followed across
  // the whole window from the moment it goes down.
  const [stop] = useState(() => ({ now: () => {} }));
  useEffect(() => () => stop.now(), [stop]);
  const webDrag = {
    onPointerDown: (event: { clientX: number; clientY: number; button?: number }) => {
      if (event.button) return;
      const from = { x: event.clientX, y: event.clientY };
      let going = false;
      const move = (e: PointerEvent) => {
        const dx = e.clientX - from.x;
        const dy = e.clientY - from.y;
        if (!going && Math.abs(dx) + Math.abs(dy) > 6) {
          going = true;
          latest.current.onStart();
        }
        if (going) latest.current.onMove(dx, dy);
      };
      const up = (e: PointerEvent) => {
        stop.now();
        if (!going) return;
        moved.current = Date.now();
        latest.current.onEnd(e.clientX - from.x, e.clientY - from.y);
      };
      stop.now = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        stop.now = () => {};
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    },
  };
  const x = pull ? Animated.add(at.x, pull.x) : at.x;
  const y = pull ? Animated.add(at.y, pull.y) : at.y;
  return (
    <Animated.View
      pointerEvents={still ? 'none' : 'box-none'}
      style={[styles.place, { zIndex: front, transform: [{ translateX: x }, { translateY: y }, { scale: pull ? 1.08 : 1 }] }]}
      {...((Platform.OS === 'web' ? webDrag : pan.panHandlers) as object)}
      {...({ onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false) } as object)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => {
          if (Date.now() - moved.current > 250) onPress();
        }}
        style={styles.ball}>
        <View style={styles.inside}>
          <BlurView intensity={35} tint={Brand.scheme} blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
          <View pointerEvents="none" style={styles.face}>{face}</View>
          {/* Light from above, shade below and a bright spot: this is what makes it look like a ball of glass. */}
          <View pointerEvents="none" style={styles.gloss} />
          <View pointerEvents="none" style={styles.shine} />
        </View>
      </Pressable>
      {unread > 0 ? <View pointerEvents="none" style={styles.unread}><Text style={styles.unreadText}>{badgeText(unread)}</Text></View> : null}
      {count ? <View pointerEvents="none" style={styles.count}><Text style={styles.countText}>{count}</Text></View> : null}
      {!count && !still && !pull && (!quiet || over) ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Close mini chat with ${name}`} hitSlop={6} onPress={onClose} style={styles.shut}>
          <Ionicons name="close" size={13} color={Brand.text} />
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const RIM = 5;
const styles = themed(() => {
  const dark = Brand.scheme === 'dark';
  const glow = 'radial-gradient(circle at 32% 20%, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0.12) 26%, rgba(255,255,255,0) 48%)';
  return StyleSheet.create({
    place: { position: 'absolute', left: 0, top: 0, width: BUBBLE, height: BUBBLE, ...(Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as object) : {}) },
    ball: { width: BUBBLE, height: BUBBLE, borderRadius: BUBBLE / 2, boxShadow: '0 10px 22px rgba(0,0,0,0.45), 0 3px 6px rgba(0,0,0,0.30)' },
    inside: {
      flex: 1,
      borderRadius: BUBBLE / 2,
      overflow: 'hidden',
      backgroundColor: dark ? 'rgba(255,255,255,0.20)' : 'rgba(255,255,255,0.55)',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.55)',
    },
    face: { position: 'absolute', left: RIM - 1, top: RIM - 1, opacity: 0.94 },
    gloss: {
      ...StyleSheet.absoluteFill,
      borderRadius: BUBBLE / 2,
      boxShadow: 'inset 0 7px 10px rgba(255,255,255,0.45), inset 0 -10px 14px rgba(0,0,0,0.38), inset 0 0 0 1px rgba(255,255,255,0.18)',
      ...((Platform.OS === 'web' ? { backgroundImage: glow } : { experimental_backgroundImage: glow }) as object),
    },
    shine: { position: 'absolute', left: BUBBLE * 0.24, top: 5, width: BUBBLE * 0.36, height: BUBBLE * 0.15, borderRadius: BUBBLE, backgroundColor: 'rgba(255,255,255,0.42)', transform: [{ rotate: '-16deg' }] },
    unread: { position: 'absolute', top: -3, left: -3, minWidth: 21, height: 21, borderRadius: 11, paddingHorizontal: 5, backgroundColor: Brand.green, alignItems: 'center', justifyContent: 'center' },
    unreadText: { color: Brand.onSaffron, fontSize: 12, fontWeight: '800' },
    count: { position: 'absolute', bottom: -3, right: -3, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
    countText: { color: Brand.onSaffron, fontSize: 12, fontWeight: '800' },
    shut: { position: 'absolute', top: -4, right: -4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? 'rgba(48,48,54,0.96)' : '#FFFFFF', borderWidth: 1, borderColor: 'rgba(140,140,150,0.45)' },
  });
});
