import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, Keyboard, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { NightGlass, RoundTool } from '@/components/stage';
import { Night } from '@/constants/brand';
import { tick } from '@/lib/haptics';
import { likeStory, replyToStory, type Story } from '@/lib/stories';

/** What a tap on the tray sends. */
export const STORY_EMOJI = ['😂', '😮', '😍', '😢', '👏', '🔥', '🎉', '💯'];
const MAX_REPLY = 1000;
const LIKED = '#FF3B4E';
const native = Platform.OS !== 'web';

function Popping({ emoji, turn, onPress }: { emoji: string; turn: number; onPress: () => void }) {
  const [size] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(size, { toValue: 1, delay: turn * 28, friction: 5, tension: 150, useNativeDriver: native }).start();
  }, [size, turn]);
  return (
    <Animated.View style={{ opacity: size, transform: [{ scale: size }, { translateY: size.interpolate({ inputRange: [0, 1], outputRange: [46, 0] }) }] }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Send ${emoji}`} onPress={onPress} style={styles.emoji}><Text style={styles.emojiText}>{emoji}</Text></Pressable>
    </Animated.View>
  );
}

/** The emoji you sent, floating up a few times over. */
function Floating({ emoji }: { emoji: string }) {
  const [up] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(up, { toValue: 1, duration: 1300, easing: Easing.out(Easing.quad), useNativeDriver: native }).start();
  }, [up]);
  return (
    <View style={styles.floating} pointerEvents="none">
      {[-92, -40, 6, 52, 98].map((x, i) => (
        <Animated.Text key={x} style={[styles.floater, { opacity: up.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 1, 0] }), transform: [{ translateX: x }, { translateY: up.interpolate({ inputRange: [0, 1], outputRange: [40, -240 - (i % 3) * 70] }) }, { scale: 0.8 + (i % 2) * 0.45 }] }]}>{emoji}</Animated.Text>
      ))}
    </View>
  );
}

/**
 * Under someone else's story: a box to reply in and a heart. Dragging the story up, or tapping the box, brings up the
 * emoji. Replies and emoji go to the chat with that person.
 */
export function StoryAnswer({ story, open, onOpen, keyboard, bottom, width, say }: {
  story: Story;
  /** The emoji are up, and the story waits. */
  open: boolean;
  onOpen: (on: boolean) => void;
  /** How much of the story the phone's keyboard covers. */
  keyboard: number;
  bottom: number;
  width: number;
  say: (words: string) => void;
}) {
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [liked, setLiked] = useState(!!story.liked);
  const [floating, setFloating] = useState<{ emoji: string; n: number }>();
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (!floating) return;
    const timer = setTimeout(() => setFloating(undefined), 1400);
    return () => clearTimeout(timer);
  }, [floating]);
  const close = () => {
    Keyboard.dismiss();
    box.current?.blur();
    setProblem('');
    onOpen(false);
  };
  const send = async (text: string, emoji?: boolean) => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setProblem('');
    if (emoji) {
      tick();
      setFloating((last) => ({ emoji: text, n: (last?.n ?? 0) + 1 }));
    }
    try {
      await replyToStory(story.id, text.trim());
      if (!emoji) setWords('');
      say(emoji ? 'Sent.' : 'Reply sent.');
      close();
    } catch (caught) {
      // What was written stays, to try again.
      setFloating(undefined);
      setProblem((caught as Error).message);
    }
    setBusy(false);
  };
  const like = () => {
    const to = !liked;
    setLiked(to);
    if (to) tick();
    likeStory(story, to).catch((caught: Error) => {
      setLiked(!to);
      say(caught.message);
    });
  };
  const each = Math.min(4, STORY_EMOJI.length);
  return (
    <>
      {open ? (
        <View style={styles.cover}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close replies" onPress={close} style={StyleSheet.absoluteFill} />
          {problem ? <Text style={styles.problem} accessibilityRole="alert">{problem}</Text> : null}
          <View style={[styles.tray, { bottom: Math.max(bottom, keyboard + 8) + 64, width: Math.min(340, width - 28) }]} pointerEvents="box-none" accessibilityLabel="Quick reactions">
            {[0, 1].map((row) => (
              <View key={row} style={styles.line} pointerEvents="box-none">
                {STORY_EMOJI.slice(row * each, row * each + each).map((emoji, i) => <Popping key={emoji} emoji={emoji} turn={row * each + i} onPress={() => void send(emoji, true)} />)}
              </View>
            ))}
          </View>
        </View>
      ) : null}
      {floating ? <Floating key={floating.n} emoji={floating.emoji} /> : null}
      <View style={[styles.row, { bottom: Math.max(bottom, keyboard + 8) }]}>
        <View style={styles.box}>
          <NightGlass />
          <TextInput ref={box} value={words} onChangeText={setWords} onFocus={() => onOpen(true)} placeholder={`Reply to ${story.name.split(' ')[0]}…`} placeholderTextColor={Night.text} accessibilityLabel="Reply" maxLength={MAX_REPLY}
            style={styles.input} returnKeyType="send" submitBehavior="submit" onSubmitEditing={() => void send(words)} testID="pill-input" />
        </View>
        {words.trim() ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Send reply" disabled={busy} onPress={() => void send(words)} style={[styles.send, busy && styles.off]}><Ionicons name="arrow-up" size={24} color={Night.onSaffron} /></Pressable>
        ) : (
          <RoundTool label={liked ? 'Unlike story' : 'Like story'} onPress={like} style={styles.heart}><Ionicons name={liked ? 'heart' : 'heart-outline'} size={25} color={liked ? LIKED : Night.text} /></RoundTool>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  tray: { position: 'absolute', alignSelf: 'center', gap: 14 },
  problem: { position: 'absolute', top: '22%', alignSelf: 'center', maxWidth: '84%', color: Night.text, fontSize: 14, fontWeight: '600', textAlign: 'center', overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.75)', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between' },
  emoji: { width: 68, height: 64, alignItems: 'center', justifyContent: 'center' },
  emojiText: { fontSize: 44, lineHeight: 56 },
  floating: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: '22%' },
  floater: { position: 'absolute', bottom: '18%', fontSize: 46 },
  row: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  box: { flex: 1, height: 48, borderRadius: 17, overflow: 'hidden', justifyContent: 'center', backgroundColor: 'rgba(30,30,34,0.42)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.32)' },
  input: { color: Night.text, fontSize: 16, height: 48, paddingHorizontal: 16 },
  send: { width: 48, height: 48, borderRadius: 17, backgroundColor: Night.saffron, alignItems: 'center', justifyContent: 'center' },
  heart: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.5 },
});
