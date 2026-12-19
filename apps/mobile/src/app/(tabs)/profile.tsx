import Constants from 'expo-constants';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field, LinkButton } from '@/components/form';
import { LanguagePicker } from '@/components/language-picker';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Page } from '@/components/page';
import { UsageBar } from '@/components/usage';
import { Brand, Languages, type LanguageCode } from '@/constants/brand';
import { clock } from '@/lib/calls';
import { disableBackgroundChecks, enableBackgroundChecks } from '@/lib/background-location';
import { getConsent, setConsent, type Consent } from '@/lib/hyperlocal';
import { pickPhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useUsage } from '@/lib/translation';

function Section({ title, danger, children }: { title: string; danger?: boolean; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, danger && styles.sectionDanger]} accessibilityRole="header">{title.toUpperCase()}</Text>
      <View style={[styles.card2, danger && styles.cardDanger]}>{children}</View>
    </View>
  );
}

export default function ProfileScreen() {
  const { profile, settings, saveSettings, reloadProfile } = useSession();
  const [name, setName] = useState(profile!.display_name);
  const [email, setEmail] = useState(settings.email ?? '');
  const [language, setLanguage] = useState(profile!.language);
  const [bio, setBio] = useState(profile!.bio ?? '');
  const [understood, setUnderstood] = useState<string[]>(settings.understood);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const { usage, refresh, reset } = useUsage();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Today's free translated call minutes. Hidden if the latest database update isn't applied yet.
  const [calls, setCalls] = useState<{ left: number; total: number }>();
  useEffect(() => {
    supabase.rpc('my_call_seconds').then(({ data }) => {
      const row = (data as { seconds_left: number; seconds_total: number }[] | null)?.[0];
      if (row) setCalls({ left: row.seconds_left, total: row.seconds_total });
    });
  }, []);

  // Location: how Mala.chat may check your neighbourhood.
  const [consent, setChoice] = useState<Consent | null>(getConsent());
  const [locationNote, setLocationNote] = useState('');
  const [leaveAsk, setLeaveAsk] = useState(false);
  const [leaveNote, setLeaveNote] = useState('');
  const chooseLocation = useCallback(async (value: Consent) => {
    setConsent(value);
    setChoice(value);
    if (value === 'while') {
      await disableBackgroundChecks();
      return setLocationNote('Checks now happen only while the app is open.');
    }
    const result = await enableBackgroundChecks();
    setLocationNote(
      result === 'on'
        ? 'Background checks are on (about every 2 hours).'
        : result === 'denied'
          ? 'Your phone didn’t allow “Allow all the time”. Turn it on in your phone’s settings for Mala.chat, then try again.'
          : 'Background checks work in the Android app. Here, location is checked when you search.',
    );
  }, []);
  async function leaveAll() {
    if (!leaveAsk) return setLeaveAsk(true);
    setLeaveAsk(false);
    const { data, error: failed } = await supabase.rpc('leave_all_neighbourhoods');
    setLeaveNote(failed ? 'Couldn’t leave. Check your internet and try again.' : data ? `Left ${data} neighbourhood ${data === 1 ? 'community' : 'communities'}.` : 'You aren’t in any neighbourhood community.');
  }

  async function save() {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const problem = await saveSettings({ email: email.trim() || null, understood: understood.filter((code) => code !== language) });
      if (problem) return setError(problem.includes('email') ? 'Enter a valid email, or leave it empty.' : problem);
      const old = profile!.avatar_path;
      const avatar_path = photo ? await uploadPhoto(profile!.id, photo) : old;
      const { error: failed } = await supabase
        .from('profiles')
        .update({ display_name: name.trim(), language, avatar_path, ...(bio.trim() !== (profile!.bio ?? '') && { bio: bio.trim() || null }) })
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

  async function deleteAccount() {
    setDeleting(true);
    setDeleteError('');
    const { error: failed } = await supabase.functions.invoke('delete-account');
    if (failed) {
      setDeleteError('Couldn’t delete your account. Check your internet and try again.');
      return setDeleting(false);
    }
    // The login no longer exists, so only clear it from this device.
    await supabase.auth.signOut({ scope: 'local' });
  }

  return (
    <Page title="Profile">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Section title="Profile">
          <Pressable accessibilityRole="button" style={styles.photo} onPress={async () => setPhoto((await pickPhoto()) ?? photo)}>
            <Avatar path={profile!.avatar_path} uri={photo?.uri} name={name} size={88} />
            <Text style={styles.hint}>Change photo</Text>
          </Pressable>
          <Field value={name} onChangeText={setName} placeholder="Your name" maxLength={50} accessibilityLabel="Your name" style={styles.inField} />
          <Field value={bio} onChangeText={setBio} placeholder="About you (optional)" maxLength={80} accessibilityLabel="About you" style={styles.inField} />
          <Text style={styles.hintRight}>{bio.length}/80 · people you chat with can see this</Text>
          <Field value={email} onChangeText={setEmail} placeholder="Email (optional)" keyboardType="email-address" autoCapitalize="none" accessibilityLabel="Email" style={styles.inField} />
        </Section>

        <Section title="Languages">
          <Text style={styles.hint}>Your language</Text>
          <LanguagePicker value={language} onChange={setLanguage} />
          <Text style={styles.hint}>Other languages I understand</Text>
          <View style={styles.chips}>
            {Languages.filter(({ code }) => code !== language).map(({ code, label }) => {
              const on = understood.includes(code);
              return (
                <Pressable
                  key={code}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  aria-checked={on}
                  accessibilityLabel={`I understand ${label}`}
                  onPress={() => setUnderstood((list) => (on ? list.filter((c) => c !== code) : [...list, code as LanguageCode]))}
                  style={[styles.chip, on && styles.chipOn]}>
                  <Text style={styles.chipText}>{on ? '✓ ' : ''}{label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.hint}>Messages in these languages won’t be offered for translation, which saves your daily count.</Text>
          <ErrorText message={error} />
          {saved ? <Text style={styles.hint}>Saved.</Text> : null}
          <Button label="Save" onPress={save} busy={busy} disabled={!name.trim()} />
        </Section>

        <Section title="Translation and calls">
          <View style={styles.row}>
            <Text style={styles.label}>Translate messages automatically</Text>
            <Switch
              accessibilityLabel="Translate messages automatically"
              value={settings.auto_translate === true}
              onValueChange={async (on) => setError((await saveSettings({ auto_translate: on })) ?? '')}
              trackColor={{ true: Brand.saffron }} thumbColor={Brand.white} {...({ activeThumbColor: Brand.white } as object)}
            />
          </View>
          <UsageBar usage={usage} onReset={reset} />
          {calls ? (
            <Text style={styles.hint}>
              {calls.left === 0
                ? 'No free translated call time left today.'
                : `${clock(calls.left)} of ${clock(calls.total)} free translated call minutes left today`}
            </Text>
          ) : null}
        </Section>

        <Section title="Location">
          <Text style={styles.hint}>How Mala.chat may check your neighbourhood. Your position is never saved and nobody sees it.</Text>
          {([['always', 'All the time', 'About every 2 hours, even when the app is closed'], ['while', 'Only while using the app', 'When you open the app or tap Search my area']] as const).map(([value, title, text]) => (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: consent === value }}
              aria-checked={consent === value}
              onPress={() => chooseLocation(value)}
              style={[styles.choice, consent === value && styles.chipOn]}>
              <View style={[styles.radio, consent === value && styles.radioOn]} />
              <View style={styles.words}>
                <Text style={styles.label}>{title}</Text>
                <Text style={styles.hint}>{text}</Text>
              </View>
            </Pressable>
          ))}
          {!consent ? <Text style={styles.hint}>Not chosen yet. You’ll be asked when you first search your area.</Text> : null}
          {locationNote ? <Text style={styles.hint}>{locationNote}</Text> : null}
          <LinkButton label={leaveAsk ? 'Tap again to leave all neighbourhood communities' : 'Leave all neighbourhood communities'} onPress={leaveAll} />
          {leaveNote ? <Text style={styles.hint}>{leaveNote}</Text> : null}
        </Section>

        <Section title="About">
          <Text style={styles.label}>Mala.chat {Constants.expoConfig?.version ?? ''}</Text>
          <Text style={styles.hint}>The Terms and Privacy Policy are being finalised and will be linked here before launch.</Text>
          <Text style={styles.hint}>Translations are made by AI (Gemini) and can contain mistakes. Check important details such as numbers and payments.</Text>
        </Section>

        <Section title="Account" danger>
          <LinkButton label="Sign out" onPress={() => supabase.auth.signOut({ scope: 'local' })} />
          <Pressable accessibilityRole="button" style={styles.delete} onPress={() => setConfirming(true)}>
            <Text style={styles.deleteText}>Delete account</Text>
          </Pressable>
        </Section>
      </ScrollView>
      <Modal visible={confirming} transparent animationType="fade" onRequestClose={() => setConfirming(deleting)}>
        <View style={styles.shade}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Delete your account?</Text>
            <Text style={styles.label}>
              This can’t be undone. Your profile, photo and all your chats will be erased from our database, for you and for the people you chatted with. To use Mala.chat again you will have to sign up again.
            </Text>
            <ErrorText message={deleteError} />
            <Button label="Delete permanently" onPress={deleteAccount} busy={deleting} />
            <LinkButton label="Cancel" onPress={() => setConfirming(false)} disabled={deleting} />
          </View>
        </View>
      </Modal>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { gap: 24, paddingTop: 8, paddingBottom: TAB_BAR_SPACE + 32 },
  section: { gap: 8 },
  sectionTitle: { color: Brand.saffron, fontSize: 12, fontWeight: '700', letterSpacing: 1, paddingHorizontal: 4 },
  sectionDanger: { color: Brand.danger },
  card2: { backgroundColor: Brand.surface, borderRadius: 16, padding: 16, gap: 12 },
  cardDanger: { borderWidth: 1, borderColor: Brand.dangerFill },
  inField: { backgroundColor: Brand.raised },
  hintRight: { color: Brand.gray, fontSize: 12, marginTop: -6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: Brand.raised, backgroundColor: Brand.raised },
  chipOn: { borderColor: Brand.saffron },
  chipText: { color: Brand.white, fontSize: 14 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: Brand.raised, backgroundColor: Brand.raised },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: Brand.gray },
  radioOn: { borderColor: Brand.saffron, backgroundColor: Brand.saffron },
  words: { flex: 1, gap: 2 },
  delete: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Brand.danger, borderRadius: 12 },
  deleteText: { color: Brand.danger, fontSize: 16, fontWeight: '600' },
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 20, gap: 12, width: '100%', maxWidth: 420, alignSelf: 'center' },
  cardTitle: { color: Brand.white, fontSize: 20, fontWeight: '700' },
  photo: { alignItems: 'center', gap: 8 },
  hint: { color: Brand.gray, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  label: { flex: 1, color: Brand.white, fontSize: 16 },
});
