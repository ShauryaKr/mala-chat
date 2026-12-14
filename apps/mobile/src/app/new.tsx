import { router } from 'expo-router';
import type { CountryCode } from 'libphonenumber-js';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, ErrorText } from '@/components/form';
import { Page } from '@/components/page';
import { PhoneInput, toPhone } from '@/components/phone-input';
import { supabase } from '@/lib/supabase';

export default function NewChat() {
  const [country, setCountry] = useState<CountryCode>('IN');
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const phone = toPhone(number, country);

  async function start() {
    if (!phone) return;
    setBusy(true);
    setError('');
    try {
      const found = await supabase.rpc('find_user_by_phone', { p_phone: phone });
      if (found.error) return setError(found.error.message);
      const person = (found.data as { id: string; display_name: string }[])[0];
      if (!person) return setError('No Mala.chat user with that number.');
      const started = await supabase.rpc('start_conversation', { other: person.id });
      if (started.error) return setError(started.error.message);
      router.replace({ pathname: '/chat/[id]', params: { id: started.data as string, name: person.display_name } });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="New chat" back>
      <View style={{ gap: 16, paddingTop: 16 }}>
        <PhoneInput country={country} number={number} onCountry={setCountry} onNumber={setNumber} />
        <ErrorText message={error} />
        <Button label="Start chat" onPress={start} busy={busy} disabled={!phone} />
      </View>
    </Page>
  );
}
