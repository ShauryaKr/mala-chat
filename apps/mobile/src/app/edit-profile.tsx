import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field } from '@/components/form';
import { LanguagePicker } from '@/components/language-picker';
import { Pressable } from '@/components/pressable';
import { UsernameField } from '@/components/username-field';
import { Page, pageScroll } from '@/components/page';
import { Brand, themed } from '@/constants/brand';
import { pickPhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useUsernameCheck } from '@/lib/username';

const BIO_MAX = 150;

export default function EditProfile() {
  const { profile, settings, saveSettings, reloadProfile } = useSession();
  const [name, setName] = useState(profile!.display_name);
  const [username, setUsername] = useState(profile!.username ?? '');
  const check = useUsernameCheck(username, profile!.username);
  const usernameChanged = check.value !== (profile!.username ?? '');
  const [bio, setBio] = useState(profile!.bio ?? '');
  const [language, setLanguage] = useState(profile!.language);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [busy, setBusy] = useState(false);
  // What the form held when it was last saved: the green tick shows only while nothing has changed since.
  const [saved, setSaved] = useState<string>();
  const [error, setError] = useState('');

  const changed = !!photo || name.trim() !== profile!.display_name || bio.trim() !== (profile!.bio ?? '') || language !== profile!.language || usernameChanged;

  const form = JSON.stringify([name.trim(), bio.trim(), language, check.value]);
  const done = saved === form;

  async function save() {
    setBusy(true);
    setError('');
    try {
      // A language you chose as your own is no longer an "also understand" language.
      if (settings.understood.includes(language)) {
        const problem = await saveSettings({ understood: settings.understood.filter((code) => code !== language) });
        if (problem) return setError(problem);
      }
      const old = profile!.avatar_path;
      const avatar_path = photo ? await uploadPhoto(profile!.id, photo) : old;
      const { error: failed } = await supabase
        .from('profiles')
        .update({ display_name: name.trim(), language, avatar_path, ...(bio.trim() !== (profile!.bio ?? '') && { bio: bio.trim() || null }), ...(usernameChanged && { username: check.value }) })
        .eq('id', profile!.id);
      if (failed) return setError(failed.code === '23505' ? 'That username isn’t available.' : failed.message);
      if (photo && old) await supabase.storage.from('avatars').remove([old]);
      await reloadProfile();
      // Stay on the page: show the green tick for a moment, and let the next change be saved again.
      setPhoto(null);
      setSaved(form);
      setTimeout(() => setSaved(undefined), 2500);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="Edit profile" back>
      <ScrollView style={pageScroll.list} keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, pageScroll.sheet]} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityRole="button" style={styles.photo} onPress={async () => setPhoto((await pickPhoto()) ?? photo)}>
          <Avatar path={profile!.avatar_path} uri={photo?.uri} name={name} size={96} />
          <Text style={styles.link}>Change photo</Text>
        </Pressable>
        <Field value={name} onChangeText={setName} placeholder="Your name" maxLength={50} accessibilityLabel="Your name" />
        <UsernameField value={username} onChangeText={setUsername} check={check} />
        {profile!.username ? <Text style={styles.count}>You can change your username once every 30 days.</Text> : null}
        <Field
          value={bio}
          onChangeText={setBio}
          placeholder="Bio (optional)"
          multiline
          maxLength={BIO_MAX}
          accessibilityLabel="Bio"
          style={styles.bio}
        />
        <Text style={styles.count}>{bio.length}/{BIO_MAX} · people you chat with can see this</Text>
        <Text style={styles.hint}>Your language</Text>
        <LanguagePicker value={language} onChange={setLanguage} />
        <ErrorText message={error} />
        <View>
          <Button label={done ? 'Saved' : 'Save'} onPress={save} busy={busy} done={done} disabled={!changed || !name.trim() || (usernameChanged && check.state !== 'available')} />
        </View>
      </ScrollView>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 16, paddingTop: 16, paddingBottom: 48 },
  photo: { alignItems: 'center', gap: 8 },
  link: { color: Brand.accent, fontSize: 15, fontWeight: '600' },
  bio: { minHeight: 110, textAlignVertical: 'top', paddingTop: 14, paddingBottom: 14 },
  count: { color: Brand.gray, fontSize: 12, marginTop: -8 },
  hint: { color: Brand.gray, fontSize: 14 },
}));
