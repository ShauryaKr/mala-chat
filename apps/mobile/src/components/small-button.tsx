import { StyleSheet, Text } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';

/** A compact button for rows: saffron for the main action (Confirm, Follow back), grey for the quiet one. */
export function SmallButton({ label, onPress, quiet, disabled, accessibilityLabel }: {
  label: string;
  onPress: () => void;
  quiet?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, quiet ? styles.quiet : styles.main, disabled && styles.off, pressed && styles.pressed]}>
      <Text style={[styles.text, quiet ? styles.quietText : styles.mainText]}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  button: { minHeight: 40, minWidth: 88, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  main: { backgroundColor: Brand.saffron },
  quiet: { backgroundColor: Brand.raised },
  off: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
  text: { fontSize: 14, fontWeight: '700' },
  mainText: { color: Brand.onSaffron },
  quietText: { color: Brand.text },
}));
