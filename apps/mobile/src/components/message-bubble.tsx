import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ChatMedia } from '@/components/chat-media';
import { LinkCard, LinkText } from '@/components/link-text';
import { PostInChat } from '@/components/post-in-chat';
import { StoryInChat, StoryQuote } from '@/components/story-in-chat';
import { Ticks, type TickState } from '@/components/ticks';
import { Brand, themed, ink } from '@/constants/brand';
import { emojiOnly, emojiSize } from '@/lib/emoji';
import { firstUrl, isOnlyLink, type LinkPreview } from '@/lib/link-preview';
import { sharedInLink } from '@/lib/post-link';
import { canRecord } from '@/lib/media';
import type { MediaMode } from '@/lib/media-cache';

export type Message = {
  id: string;
  sender_id: string;
  kind: 'text' | 'voice' | 'image' | 'video' | 'file';
  original_text: string | null;
  original_language: string;
  audio_path: string | null;
  media_path: string | null;
  media_name: string | null;
  media_type?: string | null;
  media_size: number | null;
  duration_seconds: number | null;
  edited_at: string | null;
  deleted_at: string | null;
  reply_to: string | null;
  forwarded: boolean;
  link_preview?: LinkPreview | null;
  /** A reply or an emoji to someone's story. */
  story_id?: string | null;
  created_at: string;
};

// The player needs expo-audio, which an older phone app may not have.
const Player = canRecord
  ? (require('@/components/voice-player') as typeof import('@/components/voice-player')).VoicePlayer
  : undefined;

/** What a message can ask the chat screen to do. The object must stay the same between redraws. */
export type BubbleActions = {
  openMenu: (item: Message) => void;
  register: (id: string, node: ComponentRef<typeof View> | null) => void;
  jumpTo: (id: string) => void;
  react: (item: Message, emoji: string) => void;
  showOriginal: (id: string, on: boolean) => void;
  translate: (id: string) => void;
  toggleSelect: (item: Message) => void;
};

/**
 * Everything one bubble shows. Apart from `item`, only plain text, numbers and yes/no values, so an unchanged message
 * is recognised as unchanged and is not drawn again while other things on the screen move.
 */
export type BubbleData = {
  item: Message;
  mine: boolean;
  sender?: string;
  quoteName?: string;
  quoteText?: string;
  translated?: string;
  original: boolean;
  /** Can be translated at all. */
  needs: boolean;
  /** Being translated now. */
  waiting: boolean;
  /** Shows the Translate link. */
  offer: boolean;
  failed?: string;
  tick?: TickState;
  /** "emoji,count,own" joined with "|". */
  reactions: string;
};

type BubbleProps = BubbleData & { conversation: string; mode: MediaMode; actions: BubbleActions; lifted?: boolean };

