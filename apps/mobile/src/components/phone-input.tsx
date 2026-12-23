import { getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Field, LinkButton } from '@/components/form';
import { GlassModal, GlassPanel } from '@/components/glass';
import { Brand, themed } from '@/constants/brand';
import { Countries } from '@/constants/countries';

const flag = (code: string) =>
  String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0)));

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
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase().replace(/^\+/, '');
  const matches = Countries.filter(
    ([code, name]) => name.toLowerCase().includes(query) || getCountryCallingCode(code).startsWith(query),
  );

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Country code"
        onPress={() => {
          setSearch('');
          setOpen(true);
        }}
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

      <GlassModal visible={open} onClose={() => setOpen(false)}>
        <GlassPanel style={styles.sheet}>
          <Field value={search} onChangeText={setSearch} placeholder="Search country or code" accessibilityLabel="Search country" />
          <FlatList keyboardDismissMode="on-drag"
            style={styles.list}
            data={matches}
            keyExtractor={([code]) => code}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item: [code, name] }) => (
              <Pressable
                accessibilityRole="button"
                style={styles.item}
                onPress={() => {
                  onCountry(code);
                  setOpen(false);
                }}>
                <Text style={[styles.text, styles.flex]}>{flag(code)}  {name}</Text>
                <Text style={styles.dial}>+{getCountryCallingCode(code)}</Text>
              </Pressable>
            )}
          />
          <LinkButton label="Close" onPress={() => setOpen(false)} />
        </GlassPanel>
      </GlassModal>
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
  dial: { color: Brand.gray, fontSize: 15 },
  sheet: { padding: 16, gap: 8 },
  list: { maxHeight: 360 },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12 },
}));
