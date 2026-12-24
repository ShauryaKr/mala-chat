import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';

/** Posts, followers and following. Followers and Following open their lists. */
export function Stats({ posts = 0, followers = 0, following = 0, onFollowers, onFollowing }: {
  posts?: number;
  followers?: number;
  following?: number;
  onFollowers?: () => void;
  onFollowing?: () => void;
}) {
  const cells = [['Posts', posts, undefined], ['Followers', followers, onFollowers], ['Following', following, onFollowing]] as const;
  return (
    <View style={styles.row}>
      {cells.map(([label, count, onPress]) => (
        <Pressable key={label} disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${count} ${label.toLowerCase()}`} style={styles.cell}>
          <Text style={styles.count}>{count}</Text>
          <Text style={styles.label}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', justifyContent: 'space-around' },
  cell: { alignItems: 'center', gap: 2, minHeight: 44, justifyContent: 'center' },
  count: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  label: { color: Brand.silver, fontSize: 13 },
}));
