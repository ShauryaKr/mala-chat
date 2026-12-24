import { BlurView } from 'expo-blur';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, FlatList, Modal, PanResponder, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassPanel, GlassSmall } from '@/components/glass';
import { GlassRing } from '@/components/glass-ring';
import { MessageBubble, type BubbleActions, type BubbleData, type Message } from '@/components/message-bubble';
import { Pressable } from '@/components/pressable';
import type { TickState } from '@/components/ticks';
import { Brand, ink, themed } from '@/constants/brand';
import { useDesktop } from '@/lib/layout';
import { getMode } from '@/lib/media-cache';
import { useMessages, useOlderOnScroll } from '@/lib/messages';
import { supabase } from '@/lib/supabase';

const EDGE = 12;
const GRIP = 24;
/** The preview is never smaller than this. */
const SMALLEST = 150;
/** With the preview at its largest, this much of the menu still shows. */
const MENU_PEEK = 118;
/** The menu is a small list on the left, so there is empty space beside it to tap and close. Questions get more width. */
const MENU_WIDTH = 204;
const QUESTION_WIDTH = 280;
/** Empty space kept under the menu when it opens. */
const CLEAR = 36;
const NOTHING: BubbleActions = { openMenu: () => {}, register: () => {}, jumpTo: () => {}, react: () => {}, showOriginal: () => {}, translate: () => {}, toggleSelect: () => {} };

/**
 * Holding a chat in the list: a glass preview of its messages with the menu under it. Dragging the grip or the menu makes
 * the preview taller or shorter; scrolling up inside it loads older messages. Looking here never counts as reading: the
 * sender sees no blue ticks.
 */
