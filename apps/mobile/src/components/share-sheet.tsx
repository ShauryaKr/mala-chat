import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { StyleSheet, Text } from 'react-native';

import { ChatPicker } from '@/components/chat-picker';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { postLink } from '@/lib/post-link';
import { noteShared, type Post } from '@/lib/posts';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/** Sends a post to up to 5 chats at once. */
export function ShareSheet({ post, visible, onClose, onDone }: { post: Post; visible: boolean; onClose: () => void; onDone: (words: string) => void }) {
  const { profile } = useSession();
  const send = async (chats: string[]) => {
    const failed: string[] = [];
    for (const id of chats) {
      const { error } = await supabase.from('messages').insert({ conversation_id: id, sender_id: profile!.id, kind: 'text', original_text: postLink(post.id), original_language: profile!.language });
      if (error) failed.push(id);
    }
    if (failed.length < chats.length) void noteShared(post.id);
    return failed;
  };
  const copy = async () => {
    await Clipboard.setStringAsync(postLink(post.id));
    onDone('Link copied.');
  };
  return (
    <ChatPicker
      visible={visible}
      onClose={onClose}
      onDone={onDone}
      send={send}
      extra={
        <Pressable accessibilityRole="button" accessibilityLabel="Copy link" onPress={() => void copy()} style={styles.copy}>
          <Ionicons name="link" size={18} color={Brand.accent} />
          <Text style={styles.copyText}>Copy link</Text>
        </Pressable>
      }
    />
  );
}

const styles = themed(() => StyleSheet.create({
  copy: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 10 },
  copyText: { color: Brand.accent, fontSize: 14, fontWeight: '700' },
}));
