import { StyleSheet, Text, View } from 'react-native';

import { Brand, ink, themed } from '@/constants/brand';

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
  count: { minWidth: 40, height: 28, borderRadius: 14, paddingHorizontal: 10, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  countText: { color: Brand.onPhoto, fontSize: 13, fontWeight: '700' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, minHeight: 7 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: ink(0.25) },
  dotOnPhoto: { backgroundColor: 'rgba(255,255,255,0.35)' },
  dotOn: { backgroundColor: Brand.saffron },
}));