export function ChatPeek({ id, name, group, me, language, fit, onOpen, onClose, children }: {
  id: string;
  name: string;
  group: boolean;
  me: string;
  language: string;
  /** Changes when the menu shows something that must be fully visible, such as a question. */
  fit: string;
  onOpen: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const [menu, setMenu] = useState(0);
  const room = height - insets.top - insets.bottom - EDGE * 2;
  const smallest = Math.min(SMALLEST, room - GRIP - 60);
  const most = room - GRIP - smallest;
  const largest = Math.max(smallest, room - GRIP - Math.min(MENU_PEEK, menu || MENU_PEEK));
  // Small enough to show the whole menu.
  const snug = Math.min(largest, Math.max(smallest, room - GRIP - menu));

  const [tall] = useState(() => new Animated.Value(0));
  const now = useRef(0);
  const from = useRef(0);
  const limits = useRef({ smallest, largest });
  useEffect(() => {
    limits.current = { smallest, largest };
  });
  useEffect(() => {
    const watch = tall.addListener(({ value }) => {
      now.current = value;
    });
    return () => tall.removeListener(watch);
  }, [tall]);
  // First size: the whole menu shows, with space under it to tap and close.
  const placed = useRef(false);
  useEffect(() => {
    if (!menu) return;
    if (!placed.current) {
      placed.current = true;
      tall.setValue(Math.max(smallest, Math.min(snug - CLEAR, desktop ? 460 : Math.round(room * 0.56))));
    } else if (fit !== 'menu' ? now.current > snug : now.current > largest) {
      Animated.spring(tall, { toValue: fit !== 'menu' ? snug : largest, bounciness: 0, useNativeDriver: false }).start();
    }
  }, [menu, fit, snug, smallest, largest, room, desktop, tall]);

  const [drag] = useState(() => {
    const clamp = (value: number) => Math.min(limits.current.largest, Math.max(limits.current.smallest, value));
    const upright = (_: unknown, g: { dx: number; dy: number }) => Math.abs(g.dy) > 5 && Math.abs(g.dy) > Math.abs(g.dx);
    const make = (grip: boolean) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => grip,
        onMoveShouldSetPanResponder: upright,
        // Takes the drag over from the menu row under the finger.
        onMoveShouldSetPanResponderCapture: upright,
        onPanResponderGrant: () => {
          tall.stopAnimation();
          from.current = now.current;
        },
        onPanResponderMove: (_, g) => tall.setValue(clamp(from.current + g.dy)),
        onPanResponderRelease: (_, g) => Animated.spring(tall, { toValue: clamp(from.current + g.dy + g.vy * 160), bounciness: 0, speed: 16, useNativeDriver: false }).start(),
        onPanResponderTerminationRequest: () => false,
      });
    return { grip: make(true).panHandlers, menu: make(false).panHandlers };
  });
  const tooTall = menu > most;
  const wheel = (Platform.OS === 'web'
    ? { onWheel: (event: { deltaY: number }) => tall.setValue(Math.min(largest, Math.max(smallest, now.current - event.deltaY))) }
    : {}) as object;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <BlurView intensity={36} tint={Brand.scheme} blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
      <Pressable accessibilityLabel="Close menu" onPress={onClose} style={[StyleSheet.absoluteFill, styles.dim]} />
      <View pointerEvents="box-none" style={[styles.stack, { top: insets.top + EDGE, bottom: 0, width: Math.min(420, width - EDGE * 2), left: (width - Math.min(420, width - EDGE * 2)) / 2, opacity: menu ? 1 : 0 }, desktop && styles.centre]}>
        <Animated.View style={{ height: tall }} testID="peek">
          <GlassPanel style={styles.preview}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Open the chat with ${name}`} onPress={onOpen} style={styles.head}>
              <Text style={styles.name} numberOfLines={1}>{name}</Text>
            </Pressable>
            <Preview id={id} group={group} me={me} language={language} onOpen={onOpen} />
          </GlassPanel>
        </Animated.View>
        <View {...drag.grip} style={styles.gripPlace} accessibilityLabel="Drag to resize the preview" testID="peek-grip"><View style={styles.grip} /></View>
        <View {...(tooTall ? {} : drag.menu)} {...(tooTall ? {} : wheel)} testID="peek-menu" style={{ width: fit === 'menu' ? MENU_WIDTH : QUESTION_WIDTH }}>
          <GlassPanel>
            <ScrollView scrollEnabled={tooTall} bounces={false} style={tooTall ? { maxHeight: most } : undefined}>
              <View onLayout={(event) => setMenu(Math.ceil(event.nativeEvent.layout.height) + 2)}><GlassSmall.Provider value>{children}</GlassSmall.Provider></View>
            </ScrollView>
          </GlassPanel>
        </View>
      </View>
    </Modal>
  );
}

type Receipts = { show_delivered: boolean; show_read: boolean; delivered_upto: string | null; read_upto: string | null };

function Preview({ id, group, me, language, onOpen }: { id: string; group: boolean; me: string; language: string; onOpen: () => void }) {
  const [error, setError] = useState('');
  const { messages, translations, more, loaded, loadingOlder, load, loadOlder } = useMessages({ me, id, language, onError: setError });
  const [mode] = useState(() => getMode(me, id));
  const [names, setNames] = useState<Record<string, string>>({});
  const [receipts, setReceipts] = useState<Receipts | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    supabase.rpc('chat_receipts', { p_conversation: id }).then(({ data }) => setReceipts((data as Receipts[] | null)?.[0] ?? null));
    if (group) {
      supabase.rpc('group_members_list', { p_conversation: id }).then(({ data }) =>
        setNames(Object.fromEntries(((data as { user_id: string; display_name: string }[] | null) ?? []).map((m) => [m.user_id, m.display_name]))),
      );
    }
  }, [id, group, load]);

  const rows = useMemo<BubbleData[]>(() => {
    const byId = new Map(messages.map((m) => [m.id, m]));
    const said = (m: Message) => (m.deleted_at ? 'This message was deleted' : translations[m.id] ?? m.original_text ?? { voice: 'Voice message', image: 'Photo', video: 'Video', file: 'File', text: '' }[m.kind]);
    const who = (sender: string) => (sender === me ? 'You' : names[sender]);
    const tick = (m: Message): TickState => {
      const before = (time: string | null) => !!time && Date.parse(m.created_at) <= Date.parse(time);
      if (receipts?.show_read && before(receipts.read_upto)) return 'read';
      return receipts?.show_delivered && before(receipts.delivered_upto) ? 'delivered' : 'sent';
    };
    return messages.map((item) => {
      const mine = item.sender_id === me;
      const quoted = item.reply_to ? byId.get(item.reply_to) : undefined;
      return {
        item,
        mine,
        sender: group && !mine ? names[item.sender_id] : undefined,
        quoteName: item.reply_to ? (quoted ? who(quoted.sender_id) ?? '' : 'Reply') : undefined,
        quoteText: quoted ? said(quoted) : item.reply_to ? 'An earlier message' : undefined,
        translated: mine ? undefined : translations[item.id],
        original: false,
        needs: false,
        waiting: false,
        offer: false,
        tick: mine ? tick(item) : undefined,
        reactions: '',
      };
    });
  }, [messages, translations, names, receipts, me, group]);

  const older = useOlderOnScroll(loadOlder);
  return (
    <FlatList
      inverted
      data={rows}
      keyExtractor={(row) => row.item.id}
      style={styles.list}
      contentContainerStyle={styles.messages}
      showsVerticalScrollIndicator={false}
      initialNumToRender={15}
      {...older}
      ListFooterComponent={more && loadingOlder ? <View style={styles.wait}><GlassRing size={24} /></View> : undefined}
      ListEmptyComponent={<Text style={styles.empty}>{error ? 'Couldn’t load the messages.' : loaded ? 'No messages here yet.' : 'Loading…'}</Text>}
      // Nothing inside a message can be tapped here: a tap anywhere opens the chat.
      renderItem={({ item: row }) => (
        <Pressable accessibilityRole="button" accessibilityLabel="Open chat" onPress={onOpen}>
          <View pointerEvents="none"><MessageBubble {...row} conversation={id} mode={mode} actions={NOTHING} /></View>
        </Pressable>
      )}
    />
  );
}

const styles = themed(() => StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.42)' },
  stack: { position: 'absolute' },
  centre: { justifyContent: 'center' },
  preview: { flex: 1 },
  head: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: ink(0.2) },
  name: { color: Brand.text, fontSize: 17, fontWeight: '700' },
  list: { flex: 1 },
  messages: { padding: 12, gap: 8 },
  empty: { color: Brand.gray, fontSize: 14, textAlign: 'center', padding: 24 },
  wait: { height: 34, alignItems: 'center', justifyContent: 'center' },
  // Only as wide as a thumb needs, so the space beside it also closes the menu.
  gripPlace: { height: GRIP, width: 140, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', ...(Platform.OS === 'web' ? ({ cursor: 'ns-resize', touchAction: 'none' } as object) : {}) },
  grip: { width: 44, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.55)' },
}));
