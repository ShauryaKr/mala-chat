import { BlockSheet, type BlockKind } from '@/components/block-sheet';
import { ReportSheet } from '@/components/report-sheet';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, LinkButton } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { PostGrid } from '@/components/post-grid';
import { PressableLabel } from '@/components/pressable-label';
import { SmallButton } from '@/components/small-button';
import { Stats } from '@/components/stats';
import { StoryFace } from '@/components/story-row';
import { Brand, themed } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { useStartCall } from '@/lib/start-call';
import { useLiveReload } from '@/lib/live';
import { spokenAll, useSpoken } from '@/lib/languages';
import { countPosts, usePosts } from '@/lib/posts';
import { useCopy } from '@/lib/saved-copy';
import { supabase } from '@/lib/supabase';

type Person = { id: string; display_name: string; username: string | null; language: string | null; bio: string | null; avatar_path: string | null; conversation_id: string | null };

type Safety = { block_kind: 'personal' | 'complete' | null; restricted: boolean; username: string | null; avatar_path: string | null };

type Relation = {
  followers: number; following: number; i_follow: boolean; follows_me: boolean;
  chat_status: 'active' | 'request' | 'declined' | null; requested_by_me: boolean; direct_ok: boolean;
  requested: boolean; is_private: boolean; can_message: boolean; asked_me?: boolean;
};

/** Another person's profile: photo (if they allow it), name, language and bio, with Follow and Message. */
export default function PersonPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PersonScreen key={id} id={id} />;
}

