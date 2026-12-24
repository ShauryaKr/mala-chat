import type { Session } from '@supabase/supabase-js';
import { NavTrail } from '@/lib/nav';
import { PresenceProvider } from '@/lib/presence';
import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { Backdrop } from '@/components/backdrop';
import { AdminGate } from '@/components/admin-gate';
import { Button, ErrorText, LinkButton, Screen } from '@/components/form';
import { BootCover, GlassRing } from '@/components/glass-ring';
import { MiniChats } from '@/components/mini-chats';
import { SideMenu } from '@/components/side-menu';
import { WebCamera } from '@/components/web-camera';
import { IncomingCalls } from '@/components/incoming-calls';
import { LoginLimit } from '@/components/login-limit';
import { Brand } from '@/constants/brand';
import type { Login } from '@/lib/logins';
import { SessionContext, type Profile, type Settings } from '@/lib/session';
import { useForgetPosts } from '@/lib/posts';
import { useForgetStories } from '@/lib/stories';
import { useSessionWatch } from '@/lib/session-watch';
import { Shown } from '@/lib/boot';
import { HyperlocalProvider } from '@/lib/hyperlocal';
import { chooseTheme, isChoice, ThemeRoot } from '@/lib/theme';
import { LiveProvider } from '@/lib/live';
import { UnreadProvider } from '@/lib/unread';
import { copiesBelongTo, copyTime, eraseCopies, readCopy, saveCopy } from '@/lib/saved-copy';
import { supabase } from '@/lib/supabase';
import { warmPages } from '@/lib/warm-pages';
import { installWebFocusStyle } from '@/lib/web-focus';
import { installWebPress } from '@/lib/web-press';

function AppLayout() {
  // undefined means "still loading"
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [loaded, setLoaded] = useState<{ userId: string; profile: Profile | null; settings: Settings }>();
  const [error, setError] = useState('');
  // Other logins of the same number, checked once per sign-in or app start.
  const [others, setOthers] = useState<{ userId: string; list: Login[] }>();
  const userId = session?.user.id;

  useEffect(() => {
    const know = (next: Session | null) => {
      // Before any page is drawn: copies on this device are only ever shown to the person they belong to.
      if (next) copiesBelongTo(next.user.id);
      else eraseCopies();
      setSession(next);
    };
    supabase.auth.getSession().then(({ data }) => know(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => know(next));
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

  // What this device knows of me from last time, so the app opens without waiting. The server's answer replaces it.
  const [seen, setSeen] = useState<string>();
  if (userId && seen !== userId) {
    setSeen(userId);
    const copy = readCopy<{ profile: Profile; settings: Settings }>('me');
    if (copy?.profile?.id === userId) setLoaded({ userId, ...copy });
  }
  const known = loaded?.userId === userId && !!loaded?.profile;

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

  // The look saved in the account wins over the one kept on this device, so all devices match.
  const savedTheme = loaded?.userId === userId ? loaded?.settings.theme : undefined;
  useEffect(() => {
    if (isChoice(savedTheme)) chooseTheme(savedTheme);
  }, [savedTheme]);

  // A copy exists only where this person was already let in, so then nobody waits for the check of other logins.
  const allowed = others?.userId === userId || (others === undefined && copyTime('me') > 0);
  const ready = session !== undefined && (!userId || (loaded?.userId === userId && allowed));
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
  useEffect(() => {
    if (userId && loaded?.userId === userId && loaded.profile && others?.userId === userId && !blocked) saveCopy('me', { profile: loaded.profile, settings: loaded.settings });
  }, [userId, loaded, others, blocked]);
  useEffect(() => {
    if (known && !blocked) return warmPages();
  }, [known, blocked]);
  useForgetPosts(userId);
  useForgetStories(userId);

  if (!ready) {
    return error ? (
      <Backdrop><Shown /><Screen title="Couldn't load your profile" subtitle="Check your internet and try again.">
        <ErrorText message={error} />
        <Button label="Try again" onPress={reloadProfile} />
        <LinkButton label="Sign out" onPress={() => supabase.auth.signOut({ scope: 'local' })} />
      </Screen></Backdrop>
    ) : (
      <Backdrop>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><GlassRing /></View>
      </Backdrop>
    );
  }

  if (userId && others?.userId === userId && others.list.length > 0) {
    return <Backdrop><Shown /><LoginLimit logins={others.list} onChange={(list) => setOthers({ userId, list })} /></Backdrop>;
  }

  return (
    <SessionContext.Provider value={{ session, profile, settings, saveSettings, reloadProfile }}>
      <LiveProvider userId={profile?.id}>
      <PresenceProvider enabled={!!profile}>
      <UnreadProvider enabled={!!profile}>
      <HyperlocalProvider enabled={!!profile}>
      <ThemeRoot>
        <Pages signedIn={!!session} profile={profile} />
      </ThemeRoot>
      </HyperlocalProvider>
      </UnreadProvider>
      </PresenceProvider>
      </LiveProvider>
    </SessionContext.Provider>
  );
}

/** All pages and what floats over them. Drawn again from scratch when the look changes. */
function Pages({ signedIn, profile }: { signedIn: boolean; profile: Profile | null }) {
  return (
    <>
    <Shown />
    <NavTrail />
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Brand.base } }}
      // Every page sits on the look's picture.
      screenLayout={({ children }) => <Backdrop>{children}</Backdrop>}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !profile}>
        <Stack.Screen name="setup" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !!profile}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="requests" />
        <Stack.Screen name="restricted" />
        <Stack.Screen name="saved" />
        <Stack.Screen name="my-reports" />
        <Stack.Screen name="request/[id]" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="follow-requests" />
        <Stack.Screen name="follow-list/[id]" />
        <Stack.Screen name="post/[id]" />
        <Stack.Screen name="reel/[id]" />
        <Stack.Screen name="create" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="stories/[user]" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="story/[id]" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="close-friends" />
        <Stack.Screen name="chat/[id]" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="appearance" />
        <Stack.Screen name="edit-profile" />
        <Stack.Screen name="person/[id]" />
        <Stack.Screen name="community/new" />
        <Stack.Screen name="community/[id]" />
        <Stack.Screen name="chat-info/[id]" />
        <Stack.Screen name="chat-media/[id]" />
        <Stack.Screen name="chat-storage/[id]" />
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
        <WebCamera />
      </>
    ) : null}
    {profile ? <MiniChats user={profile.id} /> : null}
    {profile ? <IncomingCalls /> : null}
    </>
  );
}

// On the website, nothing loads until the admin has passed the gate.

installWebFocusStyle();
installWebPress();

export default function RootLayout() {
  return (
    <AdminGate>
      <AppLayout />
      <BootCover />
    </AdminGate>
  );
}