function Reactions({ item, reactions, big, actions }: Pick<BubbleProps, 'item' | 'reactions' | 'actions'> & { big?: boolean }) {
  if (!reactions) return null;
  return (
    <View style={[styles.chips, big && styles.chipsBig]}>
      {reactions.split('|').map((part) => {
        const [emoji, count, own] = part.split(',');
        return (
          <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={`${emoji} ${count}`} onPress={() => (own === '1' ? actions.react(item, emoji) : undefined)} hitSlop={6} style={styles.chip}>
            <Text style={styles.chipText}>{emoji}{count === '1' ? '' : ` ${count}`}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One message. `lifted` is the copy shown floating above the blur while the hold menu is open. */
export const MessageBubble = memo(function MessageBubble(props: BubbleProps) {
  const { item, mine, sender, quoteName, quoteText, translated, original, needs, waiting, offer, failed, tick, reactions, conversation, mode, actions, lifted } = props;
  const hold = lifted ? undefined : () => actions.openMenu(item);
  // Long-press on a phone, right-click on the website.
  const web = (Platform.OS === 'web' && !lifted
    ? { onContextMenu: (event: { preventDefault: () => void }) => { event.preventDefault(); actions.openMenu(item); } }
    : {}) as object;
  const press = {
    onLongPress: hold,
    delayLongPress: 350,
    ...web,
    ref: lifted ? undefined : (node: ComponentRef<typeof View> | null) => actions.register(item.id, node),
  };
  const lift = lifted && styles.liftedBubble;

  if (item.deleted_at) {
    return (
      <Pressable {...press} style={[styles.bubble, styles.deleted, mine ? styles.mineSide : styles.theirs, lift]}>
        <Text style={styles.deletedText}>This message was deleted</Text>
      </Pressable>
    );
  }

  // Only emoji: one alone sits big with no bubble, several sit big in a snug bubble.
  const emojis = item.kind === 'text' && !item.reply_to && !item.forwarded && !item.link_preview ? emojiOnly(item.original_text) : 0;
  const clock = new Date(item.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const meta = (onDark: boolean) => (
    <View style={styles.meta}>
      <Text style={[styles.time, onDark ? styles.timeOnDark : mine && styles.timeMine]}>{clock}</Text>
      {tick ? <Ticks state={tick} onDark={onDark} /> : null}
    </View>
  );
  if (emojis === 1) {
    return (
      <Pressable {...press} style={[styles.bigEmoji, mine ? styles.mineSide : styles.theirs, styles.noBackground, lift]}>
        {item.story_id ? <StoryQuote id={item.story_id} mine={mine} emoji /> : null}
        <Text style={{ fontSize: emojiSize(1), lineHeight: emojiSize(1) + 14 }}>{item.original_text?.trim()}</Text>
        <View style={styles.timePill}>{meta(true)}</View>
        <Reactions item={item} reactions={reactions} actions={actions} big />
      </Pressable>
    );
  }

  const voice = item.kind === 'voice';
  // Text, and the caption of a photo, video or file. A voice note has only its translation.
  const text = !voice;
  const same = !!translated && translated === item.original_text;
  const shown = !same && !!translated && !(text && original);
  const body = text ? (translated && !original ? translated : item.original_text) : translated;
  /** A post or story sent from the app: shown as a card instead of its address. */
  const post = item.kind === 'text' ? sharedInLink(item.original_text) : undefined;
  const card = !post && item.link_preview && text && firstUrl(item.original_text) === item.link_preview.url ? item.link_preview : null;
  const noteStyle = [styles.note, mine && styles.noteMine];
  const link = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
  return (
    <Pressable {...press} style={[styles.bubble, mine ? styles.mine : styles.theirs, lift, emojis > 1 && styles.emojiBubble, !!reactions && styles.withReactions]}>
      {sender ? <Text style={styles.sender}>{sender}</Text> : null}
      {item.forwarded ? <Text style={noteStyle}>↪ Forwarded</Text> : null}
      {item.reply_to ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Go to the original message" onPress={() => actions.jumpTo(item.reply_to!)} style={[styles.quote, mine && styles.quoteMine]}>
          {quoteName !== undefined ? (
            <>
              <Text style={[styles.quoteName, mine && styles.textMine]} numberOfLines={1}>{quoteName}</Text>
              <Text style={[styles.quoteText, mine && styles.textMine]} numberOfLines={2}>{quoteText}</Text>
            </>
          ) : (
            <Text style={[styles.quoteText, mine && styles.textMine]}>Original message unavailable</Text>
          )}
        </Pressable>
      ) : null}
      {item.story_id ? <StoryQuote id={item.story_id} mine={mine} emoji={emojis > 0} /> : null}
      {voice ? (
        Player && item.audio_path ? (
          <Player path={item.audio_path} seconds={item.duration_seconds} mine={mine} />
        ) : (
          <Text style={[styles.text, mine && styles.textMine]}>Voice note · update the app to play it</Text>
        )
      ) : null}
      {item.kind === 'image' || item.kind === 'video' || item.kind === 'file' ? (
        <ChatMedia item={{ ...item, kind: item.kind }} mine={mine} conversation={conversation} messageId={item.id} mode={mode} onLongPress={hold} />
      ) : null}
      {needs && translated && !same && text
        ? link(original ? 'Translate' : 'Show original', () => actions.showOriginal(item.id, !original))
        : needs && !translated && failed
          ? link(`Couldn’t translate · ${failed} · Retry`, () => actions.translate(item.id))
          : needs && !translated && waiting
            ? <Text style={noteStyle}>Translating…</Text>
            : offer
              ? link('Translate', () => actions.translate(item.id))
              : null}
      {post?.what === 'post' ? <PostInChat id={post.id} mine={mine} onLongPress={hold} /> : post ? <StoryInChat id={post.id} mine={mine} onLongPress={hold} /> : null}
      {card ? <LinkCard preview={card} mine={mine} onLongPress={hold} /> : null}
      {emojis > 1 ? <Text style={{ fontSize: emojiSize(emojis), lineHeight: emojiSize(emojis) + 8 }}>{item.original_text?.trim()}</Text> : null}
      {!emojis && !post && body && !(card && isOnlyLink(body)) ? <LinkText text={body} mine={mine} style={[styles.text, mine && styles.textMine]} onLongPress={hold} /> : null}
      {same ? <Text style={noteStyle}>Already in your language</Text> : null}
      {shown ? (
        <Text style={noteStyle}>{text ? 'Translated by AI · may not be exact' : 'Translated from voice by AI · may not be exact'}</Text>
      ) : null}
      {item.edited_at ? <Text style={noteStyle}>edited</Text> : null}
      {meta(false)}
      <Reactions item={item} reactions={reactions} actions={actions} />
    </Pressable>
  );
});

/** A line in the chat. While choosing messages to forward (`pick`), it gets a circle on its left. */
export const MessageRow = memo(function MessageRow({ pick, ...bubble }: BubbleProps & { pick?: 'on' | 'off' | 'no' }) {
  if (!pick) return <MessageBubble {...bubble} />;
  const can = pick !== 'no';
  const on = pick === 'on';
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !can }} accessibilityLabel={`Select message${can ? '' : ' (can’t be forwarded)'}`} onPress={() => bubble.actions.toggleSelect(bubble.item)} style={styles.selectRow}>
      <View style={[styles.tick, on && styles.tickOn, !can && styles.tickOff]}>{on ? <Ionicons name="checkmark" size={16} color={Brand.onSaffron} /> : null}</View>
      <View style={styles.selectBody} pointerEvents="none"><MessageBubble {...bubble} /></View>
    </Pressable>
  );
});

const styles = themed(() => StyleSheet.create({
  liftedBubble: { maxWidth: '100%', alignSelf: 'stretch' },
  meta: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 4 },
  time: { color: Brand.text, opacity: 0.6, fontSize: 11 },
  timeMine: { color: Brand.onSaffron, opacity: 0.65 },
  timeOnDark: { color: Brand.onPhoto, opacity: 0.75 },
  timePill: { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2, marginTop: 2, alignSelf: 'flex-end' },
  bigEmoji: { maxWidth: '80%', gap: 2 },
  noBackground: { backgroundColor: 'transparent' },
  emojiBubble: { paddingVertical: 6 },
  bubble: { maxWidth: '80%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: Brand.saffron },
  theirs: { alignSelf: 'flex-start', backgroundColor: Brand.bubble },
  mineSide: { alignSelf: 'flex-end' },
  deleted: { backgroundColor: Brand.bubble, borderWidth: 1, borderColor: Brand.raised },
  deletedText: { color: Brand.gray, fontSize: 14, fontStyle: 'italic' },
  sender: { color: Brand.accent, fontSize: 12, fontWeight: '700' },
  quote: { borderLeftWidth: 3, borderLeftColor: Brand.saffron, backgroundColor: ink(0.08), borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, gap: 2 },
  quoteMine: { borderLeftColor: Brand.onSaffron, backgroundColor: 'rgba(0,0,0,0.12)' },
  quoteName: { color: Brand.accent, fontSize: 12, fontWeight: '700' },
  quoteText: { color: Brand.silver, fontSize: 13 },
  // A reaction is just the emoji, over the bottom left corner, clear of the time and ticks on the right.
  withReactions: { marginBottom: 14 },
  chips: { position: 'absolute', bottom: -14, left: 8, flexDirection: 'row', gap: 2 },
  chipsBig: { bottom: 22, left: -6 },
  chip: { flexDirection: 'row' },
  chipText: { color: Brand.text, fontSize: 20, fontWeight: '700', textShadowColor: Brand.scheme === 'dark' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.8)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } },
  textMine: { color: Brand.onSaffron },
  note: { color: Brand.text, opacity: 0.6, fontSize: 12 },
  link: { color: Brand.accent, fontSize: 13, fontWeight: '600' },
  noteMine: { color: Brand.onSaffron, opacity: 0.75 },
  selectRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  selectBody: { flex: 1 },
  text: { color: Brand.text, fontSize: 16 },
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: ink(0.4), alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  tickOff: { opacity: 0.25 },
}));
