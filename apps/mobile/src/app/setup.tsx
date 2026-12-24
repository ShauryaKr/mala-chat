import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field, LinkButton, Screen } from '@/components/form';
import { LanguagePicker } from '@/components/language-picker';
import { Pressable } from '@/components/pressable';
import { UsernameField } from '@/components/username-field';
import { Brand, type LanguageCode, themed } from '@/constants/brand';
import { pickPhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useUsernameCheck } from '@/lib/username';

export default function Setup() {
  const { session, saveSettings, reloadProfile } = useSession();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const check = useUsernameCheck(username);
  const [email, setEmail] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (!session) return;
    setBusy(true);
    setError('');
    try {
      const problem = await saveSettings({
        email: email.trim() || null,
        terms_accepted_at: new Date().toISOString(),
      });
      if (problem) return setError(problem.includes('email') ? 'Enter a valid email, or leave it empty.' : problem);
      const avatar_path = photo ? await uploadPhoto(session.user.id, photo) : null;
      const { error: failed } = await supabase
        .from('profiles')
        .insert({ id: session.user.id, display_name: name.trim(), username: check.value, language, avatar_path });
      // 23505 = profile already exists, so just load it
      // 23505 is also a taken or reserved username: someone may have taken it a moment ago.
      if (failed?.code === '23505' && failed.message.includes('username')) return setError('That username was just taken. Choose another.');
      if (failed && failed.code !== '23505') return setError(failed.message);
      await reloadProfile();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title="Create your account" subtitle="Name, username and language are required.">
      <Pressable accessibilityRole="button" style={styles.photo} onPress={async () => setPhoto((await pickPhoto()) ?? photo)}>
        <Avatar uri={photo?.uri} name={name} size={88} />
        <Text style={styles.hint}>{photo ? 'Change photo' : 'Add photo (optional)'}</Text>
      </Pressable>
      <Field value={name} onChangeText={setName} placeholder="Your name" maxLength={50} autoComplete="name" accessibilityLabel="Your name" />
      <UsernameField value={username} onChangeText={setUsername} check={check} />
      <Field value={email} onChangeText={setEmail} placeholder="Email (optional)" keyboardType="email-address" autoCapitalize="none" autoComplete="email" accessibilityLabel="Email" />
      <Text style={styles.hint}>Your language</Text>
      <LanguagePicker value={language} onChange={setLanguage} />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        aria-checked={agreed}
        style={styles.row}
        onPress={() => setAgreed(!agreed)}>
        <View style={[styles.box, agreed && styles.ticked]}>
          <Text style={styles.tick}>{agreed ? '✓' : ''}</Text>
        </View>
        <Text style={styles.agree}>I’m 18 or older and accept the Terms and Privacy Policy.</Text>
      </Pressable>
      <ErrorText message={error} />
      <Button label="Create account" onPress={save} busy={busy} disabled={!name.trim() || !agreed || check.state !== 'available'} />
      <LinkButton label="Sign out" onPress={() => supabase.auth.signOut({ scope: 'local' })} />
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  photo: { alignItems: 'center', gap: 8 },
  hint: { color: Brand.gray, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: Brand.gray, alignItems: 'center', justifyContent: 'center' },
  ticked: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  tick: { color: Brand.onSaffron, fontWeight: '700' },
  agree: { flex: 1, color: Brand.text, fontSize: 14 },
}));
