import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';

import { Button, LinkButton } from '@/components/form';
import { Brand } from '@/constants/brand';
import { clock, languageName, TRANSLATION_WARNING } from '@/lib/calls';
import { supabase } from '@/lib/supabase';

type Peer = { name: string; language: string; differ: boolean; seconds_left: number };

/** Starts a call. If the other person's language differs, asks about translation first. */
export function useStartCall(onError: (message: string) => void) {
  const [ask, setAsk] = useState<Peer & { conversation: string }>();

  async function ring(conversation: string, consent: boolean) {
    setAsk(undefined);
    const { data, error } = await supabase.rpc('start_call', { p_conversation: conversation, p_consent: consent });
    if (error) return onError(error.message);
    router.push({ pathname: '/call/[id]', params: { id: data as string } });
  }

  async function start(conversation: string) {
    onError('');
    const { data, error } = await supabase.rpc('chat_peer', { p_conversation: conversation });
    const peer = (data as Peer[] | null)?.[0];
    if (error || !peer) return onError(error?.message ?? 'You can’t call this person.');
    if (peer.differ) setAsk({ ...peer, conversation });
    else await ring(conversation, false);
  }

  const free = (ask?.seconds_left ?? 0) > 0;
  const modal = (
    <Modal visible={!!ask} transparent animationType="fade" onRequestClose={() => setAsk(undefined)}>
      <View style={styles.shade}>
        {ask ? (
          <View style={styles.card}>
            <Text style={styles.title}>{free ? 'Translate this call?' : 'No free translation left today'}</Text>
            <Text style={styles.text}>
              {ask.name} speaks {languageName(ask.language)}.{' '}
              {free
                ? `With translation, your voices are processed by Google’s Gemini AI. You have ${clock(ask.seconds_left)} free translated minutes left today.`
                : 'You can still call without translation.'}
            </Text>
            {free ? <Text style={styles.warning}>{TRANSLATION_WARNING}</Text> : null}
            {free ? <Button label="Call with translation" onPress={() => ring(ask.conversation, true)} /> : null}
            <Button label="Call without translation" onPress={() => ring(ask.conversation, false)} />
            <LinkButton label="Cancel" onPress={() => setAsk(undefined)} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
  return { start, modal };
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 20, gap: 12, width: '100%', maxWidth: 420, alignSelf: 'center' },
  title: { color: Brand.white, fontSize: 20, fontWeight: '700' },
  text: { color: Brand.white, fontSize: 16 },
  warning: { color: Brand.gray, fontSize: 13 },
});
