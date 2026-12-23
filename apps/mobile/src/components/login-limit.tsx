import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, ErrorText, LinkButton, Screen } from '@/components/form';
import { Brand, themed } from '@/constants/brand';
import { describeLogin, timeAgo, type Login } from '@/lib/logins';
import { supabase } from '@/lib/supabase';

/**
 * Shown after signing in when the same number is signed in somewhere else.
 * Mala.chat allows one login per number: end each other login to continue here,
 * or cancel this new login.
 */
export function LoginLimit({ logins, onChange }: {
  logins: Login[];
  onChange: (remaining: Login[]) => void;
}) {
  const [ending, setEnding] = useState('');
  const [error, setError] = useState('');

  async function end(login: Login) {
    setEnding(login.id);
    setError('');
    const { data, error: failed } = await supabase.rpc('end_login', { p_session: login.id });
    setEnding('');
    if (failed || data === null) return setError('Couldn’t sign that device out. Check your internet and try again.');
    // data is false when it was already gone, which is just as good.
    onChange(logins.filter((other) => other.id !== login.id));
  }

  return (
    <Screen
      title="Signed in somewhere else"
      subtitle="Mala.chat allows one login per number. Sign out of the other login to continue here.">
      {logins.map((login) => (
        <View key={login.id} style={styles.row}>
          <View style={styles.text}>
            <Text style={styles.device}>{describeLogin(login.user_agent)}</Text>
            <Text style={styles.when}>Last active {timeAgo(login.last_active)}</Text>
          </View>
          <View style={styles.action}>
            <Button label="Sign out" onPress={() => end(login)} busy={ending === login.id} disabled={!!ending} />
          </View>
        </View>
      ))}
      <ErrorText message={error} />
      <LinkButton
        label="Don’t log in here"
        onPress={() => supabase.auth.signOut({ scope: 'local' })}
        disabled={!!ending}
      />
    </Screen>
  );
}

const styles = themed(() => StyleSheet.create({
  row: {
    backgroundColor: Brand.surface,
    borderRadius: 12,
    padding: 16,
    gap: 12,
  },
  text: { gap: 4 },
  device: { color: Brand.text, fontSize: 17, fontWeight: '600' },
  when: { color: Brand.gray, fontSize: 14 },
  action: { width: '100%' },
}));
