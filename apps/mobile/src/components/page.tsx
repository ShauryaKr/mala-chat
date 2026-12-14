import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Brand } from '@/constants/brand';

type Action = { label: string; icon?: keyof typeof Ionicons.glyphMap; onPress: () => void };

export function Page({ title, subtitle, back, action, children }: {
  title: string;
  subtitle?: string;
  back?: boolean;
  /** Buttons on the right. With an icon, the label is only read out by screen readers. */
  action?: Action | Action[];
  children: ReactNode;
}) {
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.column}>
        <View style={styles.header}>
          {back ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={styles.tap}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
              <Text style={styles.back}>‹</Text>
            </Pressable>
          ) : null}
          <View style={styles.titles}>
            <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
            {subtitle ? <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
          </View>
          {[action ?? []].flat().map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              style={styles.tap}
              onPress={item.onPress}>
              {item.icon ? (
                <Ionicons name={item.icon} size={24} color={Brand.white} />
              ) : (
                <Text style={styles.action}>{item.label}</Text>
              )}
            </Pressable>
          ))}
        </View>
        {children}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Brand.black },
  column: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: 16 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: 8 },
  tap: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  back: { color: Brand.white, fontSize: 32 },
  titles: { flex: 1 },
  title: { color: Brand.white, fontSize: 22, fontWeight: '700' },
  subtitle: { color: Brand.gray, fontSize: 13 },
  action: { color: Brand.redBright, fontSize: 16, fontWeight: '600' },
});
