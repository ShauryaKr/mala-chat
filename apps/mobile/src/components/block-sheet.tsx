import { Text, StyleSheet } from 'react-native';

import { GlassDivider, GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Brand, themed } from '@/constants/brand';

export type BlockKind = 'personal' | 'complete';

/** "Personal block or Complete block?" with one line under each. The blocked person is never told. */
export function BlockSheet({ visible, name, onClose, onChoose }: {
  visible: boolean;
  name: string;
  onClose: () => void;
  onChoose: (kind: BlockKind) => void;
}) {
  return (
    <GlassModal visible={visible} onClose={onClose}>
      <GlassPanel>
        <Text style={styles.title}>Block {name}?</Text>
        <Text style={styles.note}>They won’t be told. They can’t message, call or follow you, or see your posts.</Text>
        <GlassItem
          icon="remove-circle-outline"
          label="Personal block"
          sub="Blocks direct contact only. In shared groups and communities you still see each other’s messages."
          onPress={() => onChoose('personal')}
        />
        <GlassDivider />
        <GlassItem
          icon="ban-outline"
          label="Complete block"
          danger
          sub="Everything above, and in shared groups and communities you stop seeing each other’s messages."
          onPress={() => onChoose('complete')}
        />
        <GlassDivider />
        <GlassItem icon="close-outline" label="Cancel" onPress={onClose} />
      </GlassPanel>
    </GlassModal>
  );
}

const styles = themed(() => StyleSheet.create({
  title: { color: Brand.text, fontSize: 18, fontWeight: '700', paddingHorizontal: 20, paddingTop: 16 },
  note: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
}));
