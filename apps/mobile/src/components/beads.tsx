import { View } from 'react-native';

import { Brand } from '@/constants/brand';

/** A little string of beads: the Mala.chat mark. */
export const Beads = ({ gap = 6, scale = 1 }: { gap?: number; scale?: number }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {[5, 7, 10, 7, 5].map((size, index) => (
      <View key={index} style={{ width: size * scale, height: size * scale, borderRadius: size, backgroundColor: Brand.saffron, opacity: 1 - Math.abs(index - 2) * 0.2 }} />
    ))}
  </View>
);
