import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, FlatList, Modal, Platform, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { LinkButton } from '@/components/form';
import { GlassRing } from '@/components/glass-ring';
import { Pressable } from '@/components/pressable';
import { ReportSheet } from '@/components/report-sheet';
import { Brand, ink, themed } from '@/constants/brand';
import { addComment, deleteComment, likeComment, loadComments, MAX_COMMENT, reportComment, type Comment } from '@/lib/comments';
import { useKeyboardHeight } from '@/lib/keyboard';
import { translated } from '@/lib/post-ai';
import type { Post } from '@/lib/posts';
import { useSession } from '@/lib/session';
import { shortAgo } from '@/lib/time';

const LIKED = '#FF3B4E';
type Replies = { list: Comment[]; more: boolean; open: boolean; busy?: boolean };
type Row = { key: string; comment: Comment } | { key: string; under: Comment; label: string; act: 'show' | 'hide'; busy: boolean };

/** The comments of a post, rising from the bottom: read, like, reply, write, delete and report. */
export function CommentsSheet({ post, visible, onClose, onPerson }: { post: Post; visible: boolean; onClose: () => void; onPerson: (id: string) => void }) {
  const { profile } = useSession();
  const me = profile!;
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const [list, setList] = useState<Comment[]>();
  const [more, setMore] = useState(false);
  const [replies, setReplies] = useState<Record<string, Replies>>({});
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [words, setWords] = useState('');
  const [answering, setAnswering] = useState<Comment>();
  const [sending, setSending] = useState(false);
  /** The comment whose Delete or Report is showing. */
  const [options, setOptions] = useState('');
  const [reporting, setReporting] = useState<Comment>();
  const [originals, setOriginals] = useState<Record<string, boolean>>({});
  const busy = useRef(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const asked = useRef(new Set<string>());

  /** Changes one comment, wherever it is on the screen. */
  const edit = useCallback((id: string, how: (comment: Comment) => Comment | undefined) => {
    const all = (comments: Comment[]) => comments.map((c) => (c.id === id ? how(c) : c)).filter((c): c is Comment => !!c);
    setList((now) => now && all(now));
    setReplies((now) => Object.fromEntries(Object.entries(now).map(([key, value]) => [key, { ...value, list: all(value.list) }])));
  }, []);
  /** Comments by people I share no language with are translated by themselves. */
  const read = useCallback(
    (comments: Comment[]) => {
      for (const comment of comments) {
        if (!comment.foreign_words || comment.translation || asked.current.has(comment.id)) continue;
        asked.current.add(comment.id);
        void translated('comments', comment.id).then((translation) => translation && edit(comment.id, (c) => ({ ...c, translation })));
      }
    },
    [edit],
  );
  const load = useCallback(async () => {
    setProblem('');
    try {
      const got = await loadComments(post.id);
      setList(got.list);
      setMore(got.more);
      read(got.list);
    } catch (caught) {
      setProblem((caught as Error).message);
    }
  }, [post.id, read]);
  useEffect(() => {
    if (!visible) return;
    setList(undefined);
    setReplies({});
    setOptions('');
    setNote('');
    setAnswering(undefined);
    asked.current.clear();
    void load();
  }, [visible, load]);

  const loadMore = async () => {
    const last = list?.[list.length - 1];
    if (!more || !last || busy.current) return;
    busy.current = true;
    try {
      const got = await loadComments(post.id, { after: last.id });
      setList((now) => [...(now ?? []), ...got.list.filter((c) => !now?.some((other) => other.id === c.id))]);
      setMore(got.more);
      read(got.list);
    } catch {
      // Scrolling on tries again.
    }
    busy.current = false;
  };
  const showReplies = async (parent: Comment) => {
    const had = replies[parent.id];
    if (had && !had.open && had.list.length) return setReplies((now) => ({ ...now, [parent.id]: { ...had, open: true } }));
    setReplies((now) => ({ ...now, [parent.id]: { list: had?.list ?? [], more: true, open: true, busy: true } }));
    try {
      const got = await loadComments(post.id, { parent: parent.id, after: had?.list[had.list.length - 1]?.id });
      setReplies((now) => {
        const known = now[parent.id]?.list ?? [];
        return { ...now, [parent.id]: { list: [...known, ...got.list.filter((c) => !known.some((other) => other.id === c.id))], more: got.more, open: true } };
      });
      read(got.list);
    } catch (caught) {
      setNote((caught as Error).message);
      setReplies((now) => ({ ...now, [parent.id]: { list: had?.list ?? [], more: true, open: !!had?.list.length } }));
    }
  };

  const send = async () => {
    const text = words.trim();
    if (!text || sending) return;
    setSending(true);
    setNote('');
    try {
      const parent = answering ? (answering.parent_id ?? answering.id) : undefined;
      const id = await addComment(post.id, text, parent);
      const mine: Comment = { id, parent_id: parent ?? null, author_id: me.id, name: me.display_name, username: me.username, avatar_path: me.avatar_path, body: text, created_at: new Date().toISOString(), likes: 0, liked: false, replies: 0, foreign_words: false, translation: null };
      if (parent) {
        edit(parent, (c) => ({ ...c, replies: c.replies + 1 }));
        // Replies that weren't loaded yet stay behind "View replies"; this one shows right away.
        setReplies((now) => {
          const had = now[parent];
          const count = list?.find((c) => c.id === parent)?.replies ?? 0;
          return { ...now, [parent]: { list: [...(had?.list ?? []), mine], more: had?.more ?? count > 0, open: true } };
        });
      } else setList((now) => [mine, ...(now ?? [])]);
      setWords('');
      setAnswering(undefined);
    } catch (caught) {
      setNote((caught as Error).message);
    }
    setSending(false);
  };
  const like = async (comment: Comment) => {
    const set = (on: boolean) => edit(comment.id, (c) => (c.liked === on ? c : { ...c, liked: on, likes: Math.max(0, c.likes + (on ? 1 : -1)) }));
    set(!comment.liked);
    try {
      await likeComment(comment.id, !comment.liked);
    } catch (caught) {
      set(comment.liked);
      setNote((caught as Error).message);
    }
  };
  const remove = async (comment: Comment) => {
    setOptions('');
    try {
      await deleteComment(post.id, comment);
      edit(comment.id, () => undefined);
      if (comment.parent_id) edit(comment.parent_id, (c) => ({ ...c, replies: Math.max(0, c.replies - 1) }));
    } catch (caught) {
      setNote((caught as Error).message);
    }
  };
  const report = async (reason: string, text?: string) => {
    const comment = reporting;
    setReporting(undefined);
    setOptions('');
    if (!comment) return;
    try {
      await reportComment(comment.id, reason, text);
      setNote('Reported. Thanks, we’ll review it.');
    } catch (caught) {
      setNote((caught as Error).message);
    }
  };
  const answer = (comment: Comment) => {
    setAnswering(comment);
    // Answering a reply: say who it is for, as all replies stand in one row.
    if (comment.parent_id && comment.username && !words.trim()) setWords(`@${comment.username} `);
    input.current?.focus();
  };

  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const comment of list ?? []) {
      out.push({ key: comment.id, comment });
      const under = replies[comment.id];
      if (under?.open) for (const reply of under.list) out.push({ key: reply.id, comment: reply });
      const shown = under?.open ? under.list.length : 0;
      const rest = comment.replies - shown;
      if (rest > 0 && (!under?.open || under.more)) out.push({ key: `${comment.id}+`, under: comment, act: 'show', busy: !!under?.busy, label: `View ${rest}${shown ? ' more' : ''} ${rest === 1 ? 'reply' : 'replies'}` });
      else if (shown) out.push({ key: `${comment.id}-`, under: comment, act: 'hide', busy: false, label: 'Hide replies' });
    }
    return out;
  }, [list, replies]);

  const line = (comment: Comment) => {
    const mine = comment.author_id === me.id;
    const translation = comment.translation && comment.translation !== comment.body && comment.foreign_words ? comment.translation : undefined;
    const original = !translation || originals[comment.id];
    return (
      <View style={[styles.line, !!comment.parent_id && styles.reply]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Open the profile of ${comment.name}`} onPress={() => onPerson(comment.author_id)}>
          <Avatar path={comment.avatar_path} name={comment.name} size={comment.parent_id ? 28 : 38} />
        </Pressable>
        <View style={styles.flex}>
          <Text style={styles.who} numberOfLines={1}>{comment.username ?? comment.name}  <Text style={styles.when}>{shortAgo(comment.created_at)}{comment.author_id === post.author_id ? ' · Author' : ''}</Text></Text>
          <Text style={styles.body}>{original ? comment.body : translation}</Text>
          {translation ? (
            <Pressable accessibilityRole="button" accessibilityLabel={original ? 'See translation' : 'See original'} hitSlop={6} style={styles.left} onPress={() => setOriginals((now) => ({ ...now, [comment.id]: !original }))}>
              <Text style={styles.translated}>{original ? 'See translation' : 'Translated by AI · See original'}</Text>
            </Pressable>
          ) : null}
          <View style={styles.acts}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Reply to ${comment.name}`} hitSlop={8} onPress={() => answer(comment)}><Text style={styles.act}>Reply</Text></Pressable>
            {options === comment.id ? (
              <>
                {mine || post.follow === 'me' ? <Pressable accessibilityRole="button" accessibilityLabel="Delete comment" hitSlop={8} onPress={() => void remove(comment)}><Text style={[styles.act, styles.danger]}>Delete</Text></Pressable> : null}
                {mine ? null : <Pressable accessibilityRole="button" accessibilityLabel="Report comment" hitSlop={8} onPress={() => setReporting(comment)}><Text style={[styles.act, styles.danger]}>Report</Text></Pressable>}
                <Pressable accessibilityRole="button" accessibilityLabel="Cancel" hitSlop={8} onPress={() => setOptions('')}><Text style={styles.act}>Cancel</Text></Pressable>
              </>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={`More about the comment by ${comment.name}`} hitSlop={10} onPress={() => setOptions(comment.id)}><Ionicons name="ellipsis-horizontal" size={16} color={Brand.silver} /></Pressable>
            )}
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`${comment.liked ? 'Unlike' : 'Like'} the comment by ${comment.name}${comment.likes ? `, ${comment.likes}` : ''}`} style={styles.heart} hitSlop={6} onPress={() => void like(comment)}>
          <Ionicons name={comment.liked ? 'heart' : 'heart-outline'} size={18} color={comment.liked ? LIKED : Brand.silver} />
          {comment.likes ? <Text style={styles.likes}>{comment.likes}</Text> : null}
        </Pressable>
      </View>
    );
  };

  const room = screen.height - keyboard - Math.max(insets.top, 12) - 12;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.stage, { paddingBottom: keyboard }]}>
        <Pressable accessibilityLabel="Close comments" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.panel, { height: Math.min(room, screen.height * 0.78) }]} testID="comments">
          <BlurView intensity={60} tint={Brand.scheme} blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
          <View style={styles.head}>
            <Text style={styles.title} accessibilityRole="header">Comments</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.close} onPress={onClose}><Ionicons name="close" size={22} color={Brand.text} /></Pressable>
          </View>
          <FlatList
            data={rows}
            keyExtractor={(row) => row.key}
            style={styles.flex}
            contentContainerStyle={styles.list}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            onEndReachedThreshold={0.6}
            onEndReached={() => void loadMore()}
            renderItem={({ item: row }) =>
              'comment' in row ? line(row.comment) : (
                <Pressable accessibilityRole="button" style={styles.under} disabled={row.busy} onPress={() => (row.act === 'show' ? void showReplies(row.under) : setReplies((now) => ({ ...now, [row.under.id]: { ...now[row.under.id], open: false } })))}>
                  <View style={styles.dash} />
                  <Text style={styles.act}>{row.busy ? 'Loading…' : row.label}</Text>
                </Pressable>
              )
            }
            ListEmptyComponent={
              problem ? (
                <View style={styles.empty}><Text style={styles.quiet}>{problem}</Text><LinkButton label="Try again" onPress={() => void load()} /></View>
              ) : !list ? <View style={styles.empty}><GlassRing size={40} /></View> : (
                <View style={styles.empty}><Text style={styles.none}>No comments yet</Text><Text style={styles.quiet}>Write the first one.</Text></View>
              )
            }
            ListFooterComponent={more ? <ActivityIndicator color={Brand.accent} style={styles.wait} /> : undefined}
          />
          {note ? <Text style={styles.note} accessibilityRole="alert">{note}</Text> : null}
          {answering ? (
            <View style={styles.to}>
              <Text style={[styles.quiet, styles.flex]} numberOfLines={1}>Replying to {answering.name}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Stop replying" hitSlop={10} onPress={() => setAnswering(undefined)}><Ionicons name="close-circle" size={20} color={Brand.silver} /></Pressable>
            </View>
          ) : null}
          <View style={[styles.write, { paddingBottom: keyboard ? 10 : Math.max(insets.bottom, 10) }]}>
            <Avatar path={me.avatar_path} name={me.display_name} size={36} />
            <TextInput
              ref={input}
              value={words}
              onChangeText={setWords}
              placeholder={answering ? 'Write a reply' : 'Add a comment'}
              placeholderTextColor={Brand.gray}
              accessibilityLabel={answering ? 'Write a reply' : 'Add a comment'}
              multiline
              // The website's box starts one line tall and grows with the words, like the phone's.
              rows={Platform.OS === 'web' ? 1 : undefined}
              maxLength={MAX_COMMENT}
              onKeyPress={(event) => {
                // On a computer Enter sends and Shift+Enter starts a new line.
                const key = event.nativeEvent as unknown as KeyboardEvent;
                if (Platform.OS !== 'web' || key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
                event.preventDefault();
                void send();
              }}
              style={[styles.input, Platform.OS === 'web' && ({ fieldSizing: 'content' } as object)]}
            />
            <Pressable accessibilityRole="button" accessibilityLabel="Send comment" disabled={!words.trim() || sending} style={[styles.send, (!words.trim() || sending) && styles.off]} onPress={() => void send()}>
              {sending ? <ActivityIndicator color={Brand.onSaffron} /> : <Ionicons name="arrow-up" size={22} color={Brand.onSaffron} />}
            </Pressable>
          </View>
        </View>
      </View>
      <ReportSheet visible={!!reporting} title="Report this comment" onClose={() => setReporting(undefined)} onPick={(reason, text) => void report(reason, text)} />
    </Modal>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  stage: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' },
  panel: { width: '100%', maxWidth: 640, alignSelf: 'center', borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', backgroundColor: Brand.glass, borderWidth: 1, borderBottomWidth: 0, borderColor: ink(0.14) },
  head: { height: 54, alignItems: 'center', justifyContent: 'center' },
  title: { color: Brand.text, fontSize: 17, fontWeight: '700' },
  close: { position: 'absolute', right: 8, top: 5, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 16, paddingBottom: 16, flexGrow: 1 },
  line: { flexDirection: 'row', gap: 10, paddingVertical: 9 },
  reply: { paddingLeft: 48 },
  who: { color: Brand.text, fontSize: 13, fontWeight: '700' },
  when: { color: Brand.silver, fontWeight: '400' },
  body: { color: Brand.text, fontSize: 15, lineHeight: 21, marginTop: 1 },
  left: { alignSelf: 'flex-start', marginTop: 2 },
  translated: { color: Brand.accent, fontSize: 12, fontWeight: '600' },
  acts: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 6, minHeight: 20 },
  act: { color: Brand.silver, fontSize: 13, fontWeight: '700' },
  danger: { color: Brand.danger },
  heart: { alignItems: 'center', minWidth: 30, paddingTop: 14 },
  likes: { color: Brand.silver, fontSize: 12 },
  under: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 48, minHeight: 36 },
  dash: { width: 24, height: 1, backgroundColor: ink(0.3) },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 40 },
  none: { color: Brand.text, fontSize: 18, fontWeight: '700' },
  quiet: { color: Brand.silver, fontSize: 14 },
  wait: { padding: 14 },
  note: { color: Brand.accent, fontSize: 14, fontWeight: '600', paddingHorizontal: 16, paddingVertical: 8 },
  to: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 36, backgroundColor: ink(0.06) },
  write: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: ink(0.16) },
  input: { flex: 1, color: Brand.text, fontSize: 16, minHeight: 40, maxHeight: 110, borderRadius: 20, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, backgroundColor: ink(0.08) },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
}));
