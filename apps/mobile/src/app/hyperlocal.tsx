import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, ErrorText, LinkButton } from '@/components/form';
import { Page } from '@/components/page';
import { Brand } from '@/constants/brand';
import { useHyperlocal } from '@/lib/hyperlocal';

export default function Hyperlocal() {
  const { here, state, message, check, join, dismiss } = useHyperlocal();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // If location is already allowed, look right away. Otherwise wait for the button.
  useEffect(() => {
    check({ force: true });
  }, [check]);

  const open = (id: string, name: string) =>
    router.replace({ pathname: '/chat/[id]', params: { id, name, community: '1' } });

  async function joinNow() {
    if (!here) return;
    setBusy(true);
    setError('');
    try {
      open(await join(), `${here.name}, ${here.city}`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not join.');
    } finally {
      setBusy(false);
    }
  }

  const checking = state === 'checking';
  return (
    <Page title="Hyperlocal" back>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.icon}>
          <Ionicons name="location" size={34} color={Brand.saffron} />
        </View>

        {here ? (
          <>
            <Text style={styles.small}>You are in</Text>
            <Text style={styles.place} accessibilityRole="header">{here.name}</Text>
            <Text style={styles.muted}>{here.city} · {here.members} {here.members === 1 ? 'member' : 'members'}</Text>
            {here.suggest ? <Text style={styles.suggest}>You have been around here for a while. Want to join your neighbours?</Text> : null}
            <Text style={styles.note}>Everyone in a Hyperlocal community is anonymous. You appear as “User-” and a number, with no name or photo.</Text>
            <ErrorText message={error} />
            {here.joined && here.conversation_id ? (
              <Button label="Open the chat" onPress={() => open(here.conversation_id!, `${here.name}, ${here.city}`)} />
            ) : (
              <>
                <Button label="Join" onPress={joinNow} busy={busy} />
                {here.suggest ? <LinkButton label="Not now" onPress={dismiss} /> : null}
              </>
            )}
            <LinkButton label={checking ? 'Checking…' : 'Check again'} disabled={checking} onPress={() => check({ ask: true, force: true })} />
          </>
        ) : here === null ? (
          <>
            <Text style={styles.place}>Not covered yet</Text>
            <Text style={styles.muted}>Hyperlocal works in a few neighbourhoods so far, starting with Patna. More are coming.</Text>
            <LinkButton label={checking ? 'Checking…' : 'Check again'} disabled={checking} onPress={() => check({ ask: true, force: true })} />
          </>
        ) : (
          <>
            <Text style={styles.place}>Your neighbourhood, anonymously</Text>
            <Text style={styles.muted}>Chat with people around you in the area you live in.</Text>
            <View style={styles.points}>
              <Text style={styles.point}>• Your position is used once to find your neighbourhood. It is never saved.</Text>
              <Text style={styles.point}>• Nobody sees your name or photo.</Text>
              <Text style={styles.point}>• If you are away for 7 days, you leave on your own.</Text>
            </View>
            {state === 'denied' ? (
              <>
                <ErrorText
                  message={
                    Platform.OS === 'web'
                      ? 'Location is blocked. Click the icon at the left of the address bar, allow Location for this site, then try again. On a Mac, Chrome also needs Location Services turned on in System Settings.'
                      : "Location is off for Mala.chat. Turn it on in your phone's settings, then try again."
                  }
                />
                {Platform.OS !== 'web' ? <LinkButton label="Open settings" onPress={() => Linking.openSettings()} /> : null}
              </>
            ) : null}
            {state === 'unavailable' ? <ErrorText message="This version of the app cannot use location yet. Install the latest update." /> : null}
            {state === 'error' ? <ErrorText message={message} /> : null}
            <Button label={checking ? 'Finding…' : 'Allow location and find my area'} busy={checking} onPress={() => check({ ask: true, force: true })} />
          </>
        )}
        {here !== undefined && state === 'error' ? <ErrorText message={message} /> : null}
      </ScrollView>
    </Page>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'stretch', gap: 12, paddingVertical: 24, paddingBottom: 48 },
  icon: { alignSelf: 'center', width: 72, height: 72, borderRadius: 36, backgroundColor: Brand.surface, alignItems: 'center', justifyContent: 'center' },
  small: { color: Brand.gray, fontSize: 14, textAlign: 'center' },
  place: { color: Brand.white, fontSize: 28, fontWeight: '800', textAlign: 'center' },
  muted: { color: Brand.silver, fontSize: 15, textAlign: 'center' },
  suggest: { color: Brand.saffron, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  note: { color: Brand.gray, fontSize: 13, textAlign: 'center' },
  points: { alignSelf: 'stretch', gap: 6, paddingVertical: 4 },
  point: { color: Brand.silver, fontSize: 14 },
});
