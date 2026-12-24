import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, Languages, type LanguageCode, themed } from '@/constants/brand';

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

const styles = themed(() => StyleSheet.create({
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
  text: { color: Brand.text, fontSize: 15 },
}));
