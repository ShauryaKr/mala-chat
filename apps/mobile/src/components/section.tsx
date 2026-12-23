import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Brand, themed } from '@/constants/brand';

/** A titled box on the Settings screen. */
export function Section({ title, danger, children }: { title: string; danger?: boolean; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={[styles.title, danger && styles.danger]} accessibilityRole="header">{title.toUpperCase()}</Text>
      <View style={[styles.card, danger && styles.cardDanger]}>{children}</View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  section: { gap: 8 },
  title: { color: Brand.accent, fontSize: 12, fontWeight: '700', letterSpacing: 1, paddingHorizontal: 4 },
  danger: { color: Brand.danger },
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 16, gap: 12 },
  cardDanger: { borderWidth: 1, borderColor: Brand.dangerFill },
}));
