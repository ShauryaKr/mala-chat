import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, ErrorText, Field, Screen } from '@/components/form';
import { Brand, Languages, type LanguageCode } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function Setup() {
  const { session, reloadProfile } = useSession();
  const [name, setName] = useState('');
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (!session) return;
    setBusy(true);
    setError('');
    const { error: failed } = await supabase
      .from('profiles')
      .insert({ id: session.user.id, display_name: name.trim(), language });
    // 23505 = profile already exists, so just load it
    if (failed && failed.code !== '23505') setError(failed.message);
    else await reloadProfile();
    setBusy(false);
  }

  return (
    <Screen title="Set up your profile" subtitle="Messages will be translated into your language.">
      <Field
        value={name}
        onChangeText={setName}
        placeholder="Your name"
        maxLength={50}
        autoComplete="name"
        accessibilityLabel="Your name"
      />
      <View style={styles.grid} accessibilityRole="radiogroup">
        {Languages.map(({ code, label }) => (
          <Pressable
            key={code}
            accessibilityRole="radio"
            accessibilityState={{ checked: language === code }}
            aria-checked={language === code}
            onPress={() => setLanguage(code)}
            style={[styles.chip, language === code && styles.chosen]}>
            <Text style={styles.chipText}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <ErrorText message={error} />
      <Button label="Continue" onPress={save} busy={busy} disabled={!name.trim()} />
    </Screen>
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
  chosen: { borderColor: Brand.red },
  chipText: { color: Brand.white, fontSize: 15 },
});
