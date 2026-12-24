import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, FlatList, Platform, RefreshControl, ScrollView, StyleSheet, View, type FlatListProps, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';

import { GlassRing } from '@/components/glass-ring';
import { pageScroll } from '@/components/page';
import { Brand } from '@/constants/brand';
import { SMOOTH } from '@/lib/lists';
import { arrive } from '@/lib/page-top';

const WEB = Platform.OS === 'web';
/** How far to pull before it refreshes, and the room the ring gets meanwhile. */
const PULL = 64;
const SHORTEST_MS = 650;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

type Extra = {
  /** Loads the page's content again. */
  onRefresh: () => unknown;
  /** Height of something floating over the top of the list, so the ring shows below it. */
  topSpace?: number;
  /** Gives the list itself, for moving it from outside. */
  onList?: (list: unknown) => void;
  /** The page has no side margins for the list to reach over. */
  flush?: boolean;
};
type Scroller = { scrollTo?: (to: { y: number; animated: boolean }) => void; scrollToOffset?: (to: { offset: number; animated: boolean }) => void; getScrollableNode?: () => unknown };

/** Pull down to refresh (with the glass ring), and being sent to the top by the menu. */
function usePull({ onRefresh, topSpace = 0, flush, onList }: Extra) {
  const [busy, setBusy] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [near] = useState(() => new Animated.Value(0));
  const list = useRef<Scroller | null>(null);
  const inner = useRef<ComponentRef<typeof View>>(null);
  const ring = useRef<ComponentRef<typeof View>>(null);
  const y = useRef(0);
  const running = useRef(false);
  const latest = useRef(onRefresh);
  useEffect(() => {
    latest.current = onRefresh;
  });

  /** Website: moves the list down by hand, as browsers have no pull to refresh for a list inside a page. */
  const place = useCallback((px: number, glide: boolean) => {
    if (!WEB) return;
    const box = inner.current as unknown as HTMLElement | null;
    const mark = ring.current as unknown as HTMLElement | null;
    if (box) {
      box.style.transition = glide ? 'transform 240ms cubic-bezier(0.2, 0.8, 0.3, 1)' : 'none';
      box.style.transform = px ? `translateY(${px}px)` : '';
    }
    if (mark) {
      mark.style.transition = glide ? 'opacity 200ms, transform 240ms' : 'none';
      mark.style.opacity = String(Math.min(1, px / PULL));
      mark.style.transform = `scale(${0.6 + 0.4 * Math.min(1, px / PULL)})`;
    }
  }, []);

  const refresh = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await Promise.all([latest.current(), wait(SHORTEST_MS)]);
    } catch {
      // The page itself shows what went wrong.
    }
    running.current = false;
    setBusy(false);
    setPulling(false);
  }, []);

  useEffect(() => {
    place(busy ? PULL : 0, true);
  }, [busy, place]);

  useFocusEffect(
    useCallback(
      () =>
        arrive({
          toTop: () => {
            if (y.current <= 4) return false;
            list.current?.scrollToOffset?.({ offset: 0, animated: true });
            if (!list.current?.scrollToOffset) list.current?.scrollTo?.({ y: 0, animated: true });
            return true;
          },
          refresh,
        }),
      [refresh],
    ),
  );

  // Website on a touch screen.
  useEffect(() => {
    const box = inner.current as unknown as HTMLElement | null;
    if (!WEB || !box) return;
    let from: { x: number; y: number } | undefined;
    let px = 0;
    const start = (event: TouchEvent) => {
      px = 0;
      const node = list.current?.getScrollableNode?.() as HTMLElement | undefined;
      from = event.touches.length === 1 && !running.current && (node?.scrollTop ?? y.current) <= 0 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : undefined;
    };
    const move = (event: TouchEvent) => {
      if (!from) return;
      const dx = event.touches[0].clientX - from.x;
      const dy = event.touches[0].clientY - from.y;
      if (!px && (Math.abs(dx) > Math.abs(dy) || dy < 0)) {
        if (Math.abs(dx) > 6 || dy < -6) from = undefined;
        return;
      }
      if (dy < 6) return;
      if (event.cancelable) event.preventDefault();
      if (!px) setPulling(true);
      px = Math.max(1, Math.min(120, (dy - 6) * 0.5));
      place(px, false);
    };
    const end = () => {
      if (!px) return;
      if (px >= PULL * 0.8) refresh();
      else {
        place(0, true);
        setPulling(false);
      }
      px = 0;
      from = undefined;
    };
    box.addEventListener('touchstart', start, { passive: true });
    box.addEventListener('touchmove', move, { passive: false });
    box.addEventListener('touchend', end);
    box.addEventListener('touchcancel', end);
    return () => {
      box.removeEventListener('touchstart', start);
      box.removeEventListener('touchmove', move);
      box.removeEventListener('touchend', end);
      box.removeEventListener('touchcancel', end);
    };
  }, [place, refresh]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const now = event.nativeEvent.contentOffset.y;
      // iPhone: the ring grows in the gap while the finger pulls.
      if (Platform.OS === 'ios' && (now < 0 || y.current < 0)) near.setValue(Math.min(1, Math.max(0, -now / PULL)));
      y.current = now;
    },
    [near],
  );
  const setList = useCallback((node: unknown) => {
    list.current = node as Scroller | null;
    onList?.(node);
  }, [onList]);
  const control = WEB ? undefined : (
    <RefreshControl
      refreshing={busy}
      onRefresh={refresh}
      progressViewOffset={topSpace}
      // iPhone shows our own ring instead of the system's spinner.
      tintColor={Platform.OS === 'ios' ? 'transparent' : undefined}
      colors={[Brand.saffron]}
      progressBackgroundColor={Brand.raised}
    />
  );
  const frame = (children: ReactNode) => (
    <View style={[styles.frame, !flush && pageScroll.list]}>
      <View ref={inner} style={styles.inner}>{children}</View>
      {WEB && (busy || pulling) ? (
        <View ref={ring} pointerEvents="none" style={[styles.ring, { top: topSpace + 12 }]}><GlassRing size={40} /></View>
      ) : null}
      {Platform.OS === 'ios' ? (
        <Animated.View pointerEvents="none" style={[styles.ring, { top: topSpace + 12, opacity: busy ? 1 : near, transform: [{ scale: busy ? 1 : near.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] }]}>
          <GlassRing size={40} />
        </Animated.View>
      ) : null}
    </View>
  );
  return { setList, onScroll, control, frame };
}

