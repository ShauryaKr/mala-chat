import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable } from '@/components/pressable';
import { goBack } from '@/lib/nav';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, LinkButton } from '@/components/form';
import { Brand, themed } from '@/constants/brand';
import { canUseSpeaker, joinCall, type CallAudio } from '@/lib/call-audio';
import { clock, languageName, TRANSLATION_WARNING, type Call, type CallState } from '@/lib/calls';
import { useRinger } from '@/lib/ringer';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const RING_SECONDS = 45;
// Icons on these fills are dark, so they stay readable.
/** Icon colour that reads on each button fill. */
const iconOn = (fill: string) => (fill === Brand.dangerFill ? Brand.onPhoto : fill === Brand.raised ? Brand.text : fill === Brand.gray && Brand.scheme === 'light' ? Brand.onPhoto : Brand.onSaffron);

function leaveScreen() {
  goBack('/chats');
}

export default function CallScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [call, setCall] = useState<Call>();
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [state, setState] = useState<CallState>();
  const [translatorHere, setTranslatorHere] = useState(false);
  const [translatorSpeaking, setTranslatorSpeaking] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const me = useSession().profile!.id;
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const audio = useRef<CallAudio>(undefined);
  const gone = useRef(false);

  const refresh = useCallback(async () => {
    const [list, current] = await Promise.all([
      supabase.rpc('call_list', { p_call: id }),
      supabase.rpc('call_state', { p_call: id }),
    ]);
    const found = (list.data as Call[] | null)?.[0];
    if (found) setCall(found);
    if (current.data) setState(current.data as CallState);
  }, [id]);

  /** Makes a change, then tells the translator about it. */
  const change = useCallback(
    async (name: 'set_translation' | 'take_turn', args: { p_on?: boolean } = {}) => {
      const { error: failed } = await supabase.rpc(name, { p_call: id, ...args });
      if (failed) return setError(failed.message);
      await refresh();
      await supabase.functions.invoke('call-token', { body: { call_id: id, action: 'sync' } });
    },
    [id, refresh],
  );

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
        const joined = await joinCall({
          url: data.url,
          token: data.token,
          onPeerLeft: hangUp,
          onTranslator: setTranslatorHere,
          onTranslatorSpeaking: setTranslatorSpeaking,
        });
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

  const translating = !!state?.translate && !over;
  const myTurn = translating && state?.speaker === me;
  // While translating, only the person whose turn it is can be heard.
  const micOff = muted || (translating && !myTurn);

  useEffect(() => {
    if (!connected) return;
    audio.current?.setTranslating(translating);
    audio.current?.setMuted(micOff);
  }, [connected, translating, micOff]);

  useEffect(() => {
    if (!translating) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [translating]);

  // Don't use up free minutes if the translator never arrives.
  useEffect(() => {
    if (!connected || !translating || translatorHere) return;
    const timer = setTimeout(() => {
      setError('The translator isn’t available. Continuing without translation.');
      change('set_translation', { p_on: false });
    }, 15000);
    return () => clearTimeout(timer);
  }, [connected, translating, translatorHere, change]);

  async function accept(consent: boolean) {
    setError('');
    const { data } = await supabase.rpc('answer_call', { p_call: id, p_consent: consent });
    if (!data) setError('This call is no longer ringing.');
    await refresh();
  }

  const incoming = status === 'ringing' && !call?.outgoing;
  useRinger(incoming && !over);
  const name = call?.name ?? '';
  // Ask the person being called only if the caller wants translation.
  const offered = incoming && !!state?.differ && !!state.they_agreed && state.seconds_left > 0;
  const asked = status === 'active' && !!state && !state.translate && state.they_agreed && !state.i_agreed;
  const waiting = status === 'active' && !!state && !state.translate && state.i_agreed && !state.they_agreed;
  const freeLeft = !state ? 0 : translating ? Math.max(0, ((state.until ?? 0) - now) / 1000) : state.seconds_left;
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
        {call && state?.differ ? <Text style={styles.small}>Speaks {languageName(call.language)}</Text> : null}
        <Text style={styles.line}>{line}</Text>
        {offered ? (
          <Text style={styles.note}>
            {name} wants to translate this call. Your voices will be processed by Gemini.
          </Text>
        ) : null}
        {translating ? (
          <Text style={styles.turn}>{myTurn ? 'Your turn. Speak now.' : `${name}’s turn. Listen.`}</Text>
        ) : null}
        {translating && connected && !translatorHere ? <Text style={styles.small}>Waiting for the translator…</Text> : null}
        {translating && state?.i_am_caller ? (
          <Text style={[styles.small, freeLeft <= 60 && styles.low]}>
            {freeLeft <= 60 ? 'Less than a minute of free translation left: ' : 'Free translation left: '}
            {clock(freeLeft)}
          </Text>
        ) : null}
        {asked ? (
          <View style={styles.ask}>
            <Text style={styles.note}>
              {name} wants to turn translation on. Your voices will be processed by Gemini.
            </Text>
            <Button label="Agree and translate" onPress={() => change('set_translation', { p_on: true })} />
            <LinkButton label="Not now" onPress={() => change('set_translation', { p_on: false })} />
          </View>
        ) : null}
        {waiting ? <Text style={styles.small}>Waiting for {name} to agree…</Text> : null}
        {status === 'active' && state?.differ && freeLeft <= 0 ? (
          <Text style={styles.small}>No free translation left today. The call continues without it.</Text>
        ) : null}
        {translating || offered || asked ? <Text style={styles.warning}>{TRANSLATION_WARNING}</Text> : null}
        <ErrorText message={error} />
      </View>
      {offered ? (
        <View style={styles.choices}>
          <Button label="Accept with translation" onPress={() => accept(true)} />
          <Button label="Accept without translation" onPress={() => accept(false)} />
          <LinkButton label="Decline" onPress={hangUp} />
        </View>
      ) : call && !over ? (
        <View style={styles.buttons}>
          {incoming ? (
            <>
              <Round label="Decline" icon="close" color={Brand.dangerFill} onPress={hangUp} />
              <Round label="Accept" icon="call" color={Brand.green} onPress={() => accept(false)} />
            </>
          ) : (
            <>
              {status === 'active' && state?.differ && (translating || freeLeft > 0) ? (
                <Round
                  label={translating ? 'Translate on' : 'Translate'}
                  icon="language"
                  color={translating ? Brand.saffron : Brand.raised}
                  onPress={() => change('set_translation', { p_on: !translating })}
                />
              ) : null}
              {translating && !myTurn ? (
                // Waits for the current translation to finish playing.
                <Round
                  label={translatorSpeaking ? 'Wait…' : 'Take turn'}
                  icon="hand-left"
                  color={translatorSpeaking ? Brand.gray : Brand.green}
                  onPress={() => !translatorSpeaking && change('take_turn')}
                />
              ) : null}
              {connected && !(translating && !myTurn) ? (
                <Round
                  label={muted ? 'Unmute' : 'Mute'}
                  icon={muted ? 'mic-off' : 'mic'}
                  color={muted ? Brand.gray : Brand.raised}
                  onPress={async () => {
                    setMuted(!muted);
                  }}
                />
              ) : null}
              {connected && canUseSpeaker ? (
                <Round
                  label="Speaker"
                  icon="volume-high"
                  color={speaker ? Brand.gray : Brand.raised}
                  onPress={() => {
                    audio.current?.setSpeaker(!speaker);
                    setSpeaker(!speaker);
                  }}
                />
              ) : null}
              <Round label="Hang up" icon="call" turn color={Brand.dangerFill} onPress={hangUp} />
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
        <Ionicons name={icon} size={28} color={iconOn(color)} style={turn ? styles.turned : undefined} />
      </View>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.page, padding: 24 },
  who: { flex: 1, backgroundColor: Brand.sheet, borderRadius: 28, marginBottom: 20, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', gap: 12 },
  name: { color: Brand.text, fontSize: 28, fontWeight: '700' },
  line: { color: Brand.silver, fontSize: 18 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 16, paddingBottom: 24 },
  choices: { width: '100%', maxWidth: 420, alignSelf: 'center', gap: 12, paddingBottom: 24 },
  small: { color: Brand.gray, fontSize: 14, textAlign: 'center' },
  low: { color: Brand.warning },
  turn: { color: Brand.text, fontSize: 18, fontWeight: '600' },
  note: { color: Brand.text, fontSize: 15, textAlign: 'center', maxWidth: 420 },
  warning: { color: Brand.gray, fontSize: 12, textAlign: 'center', maxWidth: 420 },
  ask: { width: '100%', maxWidth: 420, gap: 8 },
  button: { alignItems: 'center', gap: 8 },
  circle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  turned: { transform: [{ rotate: '135deg' }] },
  label: { color: Brand.text, fontSize: 14 },
}));
