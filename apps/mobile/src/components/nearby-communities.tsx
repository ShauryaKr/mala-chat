import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ErrorText } from '@/components/form';
import { LocationConsent } from '@/components/location-consent';
import { toMapData } from '@/components/nearby-map-core';
import { NearbyMap } from '@/components/nearby-map';
import { Brand } from '@/constants/brand';
import { getConsent, HYPERLOCAL_DAYS, setConsent, useHyperlocal, type Consent } from '@/lib/hyperlocal';

/** Communities tab, top section: a map of the community areas around you, with a refresh that spins while it looks. */
export function NearbyCommunities({ joinedCount }: { joinedCount: number }) {
  const { here, position, areas, state, message, check, join, dismiss } = useHyperlocal();
  const [popup, setPopup] = useState(false);
  const [joining, setJoining] = useState(false);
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

  const openChat = (id: string, name: string) => router.push({ pathname: '/chat/[id]', params: { id, name, community: '1' } });

  // Joined areas are sorted so the map is not redrawn when only the order of rows changes.
  const data = useMemo(() => (position ? toMapData(position, areas) : undefined), [position, areas]);

  async function act(what: 'join' | 'open', id: string) {
    const area = areas.find((a) => a.locality_id === id);
    if (!area) return;
    const name = `${area.name}, ${area.city}`.slice(0, 50);
    setError('');
    if (what === 'open' && area.conversation_id) return openChat(area.conversation_id, name);
    setJoining(true);
    try {
      openChat(await join(id), name);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not join.');
    } finally {
      setJoining(false);
    }
  }

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const users = areas.reduce((total, a) => total + a.members, 0);
  return (
    <View style={styles.card} accessibilityLabel="Nearby communities">
      <View style={styles.top}>
        <Ionicons name="location" size={18} color={Brand.saffron} />
        <Text style={styles.label}>Nearby communities</Text>
        {data ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Refresh my location" disabled={checking} style={styles.refresh} onPress={find}>
            <Text style={[styles.refreshText, checking && styles.refreshBusy]}>{checking ? 'Looking…' : 'Refresh'}</Text>
            <Animated.View style={{ transform: [{ rotate }] }}>
              <Ionicons name="refresh" size={20} color={checking ? Brand.saffron : Brand.white} />
            </Animated.View>
          </Pressable>
        ) : null}
      </View>

      {data ? (
        <>
          <NearbyMap data={data} onAct={act} />
          <View style={styles.tiles}>
            <Tile value={String(areas.length)} label="Nearby communities" />
            <Tile value={String(users)} label="Total users" />
            <Tile value={`${joinedCount}/3`} label="Your communities" />
          </View>
          {here?.suggest ? (
            <View style={styles.suggestBox}>
              <Text style={styles.suggest}>You have been around {here.name} for a while. Join your neighbours?</Text>
              <View style={styles.actions}>
                <Pressable accessibilityRole="button" disabled={joining} style={[styles.primary, joining && styles.off]} onPress={() => act('join', here.locality_id)}>
                  <Text style={styles.primaryText}>{joining ? 'Joining…' : 'Join'}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={styles.ghost} onPress={dismiss}>
                  <Text style={styles.ghostText}>Not now</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          {here === null || areas.length === 0 ? (
            <Text style={styles.muted}>No community areas here yet. More places are coming.</Text>
          ) : null}
          <ErrorText message={error || (state === 'error' ? message : '')} />
          <Text style={styles.note}>
            Map shows community areas, not individual user locations. Everyone in a neighbourhood community is anonymous (“User-” and a number), and you leave after {HYPERLOCAL_DAYS} days.
          </Text>
        </>
      ) : checking ? (
        <Text style={styles.muted}>Searching for communities near you…</Text>
      ) : (
        <>
          <Text style={styles.muted}>See the communities around you on a map and join the ones for your neighbourhood. Your position is only used to look them up and is never saved.</Text>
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
              <Text style={styles.primaryText}>Search my area</Text>
            </Pressable>
          </View>
        </>
      )}
      <LocationConsent visible={popup} onChoose={chosen} onCancel={() => setPopup(false)} />
    </View>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 12, gap: 10, marginBottom: 12 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { flex: 1, color: Brand.white, fontSize: 17, fontWeight: '800' },
  refresh: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: 22, backgroundColor: Brand.raised, marginVertical: -4 },
  refreshText: { color: Brand.white, fontSize: 14, fontWeight: '700' },
  refreshBusy: { color: Brand.saffron },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, backgroundColor: Brand.raised, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 8, alignItems: 'center', gap: 2 },
  tileValue: { color: Brand.saffron, fontSize: 22, fontWeight: '800' },
  tileLabel: { color: Brand.silver, fontSize: 11, textAlign: 'center' },
  muted: { color: Brand.silver, fontSize: 14 },
  suggestBox: { gap: 4 },
  suggest: { color: Brand.saffron, fontSize: 14, fontWeight: '600' },
  note: { color: Brand.gray, fontSize: 12 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  primary: { minHeight: 44, paddingHorizontal: 22, borderRadius: 22, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: Brand.onSaffron, fontSize: 15, fontWeight: '800' },
  off: { opacity: 0.6 },
  ghost: { minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  ghostText: { color: Brand.white, fontSize: 15, fontWeight: '600' },
});
