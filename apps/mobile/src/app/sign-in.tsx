import { useEffect, useState } from 'react';

import { Button, ErrorText, Field, LinkButton, Screen } from '@/components/form';
import { supabase } from '@/lib/supabase';

export default function SignIn() {
  const [number, setNumber] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const phone = `+91${number}`;
  const validNumber = /^[6-9]\d{9}$/.test(number);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function sendCode() {
    setBusy(true);
    setError('');
    const { error: failed } = await supabase.auth.signInWithOtp({ phone });
    setBusy(false);
    if (failed) return setError(failed.message);
    setSent(true);
    setWait(60);
  }

  async function verify() {
    setBusy(true);
    setError('');
    const { error: failed } = await supabase.auth.verifyOtp({ phone, token: code, type: 'sms' });
    setBusy(false);
    // On success the layout sees the new session and changes screen.
    if (failed) setError(failed.message);
  }

  if (!sent) {
    return (
      <Screen title="Mala.chat" subtitle="Enter your 10-digit mobile number (+91).">
        <Field
          value={number}
          onChangeText={(text) => setNumber(text.replace(/\D/g, '').slice(0, 10))}
          placeholder="Mobile number"
          keyboardType="number-pad"
          autoComplete="tel"
          accessibilityLabel="Mobile number"
        />
        <ErrorText message={error} />
        <Button label="Send OTP" onPress={sendCode} busy={busy} disabled={!validNumber} />
      </Screen>
    );
  }

  return (
    <Screen title="Enter OTP" subtitle={`Enter the 6-digit code for ${phone}.`}>
      <Field
        value={code}
        onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, 6))}
        placeholder="6-digit code"
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        accessibilityLabel="One-time code"
      />
      <ErrorText message={error} />
      <Button label="Verify" onPress={verify} busy={busy} disabled={code.length !== 6} />
      <LinkButton
        label={wait > 0 ? `Resend in ${wait}s` : 'Resend OTP'}
        onPress={sendCode}
        disabled={wait > 0 || busy}
      />
      <LinkButton
        label="Change number"
        onPress={() => {
          setSent(false);
          setCode('');
          setError('');
        }}
      />
    </Screen>
  );
}
