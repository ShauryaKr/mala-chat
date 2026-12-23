import type { Session } from '@supabase/supabase-js';
import { NavTrail } from '@/lib/nav';
import { PresenceProvider } from '@/lib/presence';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';

import { AdminGate } from '@/components/admin-gate';
import { Button, ErrorText, LinkButton, Screen } from '@/components/form';
import { MiniChats } from '@/components/mini-chats';
import { SideMenu } from '@/components/side-menu';
import { WebCamera } from '@/components/web-camera';
import { IncomingCalls } from '@/components/incoming-calls';
import { LoginLimit } from '@/components/login-limit';
import { Brand } from '@/constants/brand';
import type { Login } from '@/lib/logins';
import { SessionContext, type Profile, type Settings } from '@/lib/session';
import { useSessionWatch } from '@/lib/session-watch';
import { HyperlocalProvider } from '@/lib/hyperlocal';
import { MENU_SPACE, useDesktop } from '@/lib/layout';
import { LiveProvider } from '@/lib/live';
import { UnreadProvider } from '@/lib/unread';
import { supabase } from '@/lib/supabase';
import { installWebFocusStyle } from '@/lib/web-focus';

function AppLayout() {
  // Pages that use the full width keep clear of the website's floating menu.
  const besideMenu = { contentStyle: { backgroundColor: Brand.black, paddingLeft: useDesktop() ? MENU_SPACE : 0 } };
  // undefined means "still loading"
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [loaded, setLoaded] = useState<{ userId: string; profile: Profile | null; settings: Settings }>();
  const [error, setError] = useState('');
  // Other logins of the same number, checked once per sign-in or app start.
  const [others, setOthers] = useState<{ userId: string; list: Login[] }>();
  const userId = session?.user.id;

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    let stopped = false;
    supabase.rpc('other_logins').then(({ data, error: failed }) => {
      // If this check itself fails, let the person in rather than lock them out.
      if (!stopped) setOthers({ userId, list: failed ? [] : ((data as Login[] | null) ?? []) });
    });
    return () => {
      stopped = true;
    };
  }, [userId]);

  const reloadProfile = useCallback(async () => {
    if (!userId) return;
    setError('');
    // Until the latest database update is applied, the bio column doesn't exist: fall back so the app still opens.
    const columns = 'id, display_name, language, avatar_path';
    const [first, hidden] = await Promise.all([
      supabase.from('profiles').select(`${columns}, bio, username`).eq('id', userId).maybeSingle(),
      supabase.from('profile_private').select('*').eq('user_id', userId).maybeSingle(),
    ]);
    const found = first.error ? await supabase.from('profiles').select(columns).eq('id', userId).maybeSingle() : first;
    const failed = found.error ?? hidden.error;
    if (failed) return setError(failed.message);
    if (!found.data) {
      // The account may have been deleted on another device.
      const { error: gone } = await supabase.auth.getUser();
      if (gone?.status && gone.status < 500) return void supabase.auth.signOut({ scope: 'local' });
    }
    setLoaded({
      userId,
      profile: found.data ? ({ bio: null, username: null, ...found.data } as Profile) : null,
      settings: { email: null, auto_translate: null, understood: [], photo_visibility: 'everyone', number_only: false, private_account: false, who_can_message: 'everyone', group_add: 'everyone', read_receipts: 'read', last_seen_mode: 'exact', ...(hidden.data as Partial<Settings> | null) },
    });
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reloadProfile();
  }, [reloadProfile]);

  const ready = session !== undefined && (!userId || (loaded?.userId === userId && others?.userId === userId));
  const profile = userId && loaded?.userId === userId ? loaded.profile : null;

  const settings = (loaded?.userId === userId && loaded?.settings) || { email: null, auto_translate: null, understood: [], photo_visibility: 'everyone', number_only: false, private_account: false, who_can_message: 'everyone', group_add: 'everyone', read_receipts: 'read', last_seen_mode: 'exact' };

  const saveSettings = useCallback(
    async (changes: Partial<Settings> & { terms_accepted_at?: string }) => {
      if (!userId) return 'Not signed in';
      const { data, error: failed } = await supabase
        .from('profile_private')
        .upsert({ user_id: userId, ...changes })
        .select('*')
        .single();
      if (failed) return failed.message;
      setLoaded((current) => current && { ...current, settings: { photo_visibility: 'everyone', number_only: false, private_account: false, who_can_message: 'everyone', group_add: 'everyone', read_receipts: 'read', last_seen_mode: 'exact', understood: [], ...(data as Partial<Settings>) } as Settings });
      return null;
    },
    [userId],
  );

  // Once in (not while choosing which other logins to end), notice if this login gets ended.
  const blocked = !!userId && others?.userId === userId && others.list.length > 0;
  useSessionWatch(!!userId && ready && !blocked);

  if (!ready) {
    return error ? (
      <Screen title="Couldn't load your profile" subtitle="Check your internet and try again.">
        <ErrorText message={error} />
        <Button label="Try again" onPress={reloadProfile} />
        <LinkButton label="Sign out" onPress={() => supabase.auth.signOut({ scope: 'local' })} />
      </Screen>
    ) : (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: Brand.black }}>
        <ActivityIndicator color={Brand.saffron} size="large" />
      </View>
    );
  }

  if (userId && others?.userId === userId && others.list.length > 0) {
    return <LoginLimit logins={others.list} onChange={(list) => setOthers({ userId, list })} />;
  }

  return (
    <SessionContext.Provider value={{ session, profile, settings, saveSettings, reloadProfile }}>
      <LiveProvider userId={profile?.id}>
      <PresenceProvider enabled={!!profile}>
      <UnreadProvider enabled={!!profile}>
      <HyperlocalProvider enabled={!!profile}>
      <ThemeProvider value={DarkTheme}>
        <StatusBar style="light" />
        <NavTrail />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Brand.black } }}>
          <Stack.Protected guard={!session}>
            <Stack.Screen name="sign-in" />
          </Stack.Protected>
          <Stack.Protected guard={!!session && !profile}>
            <Stack.Screen name="setup" />
          </Stack.Protected>
          <Stack.Protected guard={!!session && !!profile}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="requests" />
            <Stack.Screen name="restricted" />
            <Stack.Screen name="my-reports" />
            <Stack.Screen name="request/[id]" />
            <Stack.Screen name="notifications" />
            <Stack.Screen name="follow-requests" />
            <Stack.Screen name="follow-list/[id]" />
            <Stack.Screen name="post/[id]" />
            <Stack.Screen name="chat/[id]" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="edit-profile" />
            <Stack.Screen name="person/[id]" />
            <Stack.Screen name="community/new" />
            <Stack.Screen name="community/[id]" />
            <Stack.Screen name="chat-info/[id]" />
            <Stack.Screen name="chat-media/[id]" options={besideMenu} />
            <Stack.Screen name="chat-storage/[id]" options={besideMenu} />
            <Stack.Screen name="chat-sounds/[id]" />
            <Stack.Screen name="chat-search/[id]" />
            <Stack.Screen name="group/new" />
            <Stack.Screen name="group/[id]" />
            <Stack.Screen name="call/[id]" options={{ gestureEnabled: false }} />
          </Stack.Protected>
        </Stack>
        {Platform.OS === 'web' && profile ? (
          <>
            <SideMenu />
            <MiniChats user={profile.id} />
            <WebCamera />
          </>
        ) : null}
        {profile ? <IncomingCalls /> : null}
      </ThemeProvider>
      </HyperlocalProvider>
      </UnreadProvider>
      </PresenceProvider>
      </LiveProvider>
    </SessionContext.Provider>
  );
}

// On the website, nothing loads until the admin has passed the gate.

installWebFocusStyle();

export default function RootLayout() {
  return (
    <AdminGate>
      <AppLayout />
    </AdminGate>
  );
}
