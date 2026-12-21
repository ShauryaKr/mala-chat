import { StyleSheet, Text } from 'react-native';

import { GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Brand } from '@/constants/brand';

export const REPORT_REASONS: [string, string][] = [
  ['spam', 'Spam'],
  ['harassment', 'Harassment or bullying'],
  ['hate', 'Hate speech'],
  ['sexual', 'Nudity or sexual content'],
  ['violence', 'Violence or threats'],
  ['scam', 'Scam or fraud'],
  ['other', 'Something else'],
];

/** Pick one of the seven reasons. Used for reporting a person or a message. */
export function ReportSheet({ visible, title, onClose, onPick }: {
  visible: boolean;
  title: string;
  onClose: () => void;
  onPick: (reason: string) => void;
}) {
  return (
    <GlassModal visible={visible} onClose={onClose}>
      <GlassPanel>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.note}>Why are you reporting this? We’ll review it. They won’t be told it was you.</Text>
        {REPORT_REASONS.map(([value, label]) => (
          <GlassItem key={value} icon="flag-outline" label={label} onPress={() => onPick(value)} />
        ))}
        <GlassItem icon="close-outline" label="Cancel" onPress={onClose} />
      </GlassPanel>
    </GlassModal>
  );
}

const styles = StyleSheet.create({
  title: { color: Brand.white, fontSize: 18, fontWeight: '700', paddingHorizontal: 20, paddingTop: 16 },
  note: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
});
