import { Pressable, StyleSheet, Text } from 'react-native';

import { Brand } from '@/constants/brand';

/** A wide, quiet button (grey, like Edit profile). The saffron Button is for the main action of a screen. */
export function PressableLabel({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.button}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 48, borderRadius: 12, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  text: { color: Brand.white, fontSize: 16, fontWeight: '600' },
});
