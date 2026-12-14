import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field, LinkButton } from '@/components/form';
import { LanguagePicker } from '@/components/language-picker';
import { Page } from '@/components/page';
import { UsageBar } from '@/components/usage';
import { Brand } from '@/constants/brand';
import { pickPhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useUsage } from '@/lib/translation';

export default function SettingsScreen() {
  const { profile, settings, saveSettings, reloadProfile } = useSession();
  const [name, setName] = useState(profile!.display_name);
  const [email, setEmail] = useState(settings.email ?? '');
  const [language, setLanguage] = useState(profile!.language);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const { usage, refresh, reset } = useUsage();

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function save() {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const problem = await saveSettings({ email: email.trim() || null });
      if (problem) return setError(problem.includes('email') ? 'Enter a valid email, or leave it empty.' : problem);
      const old = profile!.avatar_path;
      const avatar_path = photo ? await uploadPhoto(profile!.id, photo) : old;
      const { error: failed } = await supabase
        .from('profiles')
        .update({ display_name: name.trim(), language, avatar_path })
        .eq('id', profile!.id);
      if (failed) return setError(failed.message);
      if (photo && old) await supabase.storage.from('avatars').remove([old]);
      setPhoto(null);
      await reloadProfile();
      setSaved(true);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="Settings" back>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityRole="button" style={styles.photo} onPress={async () => setPhoto((await pickPhoto()) ?? photo)}>
          <Avatar path={profile!.avatar_path} uri={photo?.uri} name={name} size={88} />
          <Text style={styles.hint}>Change photo</Text>
        </Pressable>
        <Field value={name} onChangeText={setName} placeholder="Your name" maxLength={50} accessibilityLabel="Your name" />
        <Field value={email} onChangeText={setEmail} placeholder="Email (optional)" keyboardType="email-address" autoCapitalize="none" accessibilityLabel="Email" />
        <Text style={styles.hint}>Your language</Text>
        <LanguagePicker value={language} onChange={setLanguage} />
        <ErrorText message={error} />
        {saved ? <Text style={styles.hint}>Saved.</Text> : null}
        <Button label="Save" onPress={save} busy={busy} disabled={!name.trim()} />
        <View style={styles.row}>
          <Text style={styles.label}>Translate messages automatically</Text>
          <Switch
            accessibilityLabel="Translate messages automatically"
            value={settings.auto_translate === true}
            onValueChange={async (on) => setError((await saveSettings({ auto_translate: on })) ?? '')}
            trackColor={{ true: Brand.red }}
          />
        </View>
        <UsageBar usage={usage} onReset={reset} />
        <LinkButton label="Sign out" onPress={() => supabase.auth.signOut()} />
      </ScrollView>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16, paddingVertical: 16 },
  photo: { alignItems: 'center', gap: 8 },
  hint: { color: Brand.gray, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  label: { flex: 1, color: Brand.white, fontSize: 16 },
});
