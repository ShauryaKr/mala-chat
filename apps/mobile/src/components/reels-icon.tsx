import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';

import { Brand } from '@/constants/brand';

/**
 * The Reels icon: an upright rounded rectangle with a play button. `size` matches the Ionicons beside it, and `filled`
 * is the look for the page you are on. Drawn with plain views, so it needs no new native module.
 */
export function ReelsIcon({ size, color, filled }: { size: number; color: string; filled?: boolean }) {
  const height = Math.round(size * 0.92);
  const width = Math.round(size * 0.72);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width,
          height,
          borderRadius: size * 0.2,
          borderWidth: Math.max(1.5, size * 0.072),
          borderColor: color,
          backgroundColor: filled ? color : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        {/* The triangle's weight sits to the left, so it is nudged right to look centred. */}
        <Ionicons name="play" size={size * 0.4} color={filled ? Brand.base : color} style={{ marginLeft: size * 0.04 }} />
      </View>
    </View>
  );
}
