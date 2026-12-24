import { Ionicons } from '@expo/vector-icons';
import { requireOptionalNativeModule } from 'expo';
import { createElement } from 'react';
import { Image, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/pressable';
import { Night as Brand } from '@/constants/brand';
import { openLink } from '@/lib/link-preview';

// Phone builds made before expo-video was added can't play video inside the app.
export const canPlayVideo = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoVideo');
export const NativeVideo = canPlayVideo ? (require('@/components/video-player') as typeof import('@/components/video-player')).VideoPlayer : undefined;

/** A photo or video shown full screen inside the app, with a close button. */
export function MediaViewer({ kind, uri, onClose }: { kind: 'image' | 'video'; uri: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.screen}>
        {kind === 'image' ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={{ width, height }}
            maximumZoomScale={4}
            minimumZoomScale={1}
            centerContent
            bouncesZoom
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}>
            <Image source={{ uri }} accessibilityLabel="Photo" style={{ width, height }} resizeMode="contain" />
          </ScrollView>
        ) : Platform.OS === 'web' ? (
          createElement('video', { src: uri, controls: true, autoPlay: true, playsInline: true, style: { width: '100%', height: '100%', background: '#000' } })
        ) : NativeVideo ? (
          <View style={[styles.flex, { paddingTop: insets.top + 56, paddingBottom: insets.bottom }]}>
            <NativeVideo uri={uri} />
          </View>
        ) : (
          <View style={styles.old}>
            <Text style={styles.oldText}>Update the app to play videos inside it.</Text>
            <Pressable accessibilityRole="button" onPress={() => openLink(uri)} style={styles.oldButton}>
              <Text style={styles.oldButtonText}>Open in browser</Text>
            </Pressable>
          </View>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={[styles.close, { top: insets.top + 8 }]}>
          <Ionicons name="close" size={26} color={Brand.text} />
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  flex: { flex: 1 },
  close: { position: 'absolute', left: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(30,30,34,0.85)', alignItems: 'center', justifyContent: 'center' },
  old: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  oldText: { color: Brand.text, fontSize: 16, textAlign: 'center' },
  oldButton: { minHeight: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  oldButtonText: { color: Brand.onSaffron, fontSize: 16, fontWeight: '600' },
});
