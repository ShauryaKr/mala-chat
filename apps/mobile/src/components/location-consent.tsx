import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, LinkButton } from '@/components/form';
import { GlassDialog } from '@/components/glass';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import type { Consent } from '@/lib/hyperlocal';

const CHOICES: { value: Consent; title: string; text: string }[] = [
  {
    value: 'always',
    title: 'All the time',
    text: 'Mala.chat checks about every 2 hours, even when the app is closed, so your neighbourhood stays up to date. Uses a little more battery.',
  },
  {
    value: 'while',
    title: 'Only while using the app',
    text: 'Mala.chat checks when you open the app or tap the refresh button. Nothing runs in the background.',
  },
];

/** Our own explanation, shown before the phone's location prompt. */
export function LocationConsent({ visible, onChoose, onCancel }: {
  visible: boolean;
  onChoose: (choice: Consent) => void;
  onCancel: () => void;
}) {
  const [choice, setChoice] = useState<Consent>('while');
  return (
    <GlassDialog visible={visible} onClose={onCancel}>
      <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={styles.inner}>
          <Text style={styles.title} accessibilityRole="header">Use your location?</Text>
          <Text style={styles.lead}>It is only used to find your neighbourhood. Your position is never saved, and nobody sees it.</Text>
          {CHOICES.map((item) => (
            <Pressable
              key={item.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: choice === item.value }}
              accessibilityLabel={item.title}
              style={[styles.choice, choice === item.value && styles.chosen]}
              onPress={() => setChoice(item.value)}>
              <View style={[styles.radio, choice === item.value && styles.radioOn]} />
              <View style={styles.words}>
                <Text style={styles.choiceTitle}>{item.title}</Text>
                <Text style={styles.choiceText}>{item.text}</Text>
              </View>
            </Pressable>
          ))}
          {choice === 'always' ? (
            <Text style={styles.note}>On Android your phone will ask a second time: choose “Allow all the time”. It checks about every 2 hours, and your phone decides the exact times to save battery.</Text>
          ) : null}
          <Text style={styles.note}>Your phone will ask you next. You can change this any time in its settings.</Text>
          <Button label="Continue" onPress={() => onChoose(choice)} />
          <LinkButton label="Not now" onPress={onCancel} />
      </ScrollView>
    </GlassDialog>
  );
}

const styles = themed(() => StyleSheet.create({
  scroll: { maxHeight: 560 },
  inner: { gap: 12 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 440, backgroundColor: Brand.surface, borderRadius: 20, padding: 20, gap: 12 },
  title: { color: Brand.text, fontSize: 22, fontWeight: '800' },
  lead: { color: Brand.silver, fontSize: 15 },
  choice: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1.5, borderColor: Brand.raised, backgroundColor: Brand.raised },
  chosen: { borderColor: Brand.saffron },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: Brand.gray, marginTop: 2 },
  radioOn: { borderColor: Brand.saffron, backgroundColor: Brand.saffron },
  words: { flex: 1, gap: 2 },
  choiceTitle: { color: Brand.text, fontSize: 16, fontWeight: '700' },
  choiceText: { color: Brand.silver, fontSize: 13 },
  note: { color: Brand.gray, fontSize: 12 },
}));
