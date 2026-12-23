import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { Brand, ink, themed } from '@/constants/brand';
import { useDesktop } from '@/lib/layout';

type Picture = { tint: string; label: string };

/** The pictures of one post, side by side. Swipe sideways for the next; on a computer there are arrows too. */
export function PostPictures({ pictures, start = 0, name, onIndex, onOpen }: {
  pictures: Picture[];
  start?: number;
  name: string;
  onIndex: (index: number) => void;
  onOpen?: (index: number) => void;
}) {
  const desktop = useDesktop();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(start);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const go = useCallback((to: number, animated: boolean) => list.current?.scrollTo({ x: to * width, animated }), [width]);
  // Stay on the same picture when the size changes (and open on the one that was tapped).
  const at = useRef(start);
  useEffect(() => {
    if (width && at.current) go(at.current, false);
  }, [width, go]);
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const now = Math.min(pictures.length - 1, Math.max(0, Math.round(event.nativeEvent.contentOffset.x / width)));
    if (now === at.current) return;
    at.current = now;
    setIndex(now);
    onIndex(now);
  };
  return (
    <View style={StyleSheet.absoluteFill} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <ScrollView ref={list} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16} style={styles.flex} accessibilityLabel={`${pictures.length} pictures by ${name}`}>
        {width
          ? pictures.map((picture, i) => (
              <Pressable
                key={picture.label}
                accessibilityRole={onOpen ? 'button' : 'image'}
                accessibilityLabel={onOpen ? `Open picture ${i + 1} of ${pictures.length} by ${name} full screen` : `Picture ${i + 1} of ${pictures.length} by ${name}`}
                disabled={!onOpen}
                onPress={() => onOpen?.(i)}
                style={[styles.slide, { width, backgroundColor: picture.tint }]}>
                <Text style={styles.label}>{picture.label}</Text>
              </Pressable>
            ))
          : null}
      </ScrollView>
      {desktop && index > 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Previous picture" style={[styles.arrow, { left: 10 }]} onPress={() => go(index - 1, true)}>
          <Ionicons name="chevron-back" size={20} color={Brand.onPhoto} />
        </Pressable>
      ) : null}
      {desktop && index < pictures.length - 1 ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Next picture" style={[styles.arrow, { right: 10 }]} onPress={() => go(index + 1, true)}>
          <Ionicons name="chevron-forward" size={20} color={Brand.onPhoto} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** "1/4" */
export const PictureCount = ({ index, total }: { index: number; total: number }) => (
  <View pointerEvents="none" style={styles.count} accessibilityLabel={`Picture ${index + 1} of ${total}`}><Text style={styles.countText}>{index + 1}/{total}</Text></View>
);

export const PictureDots = ({ index, total, onPhoto }: { index: number; total: number; onPhoto?: boolean }) => (
  <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {Array.from({ length: total }, (_, i) => <View key={i} style={[styles.dot, onPhoto && styles.dotOnPhoto, i === index && styles.dotOn]} />)}
  </View>
);

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  slide: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  label: { color: '#C9C9CF', fontSize: 13, fontWeight: '600', textAlign: 'center', paddingHorizontal: 16 },
  arrow: { position: 'absolute', top: '50%', marginTop: -18, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  count: { minWidth: 40, height: 28, borderRadius: 14, paddingHorizontal: 10, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  countText: { color: Brand.onPhoto, fontSize: 13, fontWeight: '700' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, minHeight: 7 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: ink(0.25) },
  dotOnPhoto: { backgroundColor: 'rgba(255,255,255,0.35)' },
  dotOn: { backgroundColor: Brand.saffron },
}));
