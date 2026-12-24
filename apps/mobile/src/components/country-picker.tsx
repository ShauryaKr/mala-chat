import { getCountryCallingCode, type CountryCode } from 'libphonenumber-js';
import { useMemo, useState } from 'react';
import { FlatList, Platform, StyleSheet, Text } from 'react-native';

import { Field, LinkButton } from '@/components/form';
import { GlassModal, GlassPanel } from '@/components/glass';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { matchCountries } from '@/lib/match-countries';

export const flag = (code: string) =>
  String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0)));

/** The country list with a search box on top. Used at sign-in and in Search. */
export function CountryPicker({ visible, onPick, onClose }: { visible: boolean; onPick: (country: CountryCode) => void; onClose: () => void }) {
  return (
    <GlassModal visible={visible} onClose={onClose}>
      {visible ? <Choices onPick={onPick} onClose={onClose} /> : null}
    </GlassModal>
  );
}

function Choices({ onPick, onClose }: { onPick: (country: CountryCode) => void; onClose: () => void }) {
  const [search, setSearch] = useState('');
  const matches = useMemo(() => matchCountries(search), [search]);
  return (
    <GlassPanel style={styles.sheet}>
      <Field
        value={search}
        onChangeText={setSearch}
        placeholder="Search country or code"
        accessibilityLabel="Search country"
        autoCorrect={false}
        autoCapitalize="none"
        // On a computer you can type straight away. On a phone the keyboard waits, so the list is seen first.
        autoFocus={Platform.OS === 'web'}
        returnKeyType="done"
        onSubmitEditing={() => {
          if (search.trim() && matches.length) onPick(matches[0][0]);
        }}
      />
      <FlatList
        key={search}
        keyboardDismissMode="on-drag"
        style={styles.list}
        data={matches}
        initialNumToRender={12}
        keyExtractor={([code]) => code}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text style={styles.none}>No country matches “{search.trim()}”.</Text>}
        renderItem={({ item: [code, name] }) => (
          <Pressable accessibilityRole="button" style={styles.item} onPress={() => onPick(code)}>
            <Text style={styles.name}>{flag(code)}  {name}</Text>
            <Text style={styles.dial}>+{getCountryCallingCode(code)}</Text>
          </Pressable>
        )}
      />
      <LinkButton label="Close" onPress={onClose} />
    </GlassPanel>
  );
}

const styles = themed(() => StyleSheet.create({
  sheet: { padding: 16, gap: 8, flexShrink: 1 },
  // A fixed height, so the box doesn't jump while the list gets shorter.
  list: { height: 360, flexShrink: 1 },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12 },
  name: { flex: 1, color: Brand.text, fontSize: 17 },
  dial: { color: Brand.gray, fontSize: 15 },
  none: { color: Brand.gray, fontSize: 15, paddingVertical: 16 },
}));
