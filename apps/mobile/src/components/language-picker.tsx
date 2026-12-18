import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand, Languages, type LanguageCode } from '@/constants/brand';

export function LanguagePicker({ value, onChange }: {
  value: LanguageCode;
  onChange: (code: LanguageCode) => void;
}) {
  return (
    <View style={styles.grid} accessibilityRole="radiogroup">
      {Languages.map(({ code, label }) => (
        <Pressable
          key={code}
          accessibilityRole="radio"
          accessibilityState={{ checked: value === code }}
          aria-checked={value === code}
          onPress={() => onChange(code)}
          style={[styles.chip, value === code && styles.chosen]}>
          <Text style={styles.text}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Brand.surface,
    backgroundColor: Brand.surface,
  },
  chosen: { borderColor: Brand.saffron },
  text: { color: Brand.white, fontSize: 15 },
});
