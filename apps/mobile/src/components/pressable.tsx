import { useCallback, useRef, useState, type ComponentRef, type Ref } from 'react';
import { Animated, Platform, Pressable as Plain, StyleSheet, type GestureResponderEvent, type PressableProps, type View, type ViewStyle } from 'react-native';

type Node = ComponentRef<typeof View>;
type Props = PressableProps & { ref?: Ref<Node> };

/** How much bigger something gets while a finger is on it: about 8 points in all, so a small icon grows a lot and a wide row a little. */
const GROWS_BY = 8;
const MOST = 0.16;
/** Bigger than this in both directions (a photo, the dark area behind a menu) isn't a button: it stays as it is. */
const TOO_BIG = 220;
export const growth = (width: number, height: number, by = GROWS_BY, most = MOST) => (!width || (width > TOO_BIG && height > TOO_BIG) ? 1 : 1 + Math.min(most, by / width));

const Growing = Animated.createAnimatedComponent(Plain);

function GrowingPressable({ style, onPressIn, onPressOut, ref, ...rest }: Props) {
  const [scale] = useState(() => new Animated.Value(1));
  const [pressed, setPressed] = useState(false);
  const node = useRef<Node | null>(null);
  const changes = typeof style === 'function';
  const setRef = useCallback(
    (found: Node | null) => {
      node.current = found;
      if (typeof ref === 'function') return ref(found);
      if (ref) ref.current = found;
    },
    [ref],
  );
  const go = (toValue: number) => Animated.spring(scale, { toValue, friction: 6, tension: 220, useNativeDriver: true }).start();
  const down = (event: GestureResponderEvent) => {
    if (changes) setPressed(true);
    node.current?.measure?.((_x, _y, width, height) => go(growth(width, height)));
    onPressIn?.(event);
  };
  const up = (event: GestureResponderEvent) => {
    if (changes) setPressed(false);
    go(1);
    onPressOut?.(event);
  };
  const look = changes ? style({ pressed, hovered: false } as Parameters<typeof style>[0]) : style;
  const own = StyleSheet.flatten(look)?.transform;
  return (
    <Growing
      {...rest}
      ref={setRef}
      onPressIn={down}
      onPressOut={up}
      style={[look, { transform: [...(Array.isArray(own) ? own : []), { scale }] as unknown as ViewStyle['transform'] }]}
    />
  );
}

/**
 * React Native's Pressable, except that it is magnified a little while it is pressed. Use this one for everything you
 * tap. On the website the same is done for every button at once, also when the mouse is over it (lib/web-press.ts).
 */
export const Pressable = Platform.OS === 'web' ? Plain : GrowingPressable;
