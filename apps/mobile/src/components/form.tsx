import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';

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
        <ScrollView keyboardDismissMode="on-drag" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Field(props: TextInputProps) {
  return <TextInput placeholderTextColor={Brand.gray} {...props} style={[styles.input, props.multiline && styles.tall, props.style]} />;
}

/**
 * Saffron = ready. Grey = can't be pressed yet. A spinner while working. Green with a tick when done.
 * Pressing it makes it brighter and slightly smaller so you can feel the click.
 */
export function Button({ label, onPress, busy, disabled, done }: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  done?: boolean;
}) {
  const blocked = !!(busy || disabled || done);
  const idle = !!disabled && !busy && !done;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      onPress={onPress}
      disabled={blocked}
      style={({ pressed }) => [styles.button, done && styles.done, idle && styles.idle, pressed && !blocked && styles.pressed]}>
      {busy ? (
        <ActivityIndicator color={Brand.onSaffron} />
      ) : (
        <Text style={[styles.buttonText, idle && styles.idleText]}>{done ? `✓ ${label}` : label}</Text>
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

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.page },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    padding: 24,
    gap: 16,
    // Over a picture the form is its own pane of glass, in the middle.
    ...(Brand.picture ? { flexGrow: 0, width: '94%' as const, marginVertical: 'auto' as const, borderRadius: 28, backgroundColor: Brand.sheet } : {}),
  },
  title: { color: Brand.text, fontSize: 32, fontWeight: '700' },
  subtitle: { color: Brand.gray, fontSize: 16, lineHeight: 22 },
  input: {
    backgroundColor: Brand.surface,
    color: Brand.text,
    borderRadius: 12,
    paddingHorizontal: 16,
    minHeight: 52,
    fontSize: 18,
  },
  tall: { paddingTop: 14, paddingBottom: 14 },
  button: {
    backgroundColor: Brand.saffron,
    borderRadius: 12,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: Brand.saffronBright },
  idle: { backgroundColor: Brand.raised },
  idleText: { color: Brand.gray },
  done: { backgroundColor: Brand.green },
  buttonText: { color: Brand.onSaffron, fontSize: 16, fontWeight: '700' },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: Brand.text, fontSize: 15 },
  linkOff: { color: Brand.gray },
  error: { color: Brand.danger, fontSize: 14, ...(Brand.picture ? { alignSelf: 'flex-start' as const, backgroundColor: Brand.sheet, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, overflow: 'hidden' as const } : {}) },
}));
