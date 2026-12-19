import { StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';

/** Posts, followers and following. They are all 0 until posts and following are built. */
export function Stats({ posts = 0, followers = 0, following = 0 }: { posts?: number; followers?: number; following?: number }) {
  return (
    <View style={styles.row}>
      {([['Posts', posts], ['Followers', followers], ['Following', following]] as const).map(([label, count]) => (
        <View key={label} style={styles.cell} accessibilityLabel={`${count} ${label.toLowerCase()}`}>
          <Text style={styles.count}>{count}</Text>
          <Text style={styles.label}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', justifyContent: 'space-around' },
  cell: { alignItems: 'center', gap: 2 },
  count: { color: Brand.white, fontSize: 20, fontWeight: '700' },
  label: { color: Brand.silver, fontSize: 13 },
});
