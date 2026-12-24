import { router, type Href } from 'expo-router';
import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { besideOf, FAR, FAST } from '@/lib/swipes';

/** Something under the finger that scrolls or is dragged sideways itself: photos of a post, stories, the map, a text box. */
function takesSideways(from: Element | null, until: Element) {
  for (let node = from; node && node !== until; node = node.parentElement) {
    if (node.matches('input, textarea, .leaflet-container')) return true;
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/** Website on a touch screen: swiping sideways on a main page goes to the page beside it. See tab-swipe.tsx for phones. */
export function TabSwipe({ page, children }: { page: string; children: ReactNode }) {
  const box = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    const element = box.current as unknown as HTMLElement | null;
    if (!element) return;
    let from: { x: number; y: number; at: number } | undefined;
    let dx = 0;
    const lean = (px: number, glide: boolean) => {
      element.style.transition = glide ? 'transform 220ms cubic-bezier(0.2, 0.8, 0.3, 1)' : 'none';
      element.style.transform = px ? `translateX(${px}px)` : '';
    };
    const start = (event: TouchEvent) => {
      dx = 0;
      const { clientX: x, clientY: y } = event.touches[0];
      // The very edges belong to the browser's own back and forward.
      const edge = x < 24 || x > window.innerWidth - 24;
      from = event.touches.length === 1 && !edge && !takesSideways(event.target as Element, element) ? { x, y, at: event.timeStamp } : undefined;
    };
    const move = (event: TouchEvent) => {
      if (!from) return;
      const x = event.touches[0].clientX - from.x;
      const y = event.touches[0].clientY - from.y;
      if (!dx) {
        if (Math.abs(y) > 14 && Math.abs(y) > Math.abs(x)) from = undefined;
        if (Math.abs(x) < 22 || Math.abs(x) < Math.abs(y) * 1.5) return;
      }
      if (event.cancelable) event.preventDefault();
      dx = x;
      lean(x * (besideOf(page, x < 0 ? 1 : -1) ? 0.28 : 0.08), false);
    };
    const end = (event: TouchEvent) => {
      if (!from || !dx) return;
      const speed = (Math.abs(dx) / Math.max(1, event.timeStamp - from.at)) * 1000;
      const to = event.type === 'touchend' && (Math.abs(dx) > FAR || (speed > FAST && Math.abs(dx) > 30)) ? besideOf(page, dx < 0 ? 1 : -1) : undefined;
      from = undefined;
      lean(0, true);
      if (to === '/new-post') router.push(to);
      else if (to) router.navigate(to as Href);
    };
    element.addEventListener('touchstart', start, { passive: true });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    return () => {
      element.removeEventListener('touchstart', start);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
    };
  }, [page]);
  return <View ref={box} testID="tab-swipe" style={styles.fill}>{children}</View>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
