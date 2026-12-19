import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ErrorText } from '@/components/form';
import { LocationConsent } from '@/components/location-consent';
import { Brand } from '@/constants/brand';
import { getConsent, HYPERLOCAL_DAYS, leavesText, setConsent, useHyperlocal, type Consent } from '@/lib/hyperlocal';

/** The "Near you" card at the top of Communities: your neighbourhood, with a refresh that spins while it looks. */
export function NearYou() {
  const { here, state, message, check, join, dismiss } = useHyperlocal();
  const [popup, setPopup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const spin = useRef(new Animated.Value(0)).current;
  const checking = state === 'checking';

  useEffect(() => {
    if (!checking) {
      spin.setValue(0);
      return;
    }
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [checking, spin]);

  // Our popup comes first, once. After that the refresh goes straight to the phone's own prompt.
  const find = () => {
    setError('');
    if (getConsent()) check({ ask: true, force: true });
    else setPopup(true);
  };
  const chosen = (choice: Consent) => {
    setConsent(choice);
    setPopup(false);
    check({ ask: true, force: true });
  };

  const name = here ? `${here.name}, ${here.city}` : '';
  const open = (id: string) => router.push({ pathname: '/chat/[id]', params: { id, name, community: '1' } });

  async function joinNow() {
    setBusy(true);
    setError('');
    try {
      open(await join());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not join.');
    } finally {
      setBusy(false);
    }
  }

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <View style={styles.card} accessibilityLabel="Near you">
      <View style={styles.top}>
        <Ionicons name="location" size={18} color={Brand.saffron} />
        <Text style={styles.label}>Near you</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh my location" disabled={checking} style={styles.refresh} onPress={find}>
          <Animated.View style={{ transform: [{ rotate }] }}>
            <Ionicons name="refresh" size={22} color={checking ? Brand.saffron : Brand.white} />
          </Animated.View>
        </Pressable>
      </View>

      {checking ? (
        <Text style={styles.muted}>Looking for your neighbourhood…</Text>
      ) : here ? (
        <>
          <Text style={styles.place}>{here.name}</Text>
          <Text style={styles.muted}>
            {here.city} · {here.members} {here.members === 1 ? 'member' : 'members'}
            {here.joined && here.leaves_at ? ` · ${leavesText(here.leaves_at)}` : ''}
          </Text>
          {here.suggest ? <Text style={styles.suggest}>You have been around here for a while. Join your neighbours?</Text> : null}
          <Text style={styles.note}>
            Everyone here is anonymous: you appear as “User-” and a number. You leave after {HYPERLOCAL_DAYS} days and can rejoin when you are nearby.
          </Text>
          <ErrorText message={error} />
          <View style={styles.actions}>
            {here.joined && here.conversation_id ? (
              <Pressable accessibilityRole="button" style={styles.primary} onPress={() => open(here.conversation_id!)}>
                <Text style={styles.primaryText}>Open the chat</Text>
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" disabled={busy} style={[styles.primary, busy && styles.off]} onPress={joinNow}>
                <Text style={styles.primaryText}>{busy ? 'Joining…' : 'Join'}</Text>
              </Pressable>
            )}
            {here.suggest ? (
              <Pressable accessibilityRole="button" style={styles.ghost} onPress={dismiss}>
                <Text style={styles.ghostText}>Not now</Text>
              </Pressable>
            ) : null}
          </View>
        </>
      ) : here === null ? (
        <>
          <Text style={styles.place}>Not covered yet</Text>
          <Text style={styles.muted}>Hyperlocal works in a few areas so far. More are coming.</Text>
        </>
      ) : (
        <>
          <Text style={styles.muted}>Find the community for your own neighbourhood. Your position is only used to look it up and is never saved.</Text>
          {state === 'denied' ? (
            <>
              <ErrorText
                message={
                  Platform.OS === 'web'
                    ? 'Location is blocked. Click the icon at the left of the address bar, allow Location for this site, then try again.'
                    : "Location is off for Mala.chat. Turn it on in your phone's settings, then try again."
                }
              />
              {Platform.OS !== 'web' ? (
                <Pressable accessibilityRole="button" style={styles.ghost} onPress={() => Linking.openSettings()}>
                  <Text style={styles.ghostText}>Open settings</Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
          {state === 'unavailable' ? <ErrorText message="This version of the app cannot use location yet. Install the latest update." /> : null}
          {state === 'error' ? <ErrorText message={message} /> : null}
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" style={styles.primary} onPress={find}>
              <Text style={styles.primaryText}>Find my area</Text>
            </Pressable>
          </View>
        </>
      )}
      {here !== undefined && state === 'error' ? <ErrorText message={message} /> : null}
      <LocationConsent visible={popup} onChoose={chosen} onCancel={() => setPopup(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 16, gap: 6, marginBottom: 12 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { flex: 1, color: Brand.saffron, fontSize: 13, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  refresh: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginRight: -8, marginVertical: -8 },
  place: { color: Brand.white, fontSize: 24, fontWeight: '800' },
  muted: { color: Brand.silver, fontSize: 14 },
  suggest: { color: Brand.saffron, fontSize: 14, fontWeight: '600' },
  note: { color: Brand.gray, fontSize: 12 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
  primary: { minHeight: 44, paddingHorizontal: 22, borderRadius: 22, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: Brand.onSaffron, fontSize: 15, fontWeight: '800' },
  off: { opacity: 0.6 },
  ghost: { minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  ghostText: { color: Brand.white, fontSize: 15, fontWeight: '600' },
});
