import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { GlassDivider, GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Brand, themed } from '@/constants/brand';

/**
 * The Ask AI button on posts and reels: Translate (only if it isn't translated yet), Explain context and Fact check.
 * DEMO: Translate shows the sample's ready-made translation. The other two come with real posts.
 */
export function AskAi({ translatable, onTranslate }: { translatable: boolean; onTranslate: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const close = () => {
    setOpen(false);
    setNote('');
  };
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="Ask AI" style={styles.button} onPress={() => setOpen(true)}>
        <Ionicons name="sparkles" size={16} color={Brand.onSaffron} />
        <Text style={styles.text}>Ask AI</Text>
      </Pressable>
      <GlassModal visible={open} onClose={close}>
        <GlassPanel>
          <Text style={styles.title}>Ask AI</Text>
          {translatable ? (
            <>
              <GlassItem icon="language-outline" label="Translate" sub="Read it in your language" onPress={() => { close(); onTranslate(); }} />
              <GlassDivider />
            </>
          ) : null}
          <GlassItem icon="bulb-outline" label="Explain context" sub="What this is about" onPress={() => setNote('Explain context is coming with real posts.')} />
          <GlassDivider />
          <GlassItem icon="shield-checkmark-outline" label="Fact check" sub="Is it true? With sources" onPress={() => setNote('Fact check is coming with real posts.')} />
          {note ? <Text style={styles.note} accessibilityRole="alert">{note}</Text> : null}
        </GlassPanel>
      </GlassModal>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Brand.saffron, borderRadius: 12, paddingHorizontal: 12, height: 36 },
  text: { color: Brand.onSaffron, fontSize: 13, fontWeight: '800' },
  title: { color: Brand.text, fontSize: 18, fontWeight: '700', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 4 },
  note: { color: Brand.accent, fontSize: 14, paddingHorizontal: 20, paddingVertical: 12 },
}));
