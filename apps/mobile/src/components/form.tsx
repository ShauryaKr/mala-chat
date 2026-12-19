import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Brand } from '@/constants/brand';

export function Screen({ title, subtitle, children }: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'web' ? undefined : 'padding'}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Field(props: TextInputProps) {
  return <TextInput placeholderTextColor={Brand.gray} {...props} style={[styles.input, props.style]} />;
}

export function Button({ label, onPress, busy, disabled }: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [styles.button, pressed && styles.pressed, off && styles.off]}>
      {busy ? (
        <ActivityIndicator color={Brand.onSaffron} />
      ) : (
        <Text style={styles.buttonText}>{label}</Text>
      )}
    </Pressable>
  );
}

export function LinkButton({ label, onPress, disabled }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={styles.link}>
      <Text style={[styles.linkText, disabled && styles.linkOff]}>{label}</Text>
    </Pressable>
  );
}

export function ErrorText({ message }: { message: string }) {
  return message ? <Text style={styles.error} accessibilityRole="alert">{message}</Text> : null;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.black },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    padding: 24,
    gap: 16,
  },
  title: { color: Brand.white, fontSize: 32, fontWeight: '700' },
  subtitle: { color: Brand.gray, fontSize: 16, lineHeight: 22 },
  input: {
    backgroundColor: Brand.surface,
    color: Brand.white,
    borderRadius: 12,
    paddingHorizontal: 16,
    minHeight: 52,
    fontSize: 18,
  },
  button: {
    backgroundColor: Brand.saffron,
    borderRadius: 12,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: Brand.saffronBright },
  off: { opacity: 0.5 },
  buttonText: { color: Brand.onSaffron, fontSize: 16, fontWeight: '700' },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: Brand.white, fontSize: 15 },
  linkOff: { color: Brand.gray },
  error: { color: Brand.danger, fontSize: 14 },
});
