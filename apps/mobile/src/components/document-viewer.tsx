import Ionicons from '@expo/vector-icons/Ionicons';
import { Component, useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Platform, StyleSheet, Text, TurboModuleRegistry, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/pressable';
import { Night as Brand } from '@/constants/brand';
import { fetchDocument, openDocument, shareFile } from '@/lib/media-cache';

// The reader is the phone's built-in web view, which shows PDFs, Word/Excel/PowerPoint files and text on iPhone.
// Android's web view can't show PDFs, so Android (and old app builds without it) keeps using the "Open in…" sheet.
const canView = Platform.OS === 'ios' && TurboModuleRegistry.get('RNCWebViewModule') != null;
const WebView = canView ? (require('react-native-webview') as typeof import('react-native-webview')).WebView : undefined;

class Guard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Viewer({ uri, name, onClose }: { uri: string; name: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [problem, setProblem] = useState('');
  const folder = uri.slice(0, uri.lastIndexOf('/') + 1);
  const share = async () => {
    const failed = await shareFile(uri, name);
    if (failed) setProblem(failed);
  };
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 50) + 4 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.round} hitSlop={8}>
            <Ionicons name="close" size={26} color={Brand.text} />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>{name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Share or open in another app" onPress={share} style={styles.round} hitSlop={8}>
            <Ionicons name="share-outline" size={24} color={Brand.text} />
          </Pressable>
        </View>
        {problem ? <Text style={styles.problem}>{problem}</Text> : null}
        <View style={styles.body}>
          {WebView ? (
            <Guard onFail={() => setProblem('This file can’t be shown here. Use the share button to open it in another app.')}>
              <WebView
                source={{ uri }}
                originWhitelist={['*']}
                allowingReadAccessToURL={folder}
                allowFileAccess
                startInLoadingState
                renderLoading={() => <ActivityIndicator color={Brand.accent} style={StyleSheet.absoluteFill} />}
                onError={() => setProblem('This file can’t be shown here. Use the share button to open it in another app.')}
                style={styles.web}
              />
            </Guard>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

/**
 * Opens a document from a chat. On iPhone it shows inside the app with a close button and a share button;
 * elsewhere it falls back to the phone's "Open in…" sheet or a browser tab. Render `viewer` once in the screen.
 */
export function useDocumentOpener() {
  const [open, setOpen] = useState<{ uri: string; name: string }>();
  const close = useCallback(() => setOpen(undefined), []);
  const openIt = useCallback(async (chat: string, id: string, path: string, name: string): Promise<string | undefined> => {
    if (!canView) return openDocument(chat, id, path, name);
    const got = await fetchDocument(chat, id, path, name);
    if (!got.uri) return got.problem;
    setOpen({ uri: got.uri, name });
    return undefined;
  }, []);
  const viewer = open ? <Viewer uri={open.uri} name={open.name} onClose={close} /> : null;
  return { open: openIt, viewer };
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Brand.surface },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: Brand.surface },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: Brand.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  problem: { color: Brand.danger, fontSize: 14, textAlign: 'center', padding: 12 },
  body: { flex: 1 },
  web: { flex: 1, backgroundColor: '#FFFFFF' },
});
