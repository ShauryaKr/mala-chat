import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useGlobalSearchParams, usePathname } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Animated, BackHandler, Keyboard, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, GroupFace } from '@/components/avatar';
import { ChatBubble } from '@/components/chat-bubble';
import { ChatView } from '@/components/chat-view';
import { Pressable } from '@/components/pressable';
import { Brand, ink, themed } from '@/constants/brand';
import { BUBBLE, freePlace, piles, settle, spread, toPx, toShare, type Area, type Spot } from '@/lib/bubble-layout';
import { tick } from '@/lib/haptics';
import { useKeyboardHeight } from '@/lib/keyboard';
import { MENU_SPACE, useDesktop } from '@/lib/layout';
import { keepSame } from '@/lib/lists';
import { useLiveReload } from '@/lib/live';
import { closeMini, loadMiniChats, minimiseMini, openMini, pageChanged, placeMini, useMiniChats, type MiniChat } from '@/lib/mini-chats';
import { supabase } from '@/lib/supabase';
import { useUnread } from '@/lib/unread';

const WIDTH = 360;
const GAP = 12;
const MAX_OPEN = 3;
const EDGE = 8;
/** Dropping a bubble this close to the ✕ at the bottom removes it. */
const CATCH = 74;
type About = Record<string, { path: string | null; unread: number }>;
type Listed = { conversation_id: string; avatar_path: string | null; unread: number; joined?: boolean };
export type Mini = { height: number; face: ReactNode; onFull: () => void; onMinimise: () => void; onClose: () => void };

const fullPage = (chat: MiniChat) =>
  router.push({ pathname: '/chat/[id]', params: { id: chat.id, name: chat.name, ...(chat.community ? { community: chat.community } : {}), ...(chat.group ? { group: chat.group } : {}) } });

function Face({ chat, about, size, round }: { chat: MiniChat; about: About; size: number; round?: boolean }) {
  if (chat.group === '1') {
    if (about[chat.id]?.path) return <GroupFace path={about[chat.id].path} name={chat.name} size={size} circle={round} />;
    return <View style={[styles.groupFace, { width: size, height: size, borderRadius: size * (round ? 0.5 : 0.3) }]}><Ionicons name="people" size={size * 0.5} color={Brand.accent} /></View>;
  }
  return <Avatar path={about[chat.id]?.path} name={chat.name} size={size} circle={round} bucket={chat.community === '1' ? 'community-avatars' : 'avatars'} />;
}

