import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, View } from 'react-native';

import { Button, ErrorText, Field, LinkButton } from '@/components/form';
import { BlockedPeople } from '@/components/blocked-people';
import { GlassDialog } from '@/components/glass';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { Section } from '@/components/section';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { UsageBar } from '@/components/usage';
import { Brand, Languages, themed } from '@/constants/brand';
import { disableBackgroundChecks, enableBackgroundChecks } from '@/lib/background-location';
import { clock } from '@/lib/calls';
import { getConsent, setConsent, type Consent } from '@/lib/hyperlocal';
import { describeLogin, timeAgo, type Login } from '@/lib/logins';
import { setBubblesOn, useBubblesOn } from '@/lib/mini-chats';
import { useSession } from '@/lib/session';
import { setThemeNote } from '@/lib/theme';
import { supabase } from '@/lib/supabase';
import { useUsage } from '@/lib/translation';

/** A round radio row used for the privacy and location choices. */
function Choice({ on, title, text, onPress }: { on: boolean; title: string; text: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      aria-checked={on}
      onPress={onPress}
      style={[styles.choice, on && styles.chosen]}>
      <View style={[styles.radio, on && styles.radioOn]} />
      <View style={styles.words}>
        <Text style={styles.label}>{title}</Text>
        <Text style={styles.hint}>{text}</Text>
      </View>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const { session, profile, settings, saveSettings, reloadProfile } = useSession();
  const [email, setEmail] = useState(settings.email ?? '');
  const [emailNote, setEmailNote] = useState('');
  const [error, setError] = useState('');
  const { usage, refresh, reset } = useUsage();
  const bubbles = useBubblesOn();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Today's free translated call minutes. Hidden until the latest database update is applied.
  const [calls, setCalls] = useState<{ left: number; total: number }>();
  useEffect(() => {
    supabase.rpc('my_call_seconds').then(({ data }) => {
      const row = (data as { seconds_left: number; seconds_total: number }[] | null)?.[0];
      if (row) setCalls({ left: row.seconds_left, total: row.seconds_total });
    });
  }, []);

  // Other logins on this number (there is normally none: Mala.chat allows one login per number).
  const [others, setOthers] = useState<Login[]>([]);
  const [ending, setEnding] = useState('');
  const [loginNote, setLoginNote] = useState('');
  useEffect(() => {
    supabase.rpc('other_logins').then(({ data }) => setOthers((data as Login[] | null) ?? []));
  }, []);
  async function endLogin(login: Login) {
    setEnding(login.id);
    setLoginNote('');
    const { data, error: failed } = await supabase.rpc('end_login', { p_session: login.id });
    setEnding('');
    if (failed || data === null) return setLoginNote('Couldn’t sign that device out. Check your internet and try again.');
    setOthers((list) => list.filter((other) => other.id !== login.id));
  }
  const thisDevice =
    Platform.OS === 'web'
      ? describeLogin(typeof navigator === 'undefined' ? '' : navigator.userAgent)
      : `Mala.chat app (${Platform.OS === 'android' ? 'Android' : 'iPhone'})`;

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

  async function saveEmail() {
    setEmailNote('');
    const problem = await saveSettings({ email: email.trim() || null });
    setEmailNote(problem ? (problem.includes('email') ? 'Enter a valid email, or leave it empty.' : problem) : 'Saved.');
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

  const own = profile!.language;
  const phone = session?.user.phone ? `+${session.user.phone.replace(/^\+/, '')}` : '';

  return (
    <Page title="Settings" back>
      <PageScroll onRefresh={reloadProfile} keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, pageScroll.sheet]} keyboardShouldPersistTaps="handled">
        <Section title="Account">
          {phone ? (
            <View>
              <Text style={styles.hint}>Phone number</Text>
              <Text style={styles.label}>{phone}</Text>
            </View>
          ) : null}
          <Field value={email} onChangeText={setEmail} placeholder="Email (optional)" keyboardType="email-address" autoCapitalize="none" accessibilityLabel="Email" style={styles.inField} />
          {emailNote ? <Text style={styles.hint}>{emailNote}</Text> : null}
          <Button label="Save email" onPress={saveEmail} disabled={(settings.email ?? '') === email.trim()} />
        </Section>

        <Section title="Appearance">
          <Pressable accessibilityRole="button" accessibilityLabel="Theme" onPress={() => { setThemeNote(''); router.push('/appearance'); }} style={styles.row}>
            <Text style={styles.label}>Theme</Text>
            <Ionicons name="chevron-forward" size={20} color={Brand.gray} />
          </Pressable>
        </Section>

        <Section title="Chats">
          <View style={styles.row}>
            <Text style={styles.label}>Chat bubbles</Text>
            <Switch
              accessibilityLabel="Chat bubbles"
              value={bubbles}
              onValueChange={setBubblesOn}
              trackColor={{ true: Brand.saffron }} thumbColor="#FFFFFF" {...({ activeThumbColor: '#FFFFFF' } as object)}
            />
          </View>
          <Text style={styles.hint}>When you leave a chat, it follows you to other pages so you can jump back in. This choice is for this device only.</Text>
        </Section>

        <Section title="Languages">
          <Text style={styles.hint}>Other languages I understand (your own is set in Edit profile)</Text>
          <View style={styles.chips}>
            {Languages.filter(({ code }) => code !== own).map(({ code, label }) => {
              const on = settings.understood.includes(code);
              return (
                <Pressable
                  key={code}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  aria-checked={on}
                  accessibilityLabel={`I understand ${label}`}
                  onPress={async () =>
                    setError((await saveSettings({ understood: on ? settings.understood.filter((c) => c !== code) : [...settings.understood, code] })) ?? '')
                  }
                  style={[styles.chip, on && styles.chosen]}>
                  <Text style={styles.chipText}>{on ? '✓ ' : ''}{label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.hint}>Messages in these languages won’t be offered for translation, which saves your daily count.</Text>
          <Text style={styles.hint}>People you have a chat with see your main language. These other ones show only if you also follow each other.</Text>
          <ErrorText message={error} />
        </Section>

        <Section title="Translation and calls">
          <View style={styles.row}>
            <Text style={styles.label}>Translate messages automatically</Text>
            <Switch
              accessibilityLabel="Translate messages automatically"
              value={settings.auto_translate === true}
              onValueChange={async (on) => setError((await saveSettings({ auto_translate: on })) ?? '')}
              trackColor={{ true: Brand.saffron }} thumbColor="#FFFFFF" {...({ activeThumbColor: '#FFFFFF' } as object)}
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

        <Section title="Privacy">
          <Pressable accessibilityRole="button" accessibilityLabel="Close Friends" onPress={() => router.push('/close-friends')} style={styles.row}>
            <Text style={styles.label}>Close Friends</Text>
            <Ionicons name="chevron-forward" size={20} color={Brand.gray} />
          </Pressable>
          <Text style={styles.hint}>The people who see stories you share only with Close Friends. Nobody is told they are on this list.</Text>
          <View style={styles.row}>
            <Text style={styles.label}>Private account</Text>
            <Switch
              accessibilityLabel="Private account"
              value={settings.private_account}
              onValueChange={async (on) => setError((await saveSettings({ private_account: on })) ?? '')}
              trackColor={{ true: Brand.saffron }} thumbColor="#FFFFFF" {...({ activeThumbColor: '#FFFFFF' } as object)}
            />
          </View>
          <Text style={styles.hint}>When your account is private, people must send a follow request and you approve each one.</Text>
          <Text style={styles.hint}>Who can message me</Text>
          <Choice
            on={settings.who_can_message === 'everyone'}
            title="Everyone"
            text="Anyone can send you a message request"
            onPress={async () => setError((await saveSettings({ who_can_message: 'everyone' })) ?? '')}
          />
          <Choice
            on={settings.who_can_message === 'following'}
            title="People you follow"
            text="Only people you follow can send you a message request"
            onPress={async () => setError((await saveSettings({ who_can_message: 'following' })) ?? '')}
          />
          <Choice
            on={settings.who_can_message === 'nobody'}
            title="No one"
            text="No new message requests. People can still follow you or send a follow request"
            onPress={async () => setError((await saveSettings({ who_can_message: 'nobody' })) ?? '')}
          />
          <Text style={styles.hint}>People who type your phone number, and people you follow each other with, can always message you.</Text>
          <Text style={styles.hint}>Who can add me to groups</Text>
          <Choice
            on={settings.group_add === 'everyone'}
            title="Everyone"
            text="Anyone can add you to a group straight away"
            onPress={async () => setError((await saveSettings({ group_add: 'everyone' })) ?? '')}
          />
          <Choice
            on={settings.group_add === 'following'}
            title="People you follow"
            text="People you follow add you straight away. Everyone else sends an invitation you can accept or decline"
            onPress={async () => setError((await saveSettings({ group_add: 'following' })) ?? '')}
          />
          <Choice
            on={settings.group_add === 'nobody'}
            title="No one"
            text="Everyone sends an invitation first. Nobody can add you without your OK"
            onPress={async () => setError((await saveSettings({ group_add: 'nobody' })) ?? '')}
          />
          <Text style={styles.hint}>Last seen and online</Text>
          <Choice
            on={settings.last_seen_mode === 'exact'}
            title="Exact time"
            text="People you chat with see when you are online, and when you were last active"
            onPress={async () => setError((await saveSettings({ last_seen_mode: 'exact' })) ?? '')}
          />
          <Choice
            on={settings.last_seen_mode === 'online'}
            title="Only when online"
            text="People see that you are online, but never when you were last active"
            onPress={async () => setError((await saveSettings({ last_seen_mode: 'online' })) ?? '')}
          />
          <Choice
            on={settings.last_seen_mode === 'nobody'}
            title="Nobody"
            text="No one sees if you are online or when you were last active"
            onPress={async () => setError((await saveSettings({ last_seen_mode: 'nobody' })) ?? '')}
          />
          <Text style={styles.hint}>It works both ways: you only see what you share. If you hide yours, you can’t see other people’s either.</Text>
          <Text style={styles.hint}>Read receipts</Text>
          <Choice
            on={settings.read_receipts === 'sent'}
            title="Only sent"
            text="People only see one tick for their messages to you, never that you received or read them"
            onPress={async () => setError((await saveSettings({ read_receipts: 'sent' })) ?? '')}
          />
          <Choice
            on={settings.read_receipts === 'delivered'}
            title="Sent and delivered"
            text="People see two grey ticks when your phone gets their message, but never blue ticks"
            onPress={async () => setError((await saveSettings({ read_receipts: 'delivered' })) ?? '')}
          />
          <Choice
            on={settings.read_receipts === 'read'}
            title="Sent, delivered and read"
            text="People see two blue ticks once you have read their message"
            onPress={async () => setError((await saveSettings({ read_receipts: 'read' })) ?? '')}
          />
          <Text style={styles.hint}>This works both ways too. Message requests, communities and people you have blocked never show ticks.</Text>
          <Text style={styles.hint}>Who can see my profile photo</Text>
          <Choice
            on={settings.photo_visibility === 'everyone'}
            title="Everyone I chat with"
            text="People you message, and members of communities you share"
            onPress={async () => setError((await saveSettings({ photo_visibility: 'everyone' })) ?? '')}
          />
          <Choice
            on={settings.photo_visibility === 'chats'}
            title="Only people I chat with"
            text="Community members see your first letter instead"
            onPress={async () => setError((await saveSettings({ photo_visibility: 'chats' })) ?? '')}
          />
          <View style={styles.row}>
            <Text style={styles.label}>Only people who have my number can find me</Text>
            <Switch
              accessibilityLabel="Only people who have my number can find me"
              value={settings.number_only}
              onValueChange={async (on) => setError((await saveSettings({ number_only: on })) ?? '')}
              trackColor={{ true: Brand.saffron }} thumbColor="#FFFFFF" {...({ activeThumbColor: '#FFFFFF' } as object)}
            />
          </View>
          <Text style={styles.hint}>If this is on, you never appear when people search usernames. Only someone who types your phone number can find you. Your number is never shown to anyone.</Text>
          <BlockedPeople />
          <LinkButton label="My reports" onPress={() => router.push('/my-reports')} />
        </Section>

        <Section title="Location">
          <Text style={styles.hint}>How Mala.chat may check your neighbourhood. Your position is never saved and nobody sees it.</Text>
          <Choice on={consent === 'always'} title="All the time" text="About every 2 hours, even when the app is closed" onPress={() => chooseLocation('always')} />
          <Choice on={consent === 'while'} title="Only while using the app" text="When you open the app or tap Search my area" onPress={() => chooseLocation('while')} />
          {!consent ? <Text style={styles.hint}>Not chosen yet. You’ll be asked when you first search your area.</Text> : null}
          {locationNote ? <Text style={styles.hint}>{locationNote}</Text> : null}
          <LinkButton label={leaveAsk ? 'Tap again to leave all neighbourhood communities' : 'Leave all neighbourhood communities'} onPress={leaveAll} />
          {leaveNote ? <Text style={styles.hint}>{leaveNote}</Text> : null}
        </Section>

        <Section title="Login and devices">
          <View>
            <Text style={styles.label}>This device</Text>
            <Text style={styles.hint}>{thisDevice} · signed in now</Text>
          </View>
          {others.length === 0 ? (
            <Text style={styles.hint}>No other logins. Mala.chat allows one login per number, so signing in somewhere else asks you to sign out here first.</Text>
          ) : (
            others.map((login) => (
              <View key={login.id} style={styles.login}>
                <View style={styles.words}>
                  <Text style={styles.label}>{describeLogin(login.user_agent)}</Text>
                  <Text style={styles.hint}>Last active {timeAgo(login.last_active)}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={`Sign out ${describeLogin(login.user_agent)}`} disabled={!!ending} style={styles.tap} onPress={() => endLogin(login)}>
                  <Text style={styles.endText}>{ending === login.id ? 'Signing out…' : 'Sign out'}</Text>
                </Pressable>
              </View>
            ))
          )}
          {loginNote ? <Text style={styles.hint}>{loginNote}</Text> : null}
        </Section>

        <Section title="About">
          <Text style={styles.label}>Mala.chat {Constants.expoConfig?.version ?? ''}</Text>
          <Text style={styles.hint}>The Terms and Privacy Policy are being finalised and will be linked here before launch.</Text>
          <Text style={styles.hint}>Translations are made by AI (Gemini) and can contain mistakes. Check important details such as numbers and payments.</Text>
        </Section>

        <Section title="Account actions" danger>
          <LinkButton label="Sign out" onPress={() => supabase.auth.signOut({ scope: 'local' })} />
          <Pressable accessibilityRole="button" style={styles.delete} onPress={() => setConfirming(true)}>
            <Text style={styles.deleteText}>Delete account</Text>
          </Pressable>
        </Section>
      </PageScroll>
      <GlassDialog visible={confirming} onClose={() => !deleting && setConfirming(false)}>
        <Text style={styles.cardTitle}>Delete your account?</Text>
        <Text style={styles.label}>
          This can’t be undone. Your profile, photo, posts and all your chats will be erased from our database, for you and for the people you chatted with. To use Mala.chat again you will have to sign up again.
        </Text>
        <ErrorText message={deleteError} />
        <Button label="Delete permanently" onPress={deleteAccount} busy={deleting} />
        <LinkButton label="Cancel" onPress={() => setConfirming(false)} disabled={deleting} />
      </GlassDialog>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 24, paddingTop: 8, paddingBottom: TAB_BAR_SPACE },
  inField: { backgroundColor: Brand.raised },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: Brand.raised, backgroundColor: Brand.raised },
  chosen: { borderColor: Brand.saffron },
  chipText: { color: Brand.text, fontSize: 14 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: Brand.raised, backgroundColor: Brand.raised },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: Brand.gray },
  radioOn: { borderColor: Brand.saffron, backgroundColor: Brand.saffron },
  words: { flex: 1, gap: 2 },
  login: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tap: { minHeight: 44, justifyContent: 'center' },
  endText: { color: Brand.danger, fontSize: 15, fontWeight: '600' },
  delete: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Brand.danger, borderRadius: 12 },
  deleteText: { color: Brand.danger, fontSize: 16, fontWeight: '600' },
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 16, gap: 12, width: '100%', maxWidth: 420, alignSelf: 'center' },
  cardTitle: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  hint: { color: Brand.gray, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  label: { flex: 1, color: Brand.text, fontSize: 16 },
}));
