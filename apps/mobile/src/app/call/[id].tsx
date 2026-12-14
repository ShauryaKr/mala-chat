import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Brand } from '@/constants/brand';
import { joinCall, type CallAudio } from '@/lib/call-audio';
import { clock, type Call } from '@/lib/calls';
import { supabase } from '@/lib/supabase';

const RING_SECONDS = 45;

function leaveScreen() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function CallScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [call, setCall] = useState<Call>();
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const audio = useRef<CallAudio>(undefined);
  const gone = useRef(false);

  const refresh = useCallback(async () => {
    const { data } = await supabase.rpc('call_list', { p_call: id });
    const found = (data as Call[] | null)?.[0];
    if (found) setCall(found);
  }, [id]);

  const hangUp = useCallback(async () => {
    await supabase.rpc('end_call', { p_call: id });
    await refresh();
  }, [id, refresh]);

  // Follow the call: live updates, with a slow check in case the connection drops.
  useEffect(() => {
    const channel = supabase
      .channel(`call-${id}-${Math.random()}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls', filter: `id=eq.${id}` }, refresh)
      .subscribe();
    const timer = setInterval(refresh, 3000);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [id, refresh]);

  // Leaving this screen any other way also ends the call.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      audio.current?.leave();
      supabase.rpc('end_call', { p_call: id }).then(() => {});
    };
  }, [id]);

  const status = call?.status;
  const over = status === 'ended' || status === 'missed' || status === 'declined';

  // Connect the audio once the call is answered.
  useEffect(() => {
    if (status !== 'active') return;
    let stopped = false;
    (async () => {
      try {
        const { data, error: failed } = await supabase.functions.invoke('call-token', { body: { call_id: id } });
        if (failed || !data?.token) throw new Error('Couldn’t connect the call. Calls may not be set up yet.');
        const joined = await joinCall({ url: data.url, token: data.token, onPeerLeft: hangUp });
        if (stopped || gone.current) return void joined.leave();
        audio.current = joined;
        setConnected(true);
      } catch (caught) {
        setError((caught as Error).message);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [status, id, hangUp]);

  useEffect(() => {
    if (!connected || over) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [connected, over]);

  // Stop ringing if nobody answers.
  useEffect(() => {
    if (status !== 'ringing' || !call?.outgoing) return;
    const timer = setTimeout(hangUp, RING_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [status, call?.outgoing, hangUp]);

  useEffect(() => {
    if (!over) return;
    audio.current?.leave();
    audio.current = undefined;
    const timer = setTimeout(leaveScreen, 1500);
    return () => clearTimeout(timer);
  }, [over]);

  async function accept() {
    setError('');
    const { data } = await supabase.rpc('answer_call', { p_call: id });
    if (!data) setError('This call is no longer ringing.');
    await refresh();
  }

  const incoming = status === 'ringing' && !call?.outgoing;
  const line = over
    ? status === 'declined' ? 'Call declined' : status === 'missed' ? (call?.outgoing ? 'No answer' : 'Missed call') : 'Call ended'
    : incoming ? 'Incoming voice call'
    : status === 'ringing' ? 'Ringing…'
    : connected ? clock(seconds)
    : 'Connecting…';

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.who}>
        {call ? <Avatar path={call.avatar_path} name={call.name} size={120} /> : null}
        <Text style={styles.name}>{call?.name ?? ''}</Text>
        <Text style={styles.line}>{line}</Text>
        <ErrorText message={error} />
      </View>
      {call && !over ? (
        <View style={styles.buttons}>
          {incoming ? (
            <>
              <Round label="Decline" icon="close" color={Brand.red} onPress={hangUp} />
              <Round label="Accept" icon="call" color={Brand.green} onPress={accept} />
            </>
          ) : (
            <>
              {connected ? (
                <Round
                  label={muted ? 'Unmute' : 'Mute'}
                  icon={muted ? 'mic-off' : 'mic'}
                  color={muted ? Brand.gray : Brand.surface}
                  onPress={async () => {
                    await audio.current?.setMuted(!muted);
                    setMuted(!muted);
                  }}
                />
              ) : null}
              <Round label="Hang up" icon="call" turn color={Brand.red} onPress={hangUp} />
            </>
          )}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function Round({ label, icon, color, turn, onPress }: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  turn?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} style={styles.button} onPress={onPress}>
      <View style={[styles.circle, { backgroundColor: color }]}>
        <Ionicons name={icon} size={28} color={Brand.white} style={turn ? styles.turned : undefined} />
      </View>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.black, padding: 24 },
  who: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  name: { color: Brand.white, fontSize: 28, fontWeight: '700' },
  line: { color: Brand.silver, fontSize: 18 },
  buttons: { flexDirection: 'row', justifyContent: 'center', gap: 56, paddingBottom: 24 },
  button: { alignItems: 'center', gap: 8 },
  circle: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  turned: { transform: [{ rotate: '135deg' }] },
  label: { color: Brand.white, fontSize: 14 },
});
