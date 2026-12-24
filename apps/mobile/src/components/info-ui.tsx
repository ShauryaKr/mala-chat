import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** A rounded box that holds a few rows, like the chat info screens in other chat apps. */
export function InfoCard({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <View style={styles.wrap}>
      {title ? <Text style={styles.heading} accessibilityRole="header">{title}</Text> : null}
      <View style={styles.card}>{children}</View>
    </View>
  );
}

/** One row inside an InfoCard: icon, label, an optional value on the right and a chevron. */
export function InfoRow({ icon, label, value, onPress, danger, last, sub }: {
  icon: IconName;
  label: string;
  value?: string;
  sub?: string;
  onPress: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label} style={[styles.row, !last && styles.line]} onPress={onPress}>
      <Ionicons name={icon} size={24} color={danger ? Brand.danger : Brand.text} />
      <View style={styles.words}>
        <Text style={[styles.label, danger && { color: Brand.danger }]}>{label}</Text>
        {sub ? <Text style={styles.sub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {value ? <Text style={styles.value}>{value}</Text> : null}
      {danger ? null : <Ionicons name="chevron-forward" size={18} color={Brand.gray} />}
    </Pressable>
  );
}

/** The round icon buttons at the top of the info page, with a small label under each. */
export function RoundAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} style={styles.action} onPress={onPress}>
      <View style={styles.circle}><Ionicons name={icon} size={24} color={Brand.text} /></View>
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: 8 },
  heading: { color: Brand.text, fontSize: 17, fontWeight: '700', paddingHorizontal: 4 },
  card: { backgroundColor: Brand.surface, borderRadius: 18, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingVertical: 8 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Brand.raised },
  words: { flex: 1, gap: 2 },
  label: { color: Brand.text, fontSize: 16 },
  sub: { color: Brand.gray, fontSize: 13 },
  value: { color: Brand.gray, fontSize: 15 },
  action: { flex: 1, alignItems: 'center', gap: 6 },
  circle: { width: 60, height: 60, borderRadius: 30, backgroundColor: Brand.surface, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: Brand.text, fontSize: 13 },
}));
