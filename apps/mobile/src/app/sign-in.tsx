import type { CountryCode } from 'libphonenumber-js';
import { useEffect, useState } from 'react';

import { Button, ErrorText, Field, LinkButton, Screen } from '@/components/form';
import { PhoneInput, toPhone } from '@/components/phone-input';
import { setNotice, useNotice } from '@/lib/notice';
import { supabase } from '@/lib/supabase';

export default function SignIn() {
  const [country, setCountry] = useState<CountryCode>('IN');
  const [number, setNumber] = useState('');
  const [mode, setMode] = useState<'in' | 'up'>();
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const notice = useNotice();
  const phone = toPhone(number, country);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function sendCode() {
    if (!phone) return;
    setBusy(true);
    setError('');
    const { error: failed } = await supabase.auth.signInWithOtp({ phone });
    setBusy(false);
    if (failed) return setError(failed.message);
    setSent(true);
    setWait(60);
  }

  async function verify() {
    if (!phone) return;
    setBusy(true);
    setError('');
    const { error: failed } = await supabase.auth.verifyOtp({ phone, token: code, type: 'sms' });
    setBusy(false);
    // On success the layout sees the new session and changes screen.
    if (failed) setError(failed.message);
  }

  if (!mode) {
    return (
      <Screen title="Mala.chat" subtitle={notice || 'Chat in your own language.'}>
        <Button label="Sign in" onPress={() => { setNotice(''); setMode('in'); }} />
        <Button label="Sign up" onPress={() => { setNotice(''); setMode('up'); }} />
      </Screen>
    );
  }

  if (!sent) {
    return (
      <Screen title={mode === 'in' ? 'Sign in' : 'Sign up'} subtitle="Choose your country and enter your mobile number.">
        <PhoneInput country={country} number={number} onCountry={setCountry} onNumber={setNumber} />
        <ErrorText message={error} />
        <Button label="Send OTP" onPress={sendCode} busy={busy} disabled={!phone} />
        <LinkButton label="Back" onPress={() => { setMode(undefined); setError(''); }} />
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
