import { getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CountryPicker, flag } from '@/components/country-picker';
import { Field } from '@/components/form';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';

/**
 * Full international number (for example +919876543210), or null if it can't be a phone number.
 * Only the length is checked (not whether the area code is assigned), so test numbers work too.
 * The SMS provider rejects numbers that don't really exist.
 */
export function toPhone(number: string, country: CountryCode) {
  const parsed = parsePhoneNumberFromString(number, country);
  return parsed?.isPossible() ? parsed.number : null;
}

export function PhoneInput({ country, number, onCountry, onNumber }: {
  country: CountryCode;
  number: string;
  onCountry: (country: CountryCode) => void;
  onNumber: (number: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Country code"
        onPress={() => setOpen(true)}
        style={styles.code}>
        <Text style={styles.text}>{flag(country)} +{getCountryCallingCode(country)}</Text>
      </Pressable>
      <View style={styles.flex}>
        <Field
          value={number}
          onChangeText={(text) => onNumber(text.replace(/\D/g, '').slice(0, 15))}
          placeholder="Mobile number"
          keyboardType="phone-pad"
          autoComplete="tel"
          accessibilityLabel="Mobile number"
        />
      </View>

      <CountryPicker visible={open} onClose={() => setOpen(false)} onPick={(code) => { onCountry(code); setOpen(false); }} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  code: {
    backgroundColor: Brand.surface,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 52,
    justifyContent: 'center',
  },
  text: { color: Brand.text, fontSize: 17 },
}));
