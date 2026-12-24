import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { AiSheet } from '@/components/ai-sheet';
import { CommentsSheet } from '@/components/comments-sheet';
import { Button, ErrorText, Field, LinkButton } from '@/components/form';
import { GlassDivider, GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { ReportSheet } from '@/components/report-sheet';
import { ShareSheet } from '@/components/share-sheet';
import { Brand, ink, themed } from '@/constants/brand';
import { deletePost, editCaption, MAX_CAPTION, removeMyTag, reportPost, useKnownPost, type Post } from '@/lib/posts';
import { useSession } from '@/lib/session';

export type PostSheet = 'menu' | 'ai' | 'comments' | 'share';
type Open = PostSheet | 'edit' | 'delete' | 'report';

/** An iPhone needs a moment to close one pop-up before the next one, or another page, can open. */
const AFTER_CLOSING = Platform.OS === 'ios' ? 450 : 0;
const NOTE_MS = 3200;

/**
 * Everything that opens from a post, for one post at a time: the ⋯ menu (edit, delete, report), Ask AI, comments and
 * sending it to a chat. Put `node` at the end of the page. `say` shows a line at the bottom for a moment.
 */
export function usePostSheets({ onDeleted, bottom = 24 }: { onDeleted?: () => void; /** Room for what floats at the bottom of the page. */ bottom?: number } = {}): {
  open: (id: string, sheet: PostSheet) => void;
  busy: boolean;
  say: (words: string) => void;
  node: ReactNode;
} {
  const [id, setId] = useState<string>();
  const [sheet, setSheet] = useState<Open | null>(null);
  const [note, setNote] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const open = useCallback((which: string, what: PostSheet) => {
    setId(which);
    setSheet(what);
  }, []);
  const say = useCallback((words: string) => {
    setNote(words);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(''), NOTE_MS);
  }, []);
  const post = useKnownPost(id);
  const node = (
    <>
      {post ? <Sheets key={post.id} post={post} sheet={sheet} onSheet={setSheet} say={say} onDeleted={onDeleted} /> : null}
      {note ? <View pointerEvents="none" style={[styles.toast, { bottom }]}><Text style={styles.toastText} accessibilityRole="alert">{note}</Text></View> : null}
    </>
  );
  return { open, busy: !!sheet && !!post, say, node };
}

function Sheets({ post, sheet, onSheet, say, onDeleted }: { post: Post; sheet: Open | null; onSheet: (sheet: Open | null) => void; say: (words: string) => void; onDeleted?: () => void }) {
  const { profile } = useSession();
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mine = post.follow === 'me';
  const close = () => {
    if (busy) return;
    onSheet(null);
    setError('');
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (caught) {
      setError((caught as Error).message);
    }
    setBusy(false);
  };
  const saveCaption = () => run(async () => {
    await editCaption(post.id, words);
    onSheet(null);
  });
  const remove = () => run(async () => {
    await deletePost(post.id);
    onSheet(null);
    if (onDeleted) setTimeout(onDeleted, AFTER_CLOSING);
    else say('Post deleted.');
  });
  const report = async (reason: string, text?: string) => {
    onSheet(null);
    try {
      await reportPost(post.id, reason, text);
      say('Reported. Thanks, we’ll review it.');
    } catch (caught) {
      say((caught as Error).message);
    }
  };
  const person = (id: string) => {
    onSheet(null);
    setTimeout(() => (id === profile?.id ? router.dismissTo('/profile') : router.push({ pathname: '/person/[id]', params: { id } })), AFTER_CLOSING);
  };
  return (
    <>
      {/* One pop-up whose content changes: an iPhone can't close one and open another at the same moment. */}
      <GlassModal visible={sheet === 'menu' || sheet === 'edit' || sheet === 'delete'} onClose={close}>
        <GlassPanel style={sheet === 'edit' || sheet === 'delete' ? styles.dialog : undefined}>
          {sheet === 'edit' ? (
            <>
              <Text style={styles.title}>Caption</Text>
              <Field accessibilityLabel="Caption" value={words} onChangeText={setWords} placeholder="Write a caption" multiline maxLength={MAX_CAPTION} style={styles.field} autoFocus />
              <ErrorText message={error} />
              <Button label="Save" onPress={() => void saveCaption()} busy={busy} disabled={words.trim() === (post.caption ?? '')} />
              <LinkButton label="Cancel" onPress={close} disabled={busy} />
            </>
          ) : sheet === 'delete' ? (
            <>
              <Text style={styles.title}>Delete this post?</Text>
              <Text style={styles.text}>Its photos, videos and comments are deleted for everyone. This can’t be undone.</Text>
              <ErrorText message={error} />
              <Button label="Delete" onPress={() => void remove()} busy={busy} />
              <LinkButton label="Cancel" onPress={close} disabled={busy} />
            </>
          ) : mine ? (
            <>
              <GlassItem icon="create-outline" label={post.caption ? 'Edit caption' : 'Add a caption'} onPress={() => { setWords(post.caption ?? ''); setError(''); onSheet('edit'); }} />
              <GlassDivider />
              <GlassItem icon="trash-outline" label="Delete post" danger onPress={() => { setError(''); onSheet('delete'); }} />
            </>
          ) : (
            <>
            {post.tags?.some((one) => one.id === profile?.id) ? (
              <>
                <GlassItem icon="person-remove-outline" label="Remove my tag" onPress={() => { onSheet(null); void removeMyTag(post.id, profile!.id).then(() => say('Your name was taken off this post.'), (caught: Error) => say(caught.message)); }} />
                <GlassDivider />
              </>
            ) : null}
            <GlassItem icon="flag-outline" label="Report post" danger onPress={() => { onSheet(null); setTimeout(() => onSheet('report'), AFTER_CLOSING); }} />
            </>
          )}
        </GlassPanel>
      </GlassModal>
      <ReportSheet visible={sheet === 'report'} title="Report this post" onClose={close} onPick={(reason, text) => void report(reason, text)} />
      <AiSheet post={post} visible={sheet === 'ai'} onClose={close} />
      <ShareSheet post={post} visible={sheet === 'share'} onClose={close} onDone={(said) => { onSheet(null); say(said); }} />
      <CommentsSheet post={post} visible={sheet === 'comments'} onClose={close} onPerson={person} />
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  dialog: { padding: 20, gap: 12 },
  title: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  text: { color: Brand.silver, fontSize: 15, lineHeight: 21 },
  field: { minHeight: 120, maxHeight: 240, textAlignVertical: 'top' },
  toast: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  toastText: { color: Brand.text, fontSize: 14, fontWeight: '600', textAlign: 'center', overflow: 'hidden', backgroundColor: Brand.bubble, borderRadius: 16, borderWidth: 1, borderColor: ink(0.14), paddingHorizontal: 16, paddingVertical: 10 },
}));
