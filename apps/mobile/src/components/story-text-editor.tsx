import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { PillButton, RoundTool, type StageBox } from '@/components/stage';
import { INKS, wordStyle } from '@/components/story-words';
import { Night } from '@/constants/brand';
import { useKeyboardHeight } from '@/lib/keyboard';
import type { StoryText } from '@/lib/stories';

const COLOURS = ['White', 'Black', 'Saffron', 'Red', 'Green', 'Blue', 'Yellow', 'Pink'];
const LOOKS = ['Plain', 'Label', 'Glass'];
const SIZES = ['Small', 'Medium', 'Large'];

/** Typing or changing one text on a story, over the darkened picture. An emptied text is removed. */
export function StoryTextEditor({ item, box, onDone }: { item: StoryText; box: StageBox; onDone: (item: StoryText | undefined) => void }) {
  const [now, setNow] = useState(item);
  const keyboard = useKeyboardHeight();
  const look = wordStyle(now, box.width);
  const lines = now.text.split('\n').length;
  const done = () => onDone(now.text.trim() ? { ...now, text: now.text.trim() } : undefined);
  return (
    <View style={styles.cover}>
      {/* Tapping beside the words is the same as Done. */}
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={done} />
      <View style={[styles.top, { top: box.head }]}>
        <View style={styles.tools}>
          <RoundTool label={`Size: ${SIZES[now.size - 1]}`} onPress={() => setNow({ ...now, size: ((now.size % 3) + 1) as StoryText['size'] })}><Text style={[styles.aa, { fontSize: 11 + now.size * 4 }]}>A</Text></RoundTool>
          <RoundTool label={`Look: ${LOOKS[now.style]}`} onPress={() => setNow({ ...now, style: ((now.style + 1) % 3) as StoryText['style'] })}>
            <View style={[styles.sample, now.style === 1 && { backgroundColor: Night.text }, now.style === 2 && { backgroundColor: 'rgba(10,10,14,0.7)' }]}><Text style={[styles.aaSmall, now.style === 1 && { color: Night.onSaffron }]}>Aa</Text></View>
          </RoundTool>
        </View>
        <PillButton label="Done" strong onPress={done} />
      </View>
      <View pointerEvents="box-none" style={[styles.middle, { paddingBottom: keyboard ? Math.max(0, keyboard - (box.roomy ? 90 : 0)) + 56 : 150, paddingTop: box.head + 56 }]}>
        <View style={[look.box, styles.field]}>
          <TextInput
            value={now.text}
            onChangeText={(text) => setNow({ ...now, text })}
            autoFocus
            multiline
            maxLength={200}
            accessibilityLabel="Text on the story"
            placeholder="Write something"
            placeholderTextColor={now.style === 1 && look.text.color === '#0B0B0D' ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.55)'}
            scrollEnabled={false}
            style={[look.text, styles.input, { width: box.width * 0.8, minHeight: look.text.lineHeight * lines }, WEB_FIELD]}
          />
        </View>
      </View>
      <View style={[styles.colours, { bottom: keyboard ? Math.max(12, keyboard - (box.roomy ? 90 : 0) + 10) : box.foot + 12 }]}>
        {INKS.map((colour, i) => (
          <Pressable key={colour} accessibilityRole="radio" accessibilityLabel={COLOURS[i]} accessibilityState={{ checked: now.color === i }} aria-checked={now.color === i} onPress={() => setNow({ ...now, color: i })} hitSlop={4} style={[styles.colour, { backgroundColor: colour }, now.color === i && styles.colourOn]} />
        ))}
      </View>
    </View>
  );
}
/** On the website the box grows with the words. */
const WEB_FIELD = { fieldSizing: 'content', outlineStyle: 'none' } as object;

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  top: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 2 },
  tools: { flexDirection: 'row', gap: 10 },
  aa: { color: Night.text, fontWeight: '800' },
  sample: { borderRadius: 7, paddingHorizontal: 5, paddingVertical: 2 },
  aaSmall: { color: Night.text, fontSize: 14, fontWeight: '800' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  field: { maxWidth: '92%' },
  input: { padding: 0, maxWidth: '100%', textAlignVertical: 'center' },
  colours: { position: 'absolute', left: 10, right: 10, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  colour: { width: 30, height: 30, borderRadius: 11, borderWidth: 2, borderColor: 'rgba(255,255,255,0.5)' },
  colourOn: { borderColor: Night.saffron, borderWidth: 3, width: 34, height: 34, marginVertical: -2 },
});