function PersonScreen({ id }: { id: string }) {
  const { profile } = useSession();
  // The last copy of this profile shows at once, then what is new.
  const [person, setPerson] = useCopy<Person | null>(`person:${id}`);
  const [error, setError] = useState('');
  const call = useStartCall(setError);
  const [relation, setRelation] = useCopy<Relation>(`relation:${id}`);
  const [answering, setAnswering] = useState(false);
  const [following, setFollowing] = useState(false);
  const [unfollowAsk, setUnfollowAsk] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reported, setReported] = useState(false);
  const [safety, setSafety] = useCopy<Safety>(`safety:${id}`);
  const [doing, setDoing] = useState(false);

  useEffect(() => {
    supabase.rpc('person_profile', { p_user: id }).then(({ data, error: failed }) => {
      if (failed) setError('Couldn’t load this profile. Check your internet and try again.');
      // Without internet the last copy stays.
      setPerson((old) => (failed && old ? old : ((data as Person[] | null)?.[0] ?? null)));
    });
  }, [id, setPerson]);

  const loadRelation = useCallback(() => {
    supabase.rpc('person_relation', { p_user: id }).then(({ data }) => {
      const row = (data as Relation[] | null)?.[0];
      if (row) setRelation(row);
    });
  }, [id, setRelation]);
  const loadSafety = useCallback(() => {
    supabase.rpc('person_safety', { p_user: id }).then(({ data }) => {
      const row = (data as Safety[] | null)?.[0];
      if (row) setSafety(row);
    });
  }, [id, setSafety]);
  const [posts = 0, setPosts] = useCopy<number>(`posts-of:${id}`);
  const { load: loadPosts } = usePosts(id);
  const loadAll = useCallback(() => {
    loadRelation();
    loadSafety();
    countPosts(id).then((count) => count !== undefined && setPosts(count));
  }, [id, loadRelation, loadSafety, setPosts]);
  const refresh = () => {
    loadAll();
    return locked ? undefined : loadPosts(true).catch(() => undefined);
  };
  useFocusEffect(loadAll);
  useLiveReload(loadAll);

  /** Unblock, switch the kind of block, or restrict, then reload this page. */
  async function safetyAction(rpc: string, args: Record<string, unknown>) {
    setDoing(true);
    setError('');
    const result = await supabase.rpc(rpc, { p_user: id, ...args });
    setDoing(false);
    if (result.error) return setError('Couldn’t do that. Check your internet and try again.');
    supabase.rpc('person_profile', { p_user: id }).then(({ data }) => setPerson((data as Person[] | null)?.[0] ?? null));
    loadAll();
  }

  async function toggleFollow() {
    if (!relation) return;
    if ((relation.i_follow || relation.requested) && !unfollowAsk) return setUnfollowAsk(true);
    setFollowing(true);
    setError('');
    const result = await supabase.rpc(relation.i_follow || relation.requested ? 'unfollow_user' : 'follow_user', { p_user: id });
    setFollowing(false);
    setUnfollowAsk(false);
    if (result.error) return setError('Couldn’t do that. Check your internet and try again.');
    loadRelation();
  }

  async function block(kind: BlockKind) {
    setBlockOpen(false);
    const result = await supabase.rpc('block_user', { p_user: id, p_kind: kind });
    if (result.error) return setError('Couldn’t block. Try again.');
    setPerson(undefined);
    loadAll();
    supabase.rpc('person_profile', { p_user: id }).then(({ data }) => setPerson((data as Person[] | null)?.[0] ?? null));
  }
  async function reportPerson(reason: string, note?: string) {
    setReportOpen(false);
    setError('');
    const result = await supabase.rpc('report_person', { p_user: id, p_reason: reason, p_note: note ?? null });
    if (result.error) return setError(result.error.message);
    setReported(true);
  }

  // A chat exists once either person has started one. Messaging or calling creates it if needed.
  async function conversation() {
    if (person?.conversation_id) return person.conversation_id;
    const { data, error: failed } = await supabase.rpc('start_conversation', { other: id });
    if (failed) throw new Error(failed.message);
    return data as string;
  }
  async function message() {
    setError('');
    try {
      // If this person sent me a request, messaging them back accepts it.
      if (relation && relation.chat_status && relation.chat_status !== 'active' && !relation.requested_by_me && person?.conversation_id) {
        const accepted = await supabase.rpc('respond_request', { p_conversation: person.conversation_id, p_action: 'accept' });
        if (accepted.error) throw new Error(accepted.error.message);
      }
      router.push({ pathname: '/chat/[id]', params: { id: await conversation(), name: person!.display_name } });
    } catch (caught) {
      setError((caught as Error).message);
    }
  }
  async function voice() {
    setError('');
    try {
      await call.start(await conversation());
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  async function answerRequest(action: 'confirm' | 'delete') {
    if (!person) return;
    setAnswering(true);
    setError('');
    const { error: failed } = await supabase.rpc('respond_follow_requests', { p_requesters: [person.id], p_action: action });
    setAnswering(false);
    if (failed) return setError('Couldn’t do that. Check your internet and try again.');
    loadRelation();
  }

  // A private account's posts are hidden until they approve you.
  // Asked again after a follow or an accepted request, which can show more.
  const spoken = useSpoken(id, relation);
  const locked = !!relation && relation.is_private && !relation.i_follow && person?.id !== profile?.id;

  return (
    <Page title="Profile" back>
      {person === undefined || (person === null && safety === undefined) ? (
        <ActivityIndicator color={Brand.accent} style={styles.wait} />
      ) : safety?.block_kind ? (
        <PageScroll onRefresh={loadAll} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
          <View style={styles.top}>
            <Avatar path={safety.avatar_path} name="?" size={88} circle />
            <Stats posts={0} followers={0} following={0} />
          </View>
          <View style={styles.words}>
            {safety.username ? <Text style={styles.name}>@{safety.username}</Text> : null}
            <Text style={styles.note}>
              {safety.block_kind === 'complete' ? 'Complete block' : 'Personal block'}. They aren’t told.
            </Text>
          </View>
          <ErrorText message={error} />
          <View style={styles.stack}>
            <Button label="Unblock" busy={doing} onPress={() => safetyAction('unblock_user', {})} />
            <PressableLabel
              label={safety.block_kind === 'complete' ? 'Switch to Personal block' : 'Switch to Complete block'}
              onPress={() => safetyAction('block_user', { p_kind: safety.block_kind === 'complete' ? 'personal' : 'complete' })}
            />
            <PressableLabel label="Restrict instead" onPress={() => safetyAction('restrict_user', {})} />
          </View>
        </PageScroll>
      ) : person === null ? (
        <View style={styles.content}>
          <Text style={styles.bio}>This profile isn’t available.</Text>
          <ErrorText message={error} />
        </View>
      ) : (
        <PageScroll onRefresh={refresh} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
          {relation?.asked_me && person.id !== profile!.id ? (
            <View style={styles.asked} accessibilityLabel={`${person.display_name} requested to follow you`}>
              <Text style={styles.askedText}>
                <Text style={styles.askedName}>{person.username ?? person.display_name}</Text> requested to follow you.
              </Text>
              <View style={styles.askedButtons}>
                <SmallButton label="Confirm" accessibilityLabel={`Confirm ${person.display_name}`} disabled={answering} onPress={() => answerRequest('confirm')} />
                <SmallButton quiet label="Delete" accessibilityLabel={`Delete request from ${person.display_name}`} disabled={answering} onPress={() => answerRequest('delete')} />
              </View>
            </View>
          ) : null}
          <View style={styles.top}>
            <StoryFace user={person.id} path={person.avatar_path} name={person.display_name} size={88} />
            <Stats posts={posts} followers={relation?.followers ?? 0} following={relation?.following ?? 0} onFollowers={() => router.push({ pathname: '/follow-list/[id]', params: { id: person.id, kind: 'followers' } })} onFollowing={() => router.push({ pathname: '/follow-list/[id]', params: { id: person.id, kind: 'following' } })} />
          </View>
          <View style={styles.words}>
            <Text style={styles.name} numberOfLines={2}>{person.display_name}</Text>
            {person.username ? <Text style={styles.username}>@{person.username}</Text> : null}
            {spoken ? <View style={styles.chip}><Text style={styles.chipText}>{spokenAll(spoken)}</Text></View> : null}
          </View>
          {person.bio ? <Text style={styles.bio}>{person.bio}</Text> : null}
          <ErrorText message={error} />
          {person.id !== profile!.id ? (
            <View style={styles.buttons}>
              <View style={styles.flex}>
                {relation?.i_follow || relation?.requested ? (
                  <PressableLabel label={unfollowAsk ? (relation.requested ? 'Tap again to cancel' : 'Tap again to unfollow') : relation.requested ? 'Requested' : 'Following'} onPress={toggleFollow} />
                ) : (
                  <Button label={relation?.follows_me ? 'Follow back' : 'Follow'} onPress={toggleFollow} busy={following} disabled={!relation} />
                )}
              </View>
              <View style={styles.flex}>{relation && !relation.can_message ? <PressableLabel label="Can’t message" onPress={() => setError('This person isn’t accepting new messages. You can follow them.')} /> : <PressableLabel label="Message" onPress={message} />}</View>
            </View>
          ) : null}
          {person.id !== profile!.id && (relation?.chat_status === 'active' || relation?.direct_ok) ? (
            <PressableLabel label="Voice call" onPress={voice} />
          ) : null}
          {person.id !== profile!.id && relation && relation.chat_status && relation.chat_status !== 'active' && relation.requested_by_me ? (
            <Text style={styles.note}>Your message request was sent. They’ll see your messages when they accept. You can call after that.</Text>
          ) : null}
          {person.id !== profile!.id && relation && relation.can_message && !relation.direct_ok && !relation.chat_status ? (
            <Text style={styles.note}>If you don’t follow each other, your first message goes to their message requests.</Text>
          ) : null}
          {!relation && person.id !== profile!.id ? null : locked ? (
            <View style={styles.lock} accessibilityLabel="This profile is private">
              <View style={styles.lockRing}>
                <Ionicons name="lock-closed-outline" size={44} color={Brand.text} />
              </View>
              <Text style={styles.lockTitle}>This profile is private</Text>
              <Text style={styles.soonText}>Follow this profile to see their photos and videos.</Text>
            </View>
          ) : (
            <PostGrid user={person.id} empty={<View style={styles.soon}><Text style={styles.soonText}>No posts yet.</Text></View>} />
          )}
          {person.id !== profile!.id ? (
            <>
              <LinkButton
                label={safety?.restricted ? 'Unrestrict this person' : 'Restrict this person'}
                onPress={() => safetyAction(safety?.restricted ? 'unrestrict_user' : 'restrict_user', {})}
              />
              <LinkButton label="Block this person" onPress={() => setBlockOpen(true)} />
              <LinkButton label={reported ? 'Reported. Thanks, we’ll review it.' : 'Report this person'} disabled={reported} onPress={() => setReportOpen(true)} />
            </>
          ) : null}
        </PageScroll>
      )}
      <BlockSheet visible={blockOpen} name={person?.display_name ?? 'this person'} onClose={() => setBlockOpen(false)} onChoose={block} />
      <ReportSheet visible={reportOpen} title="Report this person" onClose={() => setReportOpen(false)} onPick={reportPerson} />
      {call.modal}
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  wait: { marginTop: 48 },
  content: { gap: 16, paddingTop: 16, paddingBottom: 48 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  words: { gap: 6 },
  username: { color: Brand.silver, fontSize: 15 },
  name: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  chip: { alignSelf: 'flex-start', backgroundColor: Brand.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { color: Brand.silver, fontSize: 13 },
  bio: { color: Brand.text, fontSize: 16, lineHeight: 22 },
  buttons: { flexDirection: 'row', gap: 12 },
  stack: { gap: 12 },
  note: { color: Brand.gray, fontSize: 14 },
  flex: { flex: 1 },
  soon: { backgroundColor: Brand.surface, borderRadius: 16, padding: 20, alignItems: 'center' },
  asked: { backgroundColor: Brand.surface, borderRadius: 14, padding: 14, gap: 10 },
  askedText: { color: Brand.silver, fontSize: 14 },
  askedName: { color: Brand.text, fontWeight: '800' },
  askedButtons: { flexDirection: 'row', gap: 10 },
  soonText: { color: Brand.gray, fontSize: 14, textAlign: 'center' },
  lock: { alignItems: 'center', gap: 10, paddingVertical: 28 },
  lockRing: { width: 92, height: 92, borderRadius: 46, borderWidth: 2, borderColor: Brand.text, alignItems: 'center', justifyContent: 'center' },
  lockTitle: { color: Brand.text, fontSize: 20, fontWeight: '800' },
}));