const COMMON = { keyboardDismissMode: 'on-drag', keyboardShouldPersistTaps: 'handled', scrollEventThrottle: 16 } as const;

type OnScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
const useBoth = (own: OnScroll, page: OnScroll | null | undefined) =>
  useMemo<OnScroll>(
    () => (event) => {
      own(event);
      page?.(event);
    },
    [own, page],
  );

/** The main scrolling area of a page. */
export function PageScroll({ onRefresh, topSpace, onScroll, children, ...rest }: ScrollViewProps & Extra) {
  const pull = usePull({ onRefresh, topSpace });
  const both = useBoth(pull.onScroll, onScroll);
  return pull.frame(
    <ScrollView {...COMMON} {...rest} ref={pull.setList} onScroll={both} refreshControl={pull.control}>
      {children}
    </ScrollView>,
  );
}

/** The main list of a page. */
export function PageList<T>({ onRefresh, topSpace, flush, onList, onScroll, ...rest }: Omit<FlatListProps<T>, 'onRefresh' | 'refreshing'> & Extra) {
  const pull = usePull({ onRefresh, topSpace, flush, onList });
  const both = useBoth(pull.onScroll, onScroll);
  return pull.frame(<FlatList<T> {...SMOOTH} {...COMMON} {...rest} ref={pull.setList} onScroll={both} refreshControl={pull.control} />);
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  inner: { flex: 1 },
  ring: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
