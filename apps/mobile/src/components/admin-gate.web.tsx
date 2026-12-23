import { type ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, ErrorText, Field, Screen } from '@/components/form';
import { Backdrop } from '@/components/backdrop';
import { GlassRing } from '@/components/glass-ring';
import { Shown } from '@/lib/boot';

const PASS_KEY = 'mala-admin-pass';
const GATE_URL = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/admin-gate`;

// Shown on the live website. On your own computer (localhost) it stays off,
// unless EXPO_PUBLIC_ADMIN_GATE=on is set.
const needed =
  process.env.EXPO_PUBLIC_ADMIN_GATE === 'on' ||
  !['localhost', '127.0.0.1'].includes(window.location.hostname);

const remember = (token: string | null) => {
  try {
    if (token) window.localStorage.setItem(PASS_KEY, token);
    else window.localStorage.removeItem(PASS_KEY);
  } catch {
    // Private windows may refuse storage. You'll just be asked again next time.
  }
};
const remembered = () => {
  try {
    return window.localStorage.getItem(PASS_KEY);
  } catch {
    return null;
  }
};

async function callGate(body: object): Promise<{ status: number; data: { ok?: boolean; token?: string; error?: string } }> {
  const response = await fetch(GATE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => ({})) };
}

/** Keeps everyone out of the website until the admin has signed in. */
export function AdminGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'locked' | 'open'>(needed ? 'checking' : 'open');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // A saved pass is checked with the server every time. Nothing is trusted from this browser.
  useEffect(() => {
    if (!needed) return;
    const saved = remembered();
    if (!saved) return setState('locked');
    callGate({ action: 'check', token: saved })
      .then(({ data }) => {
        if (!data.ok) remember(null);
        setState(data.ok ? 'open' : 'locked');
      })
      .catch(() => setState('locked'));
  }, []);

  async function signIn() {
    setBusy(true);
    setError('');
    try {
      const { status, data } = await callGate({ action: 'login', username, password });
      if (data.token) {
        remember(data.token);
        setPassword('');
        return setState('open');
      }
      setError(data.error ?? (status >= 500 ? 'Try again in a moment.' : 'Could not sign in.'));
    } catch {
      setError('Couldn’t connect. Check your internet.');
    } finally {
      setBusy(false);
    }
  }

  if (state === 'open') return <>{children}</>;
  if (state === 'checking') {
    return (
      <Backdrop>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><GlassRing /></View>
      </Backdrop>
    );
  }
  return (
    <Backdrop>
    <Shown />
    <Screen title="Mala.chat" subtitle="Private test version. Sign in as admin to continue.">
      <Field
        placeholder="Admin username"
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        accessibilityLabel="Admin username"
      />
      <Field
        placeholder="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        accessibilityLabel="Password"
        onSubmitEditing={signIn}
      />
      <ErrorText message={error} />
      <Button label="Continue" onPress={signIn} busy={busy} disabled={!username || !password} />
    </Screen>
    </Backdrop>
  );
}
