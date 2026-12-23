import { StyleSheet, Text } from 'react-native';

import { Field } from '@/components/form';
import { Brand, themed } from '@/constants/brand';
import { USERNAME_MAX, useUsernameCheck } from '@/lib/username';

/** The username box with a live "available / taken" line under it. `onValue` gets the cleaned username. */
export function UsernameField({ value, onChangeText, check }: {
  value: string;
  onChangeText: (text: string) => void;
  check: ReturnType<typeof useUsernameCheck>;
}) {
  const { state, problem } = check;
  const line =
    state === 'invalid' ? problem
    : state === 'checking' ? 'Checking…'
    : state === 'own' ? 'This is your current username'
    : state === 'available' ? `@${check.value} is available`
    : state === 'taken' ? `@${check.value} isn’t available`
    : state === 'unknown' ? 'Couldn’t check. Check your internet.'
    : '1–25 characters: letters, numbers, dots and underscores. People find you by this.';
  return (
    <>
      <Field
        value={value}
        onChangeText={onChangeText}
        placeholder="Username"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={USERNAME_MAX + 1}
        accessibilityLabel="Username"
      />
      <Text style={[styles.line, (state === 'invalid' || state === 'taken') && styles.bad, state === 'available' && styles.good]}>{line}</Text>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  line: { color: Brand.gray, fontSize: 13, marginTop: -8 },
  bad: { color: Brand.danger },
  good: { color: Brand.green },
}));
