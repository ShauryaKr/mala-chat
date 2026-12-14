import type { Session } from '@supabase/supabase-js';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Button, ErrorText, LinkButton, Screen } from '@/components/form';
import { Brand } from '@/constants/brand';
import { SessionContext, type Profile } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function RootLayout() {
  // undefined means "still loading"
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [loaded, setLoaded] = useState<{ userId: string; profile: Profile | null }>();
  const [error, setError] = useState('');
  const userId = session?.user.id;

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const reloadProfile = useCallback(async () => {
    if (!userId) return;
    setError('');
    const { data, error: failed } = await supabase
      .from('profiles')
      .select('id, display_name, language')
      .eq('id', userId)
      .maybeSingle();
    if (failed) setError(failed.message);
    else setLoaded({ userId, profile: data as Profile | null });
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reloadProfile();
  }, [reloadProfile]);

  const ready = session !== undefined && (!userId || loaded?.userId === userId);
  const profile = userId && loaded?.userId === userId ? loaded.profile : null;

  if (!ready) {
    return error ? (
      <Screen title="Couldn't load your profile" subtitle="Check your internet and try again.">
        <ErrorText message={error} />
        <Button label="Try again" onPress={reloadProfile} />
        <LinkButton label="Sign out" onPress={() => supabase.auth.signOut()} />
      </Screen>
    ) : (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: Brand.black }}>
        <ActivityIndicator color={Brand.red} size="large" />
      </View>
    );
  }

  return (
    <SessionContext.Provider value={{ session, profile, reloadProfile }}>
      <ThemeProvider value={DarkTheme}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Brand.black } }}>
          <Stack.Protected guard={!session}>
            <Stack.Screen name="sign-in" />
          </Stack.Protected>
          <Stack.Protected guard={!!session && !profile}>
            <Stack.Screen name="setup" />
          </Stack.Protected>
          <Stack.Protected guard={!!session && !!profile}>
            <Stack.Screen name="index" />
            <Stack.Screen name="new" />
            <Stack.Screen name="chat/[id]" />
          </Stack.Protected>
        </Stack>
      </ThemeProvider>
    </SessionContext.Provider>
  );
}