/** The chats that follow you around, on every page of the phone app and the website. */
export function MiniChats({ user }: { user: string }) {
  const desktop = useDesktop();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const path = usePathname();
  const params = useGlobalSearchParams<{ id?: string; name?: string; community?: string; group?: string }>();
  const chats = useMiniChats();
  const unread = useUnread();
  const [about, setAbout] = useState<About>({});
  const onChat = path.startsWith('/chat/');
  const { id, name, community, group } = params;

  useEffect(() => {
    loadMiniChats(user);
    pageChanged(path, onChat && id && path.includes(id) ? { id, name: name ?? 'Chat', community, group } : undefined, desktop);
  }, [user, desktop, path, onChat, id, name, community, group]);

  // Photos and unread counts.
  const has = chats.length > 0;
  const hasCommunity = chats.some((c) => c.community === '1' && c.group !== '1');
  const load = useCallback(async () => {
    if (!has) return;
    const [mine, places] = await Promise.all([
      supabase.rpc('chat_list'),
      hasCommunity ? supabase.rpc('list_communities', { p_query: null }) : Promise.resolve({ data: [] }),
    ]);
    const rows = [...((mine.data as Listed[] | null) ?? []), ...((places.data as Listed[] | null) ?? [])];
    // A community you have left (or been removed from) doesn't keep following you.
    rows.filter((r) => r.joined === false).forEach((r) => closeMini(r.conversation_id));
    setAbout(keepSame<About>(Object.fromEntries(rows.map((r) => [r.conversation_id, { path: r.avatar_path, unread: r.unread ?? 0 }]))));
  }, [has, hasCommunity]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, unread.messages, unread.communities]);
  useLiveReload(load);

  // The chat whose own page (or info page) is open is not shown twice. Calls and the photo viewer use the whole screen.
  const hidden = path.startsWith('/call/') || path.startsWith('/post/');
  const shown = hidden ? [] : chats.filter((c) => !path.includes(c.id));
  const room = desktop ? Math.max(1, Math.min(MAX_OPEN, Math.floor((width - 120 - 88) / (WIDTH + GAP)))) : 1;
  const open = shown.filter((c) => c.open).slice(0, room);
  const loose = shown.filter((c) => !open.includes(c));

  // ---- where the bubbles are
  const area: Area = {
    left: desktop ? MENU_SPACE : insets.left + EDGE,
    right: width - insets.right - (desktop ? 20 : EDGE),
    top: insets.top + (desktop ? 16 : 64),
    // Clear of the floating bar and the message box.
    bottom: height - (desktop ? 20 : insets.bottom + 92),
  };
  const spots: Spot[] = [];
  for (const chat of loose.slice().reverse()) {
    const placed = chat.y !== undefined;
    spots.push({ id: chat.id, right: chat.right ?? true, y: placed ? chat.y! : freePlace(spots, area, desktop ? 1 : 0.18) });
  }
  const groups = piles(spots, area);
  const [fanned, setFanned] = useState<string>();
  const [pulling, setPulling] = useState<string[]>([]);
  const [caught, setCaught] = useState(false);
  const [pull] = useState(() => new Animated.ValueXY());
  const [bases] = useState(() => new Map<string, Animated.ValueXY>());

  // On a phone the pop-up is over the page, and the other bubbles line up under it, so they never cover it.
  const popup = !desktop && open.length > 0;
  const popupTop = insets.top + (keyboard ? 6 : 56);
  const popupTall = Math.max(240, Math.min(keyboard ? height - keyboard - popupTop - 8 : Math.round(height * 0.6), height - popupTop - 20));
  const goals = new Map<string, { x: number; y: number; front: number; count?: number; still?: boolean; mates: string[] }>();
  if (popup) {
    spots.forEach((spot, i) => goals.set(spot.id, { x: width - EDGE - insets.right - BUBBLE - (spots.length - 1 - i) * (BUBBLE + 6), y: popupTop + popupTall + 14, front: 10, mates: [spot.id] }));
  } else {
    for (const pile of groups) {
      const fan = pile.length > 1 && pile.some((p) => p.id === fanned);
      const x = pile[0].right ? area.right - BUBBLE : area.left;
      const px = toPx(pile[0].y, area);
      const heights = fan ? spread(px, pile.length, area) : [];
      pile.forEach((spot, i) => {
        const top = i === pile.length - 1;
        const under = Math.min(2, pile.length - 1 - i);
        goals.set(spot.id, fan
          ? { x, y: heights[i], front: 20 + i, mates: [spot.id] }
          : { x: x + (pile[0].right ? -5 : 5) * under, y: px - 4 * under, front: 10 + i, still: !top, count: top && pile.length > 1 ? pile.length : undefined, mates: pile.map((p) => p.id) });
      });
    }
  }
  const baseOf = (chat: string) => {
    let base = bases.get(chat);
    if (!base) {
      const goal = goals.get(chat)!;
      // A new bubble slides in from the edge.
      base = new Animated.ValueXY({ x: goal.x > width / 2 ? width + 10 : -BUBBLE - 10, y: goal.y });
      bases.set(chat, base);
    }
    return base;
  };
  const plan = JSON.stringify([...goals].map(([chat, goal]) => [chat, Math.round(goal.x), Math.round(goal.y)]));
  useEffect(() => {
    const goal = JSON.parse(plan) as [string, number, number][];
    for (const [chat, x, y] of goal) {
      const base = bases.get(chat);
      if (base) Animated.spring(base, { toValue: { x, y }, friction: 8, tension: 70, useNativeDriver: false }).start();
    }
    const alive = new Set(goal.map(([chat]) => chat));
    for (const chat of bases.keys()) if (!alive.has(chat)) bases.delete(chat);
  }, [plan, bases]);

  // The ✕ that appears at the bottom while dragging.
  const bin = { x: width / 2, y: height - insets.bottom - 62 };
  const overBin = (chat: string, dx: number, dy: number) => {
    const goal = goals.get(chat);
    return !!goal && Math.hypot(goal.x + dx + BUBBLE / 2 - bin.x, goal.y + dy + BUBBLE / 2 - bin.y) < CATCH;
  };
  const dragOf = (chat: string) => {
    const mates = goals.get(chat)?.mates ?? [chat];
    return {
      onStart: () => {
        pull.setValue({ x: 0, y: 0 });
        mates.forEach((m) => bases.get(m)?.stopAnimation());
        setPulling(mates);
        tick();
      },
      onMove: (dx: number, dy: number) => {
        pull.setValue({ x: dx, y: dy });
        const now = overBin(chat, dx, dy);
        if (now !== caught) {
          setCaught(now);
          if (now) tick();
        }
      },
      onEnd: (dx: number, dy: number) => {
        const goal = goals.get(chat);
        // Bake the finger's movement into the bubbles' own place, then let them glide to the edge.
        for (const m of mates) {
          const base = bases.get(m) as unknown as { x: { __getValue: () => number }; y: { __getValue: () => number }; setValue: (v: { x: number; y: number }) => void } | undefined;
          base?.setValue({ x: base.x.__getValue() + dx, y: base.y.__getValue() + dy });
        }
        pull.setValue({ x: 0, y: 0 });
        setPulling([]);
        setCaught(false);
        if (!goal) return;
        if (overBin(chat, dx, dy)) return mates.forEach(closeMini);
        if (popup) return bounce();
        const right = goal.x + dx + BUBBLE / 2 > (area.left + area.right) / 2;
        const others = spots.filter((s) => !mates.includes(s.id));
        const y = toShare(settle(goal.y + dy, right, others, area), area);
        // Every bubble gets its place written down, so one being moved doesn't shift the ones that never were.
        for (const s of others) placeMini([s.id], s.right, s.y);
        placeMini(mates, right, y);
        setFanned(undefined);
        bounce();
      },
    };
  };
  // Back to where they belong even if that didn't change (let go right where it was).
  const bounce = () => {
    setTimeout(() => {
      for (const [chat, base] of bases) {
        const at = latestGoals.get(chat);
        if (at) Animated.spring(base, { toValue: at, friction: 8, tension: 70, useNativeDriver: false }).start();
      }
    }, 0);
  };
  const [latestGoals] = useState(() => new Map<string, { x: number; y: number }>());
  useEffect(() => {
    latestGoals.clear();
    for (const [chat, x, y] of JSON.parse(plan) as [string, number, number][]) latestGoals.set(chat, { x, y });
  }, [plan, latestGoals]);

  // Android's Back button closes the pop-up first.
  const top = popup ? open[0].id : undefined;
  useEffect(() => {
    if (!top || Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      minimiseMini(top);
      return true;
    });
    return () => back.remove();
  }, [top]);

  if (!shown.length) return null;
  const windowOf = (chat: MiniChat, tall: number) => (
    <ChatView
      key={chat.id}
      id={chat.id}
      name={chat.name}
      community={chat.community}
      group={chat.group}
      mini={{
        height: tall,
        face: <Face chat={chat} about={about} size={34} round />,
        onFull: () => {
          minimiseMini(chat.id);
          fullPage(chat);
        },
        onMinimise: () => {
          Keyboard.dismiss();
          minimiseMini(chat.id);
        },
        onClose: () => closeMini(chat.id),
      }}
    />
  );
  const tall = Math.min(520, height - 90);
  // The windows leave room for bubbles standing at the bottom right.
  const besideBubbles = groups.some((p) => p[0].right && toPx(p[0].y, area) + BUBBLE > height - tall);
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {desktop && open.length ? (
        <View pointerEvents="box-none" style={[styles.dock, { right: besideBubbles ? 20 + BUBBLE + 14 : 20 }]}>
          {open.slice().reverse().map((chat) => (
            <View key={chat.id} style={[styles.window, { height: tall }]} accessibilityLabel={`Mini chat with ${chat.name}`}>{windowOf(chat, tall)}</View>
          ))}
        </View>
      ) : null}
      {popup ? (
        <>
          <Pressable accessibilityLabel="Minimise chat window" style={styles.dim} onPress={() => { Keyboard.dismiss(); minimiseMini(open[0].id); }} />
          <View style={[styles.popup, { top: popupTop, height: popupTall, left: EDGE + insets.left, right: EDGE + insets.right }]} accessibilityLabel={`Mini chat with ${open[0].name}`}>
            <View style={styles.popupInside}>{windowOf(open[0], popupTall)}</View>
          </View>
        </>
      ) : null}
      {fanned && !popup ? <Pressable accessibilityLabel="Close the pile" style={StyleSheet.absoluteFill} onPress={() => setFanned(undefined)} /> : null}
      {pulling.length ? (
        <View pointerEvents="none" style={[styles.bin, caught && styles.binOn, { left: bin.x - 30, top: bin.y - 30 }]}>
          <Ionicons name="close" size={30} color={caught ? Brand.onPhoto : Brand.text} />
        </View>
      ) : null}
      {popup && keyboard ? null : spots.map((spot) => {
        const chat = loose.find((c) => c.id === spot.id)!;
        const goal = goals.get(spot.id)!;
        const count = goal.count ? goal.mates.reduce((n, m) => n + (about[m]?.unread ?? 0), 0) : goal.still ? 0 : about[spot.id]?.unread ?? 0;
        return (
          <ChatBubble
            key={spot.id}
            at={baseOf(spot.id)}
            pull={pulling.includes(spot.id) ? pull : undefined}
            front={goal.front + (pulling.includes(spot.id) ? 50 : 0)}
            label={goal.count ? `${goal.count} chats, open the pile${count ? `, ${count} unread` : ''}` : `Open mini chat with ${chat.name}${count ? `, ${count} unread` : ''}`}
            name={chat.name}
            face={<Face chat={chat} about={about} size={BUBBLE - 10} round />}
            unread={count}
            count={goal.count}
            still={goal.still}
            quiet={desktop}
            onPress={() => {
              if (goal.count) return setFanned(spot.id);
              setFanned(undefined);
              openMini(chat.id, !desktop);
            }}
            onClose={() => closeMini(chat.id)}
            drag={dragOf(spot.id)}
          />
        );
      })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  dock: { position: 'absolute', bottom: 0, flexDirection: 'row', alignItems: 'flex-end', gap: GAP },
  window: {
    width: WIDTH,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: ink(0.18),
    ...({ boxShadow: '0 12px 40px rgba(0,0,0,0.6)' } as object),
  },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.28)' },
  popup: { position: 'absolute', borderRadius: 26, boxShadow: '0 18px 46px rgba(0,0,0,0.55)' },
  popupInside: { flex: 1, borderRadius: 26, overflow: 'hidden', borderWidth: 1, borderColor: Brand.scheme === 'dark' ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.85)' },
  groupFace: { alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.scheme === 'dark' ? '#1F1F24' : '#FFFFFF' },
  bin: { position: 'absolute', width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.glass, borderWidth: 1, borderColor: ink(0.3) },
  binOn: { backgroundColor: Brand.dangerFill, transform: [{ scale: 1.2 }] },
}));
