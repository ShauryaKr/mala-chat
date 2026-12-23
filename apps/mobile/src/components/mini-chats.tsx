import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useGlobalSearchParams, usePathname } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ChatView } from '@/components/chat-view';
import { Brand, themed, ink } from '@/constants/brand';
import { useDesktop } from '@/lib/layout';
import { keepSame } from '@/lib/lists';
import { useLiveReload } from '@/lib/live';
import { closeMini, loadMiniChats, minimiseMini, openMini, pageChanged, useMiniChats, type MiniChat } from '@/lib/mini-chats';
import { supabase } from '@/lib/supabase';
import { badgeText, useUnread } from '@/lib/unread';

const WIDTH = 360;
const GAP = 12;
const MAX_OPEN = 3;
type About = Record<string, { path: string | null; unread: number }>;
type Listed = { conversation_id: string; avatar_path: string | null; unread: number; joined?: boolean };

const fullPage = (chat: MiniChat) =>
  router.push({ pathname: '/chat/[id]', params: { id: chat.id, name: chat.name, ...(chat.community ? { community: chat.community } : {}), ...(chat.group ? { group: chat.group } : {}) } });

function Face({ chat, about, size }: { chat: MiniChat; about: About; size: number }) {
  if (chat.group === '1') {
    return <View style={[styles.groupFace, { width: size, height: size, borderRadius: size * 0.3 }]}><Ionicons name="people" size={size * 0.5} color={Brand.accent} /></View>;
  }
  return <Avatar path={about[chat.id]?.path} name={chat.name} size={size} bucket={chat.community === '1' ? 'community-avatars' : 'avatars'} />;
}

/** Website, wide screens: the chats that follow you around, at the bottom right of every page. */
export function MiniChats({ user }: { user: string }) {
  const desktop = useDesktop();
  const { width, height } = useWindowDimensions();
  const path = usePathname();
  const params = useGlobalSearchParams<{ id?: string; name?: string; community?: string; group?: string }>();
  const chats = useMiniChats();
  const unread = useUnread();
  const [about, setAbout] = useState<About>({});
  const [over, setOver] = useState('');
  const onChat = path.startsWith('/chat/');
  const { id, name, community, group } = params;

  useEffect(() => {
    loadMiniChats(user);
    if (!desktop) return;
    pageChanged(path, onChat && id && path.includes(id) ? { id, name: name ?? 'Chat', community, group } : undefined);
  }, [user, desktop, path, onChat, id, name, community, group]);

  // Photos and unread counts for the squares and windows.
  const has = chats.length > 0;
  const hasCommunity = chats.some((c) => c.community === '1' && c.group !== '1');
  const load = useCallback(async () => {
    if (!has || !desktop) return;
    const [mine, places] = await Promise.all([
      supabase.rpc('chat_list'),
      hasCommunity ? supabase.rpc('list_communities', { p_query: null }) : Promise.resolve({ data: [] }),
    ]);
    const rows = [...((mine.data as Listed[] | null) ?? []), ...((places.data as Listed[] | null) ?? [])];
    // A community you have left (or been removed from) doesn't keep following you.
    rows.filter((r) => r.joined === false).forEach((r) => closeMini(r.conversation_id));
    setAbout(keepSame<About>(Object.fromEntries(rows.map((r) => [r.conversation_id, { path: r.avatar_path, unread: r.unread ?? 0 }]))));
  }, [has, hasCommunity, desktop]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, unread.messages, unread.communities]);
  useLiveReload(load);

  if (!desktop || !has || path.startsWith('/call/') || path.startsWith('/post/')) return null;
  // The chat whose own page (or info page) is open is not shown twice.
  const shown = chats.filter((c) => !path.includes(c.id));
  const room = Math.max(1, Math.min(MAX_OPEN, Math.floor((width - 120 - 88) / (WIDTH + GAP))));
  const open = shown.filter((c) => c.open).slice(0, room);
  const squares = shown.filter((c) => !open.includes(c));
  const tall = Math.min(520, height - 90);
  return (
    <View pointerEvents="box-none" style={styles.dock}>
      {open.slice().reverse().map((chat) => (
        <View key={chat.id} style={[styles.window, { height: tall }]} accessibilityLabel={`Mini chat with ${chat.name}`}>
          <ChatView
            id={chat.id}
            name={chat.name}
            community={chat.community}
            group={chat.group}
            mini={{
              height: tall,
              face: <Face chat={chat} about={about} size={34} />,
              onFull: () => fullPage(chat),
              onMinimise: () => minimiseMini(chat.id),
              onClose: () => closeMini(chat.id),
            }}
          />
        </View>
      ))}
      {squares.length ? (
        <View pointerEvents="box-none" style={styles.squares}>
          {squares.slice().reverse().map((chat) => {
            const count = about[chat.id]?.unread ?? 0;
            return (
              <View key={chat.id} {...({ onMouseEnter: () => setOver(chat.id), onMouseLeave: () => setOver('') } as object)}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Open mini chat with ${chat.name}${count ? `, ${count} unread` : ''}`} onPress={() => { setOver(''); openMini(chat.id); }} style={styles.square}>
                  <Face chat={chat} about={about} size={56} />
                </Pressable>
                {count > 0 ? <View pointerEvents="none" style={styles.badge}><Text style={styles.badgeText}>{badgeText(count)}</Text></View> : null}
                {over === chat.id ? (
                  <>
                    <View pointerEvents="none" style={styles.tip}><Text style={styles.tipText} numberOfLines={1}>{chat.name}</Text></View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Close mini chat with ${chat.name}`} onPress={() => closeMini(chat.id)} style={styles.shut}>
                      <Ionicons name="close" size={14} color={Brand.text} />
                    </Pressable>
                  </>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export type Mini = { height: number; face: ReactNode; onFull: () => void; onMinimise: () => void; onClose: () => void };

const styles = themed(() => StyleSheet.create({
  dock: { position: 'absolute', right: 20, bottom: 0, flexDirection: 'row', alignItems: 'flex-end', gap: GAP },
  window: {
    width: WIDTH,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: 'hidden',
    backgroundColor: Brand.base,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: ink(0.16),
    ...({ boxShadow: '0 12px 40px rgba(0,0,0,0.6)' } as object),
  },
  squares: { gap: 12, paddingBottom: 20 },
  square: { borderRadius: 17, ...({ boxShadow: '0 8px 22px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.18)' } as object) },
  groupFace: { alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.scheme === 'dark' ? '#1F1F24' : '#FFFFFF' },
  badge: { position: 'absolute', top: -6, left: -8, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: Brand.green, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: Brand.onSaffron, fontSize: 12, fontWeight: '800' },
  shut: { position: 'absolute', top: -8, right: -8, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.scheme === 'dark' ? '#3A3A40' : '#FFFFFF', borderWidth: 1, borderColor: ink(0.25) },
  tip: { position: 'absolute', right: 66, top: 12, maxWidth: 220, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: Brand.scheme === 'dark' ? 'rgba(31,31,36,0.96)' : 'rgba(255,255,255,0.96)' },
  tipText: { color: Brand.text, fontSize: 14, fontWeight: '600' },
}));
