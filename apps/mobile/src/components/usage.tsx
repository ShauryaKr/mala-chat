import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import type { Usage } from '@/lib/translation';

export function UsageBar({ usage, onReset }: { usage?: Usage; onReset: () => void }) {
  if (!usage) return null;
  const left = Math.max(usage.limit - usage.used, 0);
  return (
    <View style={styles.row}>
      <Text style={[styles.text, left === 0 && styles.empty]}>
        {left === 0
          ? 'Daily translation limit reached. It resets at midnight UTC.'
          : `${left} of ${usage.limit} translations left today`}
      </Text>
      {left === 0 && usage.can_reset ? (
        <Pressable accessibilityRole="button" style={styles.tap} onPress={onReset}>
          <Text style={styles.reset}>Reset (test)</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  text: { flex: 1, color: Brand.gray, fontSize: 13 },
  empty: { color: Brand.warning },
  tap: { minHeight: 44, justifyContent: 'center' },
  reset: { color: Brand.text, fontSize: 13, fontWeight: '600' },
}));
