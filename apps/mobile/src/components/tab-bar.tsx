import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';

const TABS = [
  { key: 'chats', label: 'Chats', icon: 'chatbubbles', href: '/' },
  { key: 'calls', label: 'Calls', icon: 'call', href: '/calls' },
] as const;

export function TabBar({ current }: { current: 'chats' | 'calls' }) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {TABS.map((tab) => {
        const active = tab.key === current;
        const color = active ? Brand.redBright : Brand.gray;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={styles.tab}
            onPress={() => !active && router.replace(tab.href)}>
            <Ionicons name={active ? tab.icon : `${tab.icon}-outline`} size={24} color={color} />
            <Text style={[styles.label, { color }]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: Brand.surface },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 12, fontWeight: '600' },
});
