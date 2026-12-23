import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Field, LinkButton } from '@/components/form';
import { GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Brand, themed } from '@/constants/brand';

export const REPORT_REASONS: [string, string][] = [
  ['spam', 'Spam'],
  ['harassment', 'Harassment or bullying'],
  ['hate', 'Hate speech'],
  ['sexual', 'Nudity or sexual content'],
  ['violence', 'Violence or threats'],
  ['scam', 'Scam or fraud'],
  ['other', 'Something else'],
];

export const REPORT_NOTE_MAX = 300;

/** Pick one of the seven reasons. "Something else" opens a box to write what the problem is. Used for a person or a message. */
export function ReportSheet({ visible, title, onClose, onPick }: {
  visible: boolean;
  title: string;
  onClose: () => void;
  onPick: (reason: string, note?: string) => void;
}) {
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!visible) {
      setWriting(false);
      setNote('');
    }
  }, [visible]);

  return (
    <GlassModal visible={visible} onClose={onClose}>
      <GlassPanel>
        <Text style={styles.title}>{title}</Text>
        {writing ? (
          <View style={styles.box}>
            <Text style={styles.noteText}>Tell us what the problem is. They won’t be told it was you.</Text>
            <Field
              accessibilityLabel="What is the problem?"
              placeholder="Write here…"
              value={note}
              onChangeText={(text) => setNote(text.slice(0, REPORT_NOTE_MAX))}
              multiline
              maxLength={REPORT_NOTE_MAX}
              style={styles.input}
              autoFocus
            />
            <Text style={styles.count}>{note.length}/{REPORT_NOTE_MAX}</Text>
            <View style={styles.send}>
              <Button label="Send report" disabled={note.trim().length === 0} onPress={() => onPick('other', note.trim())} />
            </View>
            <LinkButton label="Back" onPress={() => setWriting(false)} />
          </View>
        ) : (
          <>
            <Text style={styles.noteText}>Why are you reporting this? We’ll review it. They won’t be told it was you.</Text>
            {REPORT_REASONS.map(([value, label]) => (
              <GlassItem
                key={value}
                icon={value === 'other' ? 'create-outline' : 'flag-outline'}
                label={label}
                onPress={() => (value === 'other' ? setWriting(true) : onPick(value))}
              />
            ))}
            <GlassItem icon="close-outline" label="Cancel" onPress={onClose} />
          </>
        )}
      </GlassPanel>
    </GlassModal>
  );
}

const styles = themed(() => StyleSheet.create({
  title: { color: Brand.text, fontSize: 18, fontWeight: '700', paddingHorizontal: 20, paddingTop: 16 },
  noteText: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  send: { paddingHorizontal: 20 },
  box: { paddingBottom: 12, gap: 8 },
  input: { marginHorizontal: 20, minHeight: 100, textAlignVertical: 'top' },
  count: { color: Brand.gray, fontSize: 12, textAlign: 'right', paddingHorizontal: 20 },
}));
