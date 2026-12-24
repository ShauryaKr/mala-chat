import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { memo, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { PostActions, PostPeople, TranslatedNote } from '@/components/post-actions';
import { PostMedia } from '@/components/post-media';
import type { PostSheet } from '@/components/post-sheets';
import { Pressable } from '@/components/pressable';
import { SmallButton } from '@/components/small-button';
import { Brand, ink, themed } from '@/constants/brand';
import { translateIfForeign } from '@/lib/post-ai';
import { followAuthor, likePost, readsTranslated, type Post } from '@/lib/posts';
import { shortAgo } from '@/lib/time';

/** One post on Home. */
export const PostCard = memo(function PostCard({ post, active, onSheet, onProblem }: {
  post: Post;
  /** The one being looked at: its video plays and its caption gets translated. */
  active: boolean;
  onSheet: (id: string, sheet: PostSheet) => void;
  onProblem: (words: string) => void;
}) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (active) void translateIfForeign(post);
  }, [active, post]);
  const sheet = (which: PostSheet) => onSheet(post.id, which);
  const words = readsTranslated(post) ? post.translation : post.caption;
  const person = () => (post.follow === 'me' ? router.dismissTo('/profile') : router.push({ pathname: '/person/[id]', params: { id: post.author_id } }));
  const follows = post.follow === 'yes' ? 'Following' : post.follow === 'requested' ? 'Requested' : 'Follow';
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Open the profile of ${post.name}`} style={styles.who} onPress={person}>
          <Avatar path={post.avatar_path} name={post.name} size={42} />
          <View style={styles.flex}>
            <Text style={styles.name} numberOfLines={1}>{post.name}</Text>
            <Text style={styles.when} numberOfLines={1}>{post.suggested ? 'Suggested for you · ' : post.username ? `@${post.username} · ` : ''}{shortAgo(post.created_at)}</Text>
            {post.place ? <Text style={styles.when} numberOfLines={1}>{post.place}</Text> : null}
          </View>
        </Pressable>
        {post.suggested ? <SmallButton label={follows} accessibilityLabel={`${follows} ${post.name}`} quiet={post.follow !== 'no'} onPress={() => void followAuthor(post.author_id, post.follow === 'no').catch((problem: Error) => onProblem(problem.message))} /> : null}
        <Pressable accessibilityRole="button" accessibilityLabel={`More about the post by ${post.name}`} style={styles.more} onPress={() => sheet('menu')}>
          <Ionicons name="ellipsis-horizontal" size={20} color={Brand.silver} />
        </Pressable>
      </View>
      <PostMedia
        post={post}
        active={active}
        onOpen={(n) => router.push(post.kind === 'reel' ? { pathname: '/reel/[id]', params: { id: post.id } } : { pathname: '/post/[id]', params: n ? { id: post.id, n: String(n) } : { id: post.id } })}
        onLike={() => (post.liked ? undefined : void likePost(post.id, true).catch((problem: Error) => onProblem(problem.message)))}
      />
      <PostActions post={post} onSheet={sheet} onProblem={onProblem} />
      {words ? (
        <Pressable accessibilityRole="button" accessibilityLabel={more ? 'Show less' : 'Show the whole caption'} onPress={() => setMore((on) => !on)} style={styles.words}>
          <Text style={styles.caption} numberOfLines={more ? undefined : 2}><Text style={styles.captionName}>{post.name}  </Text>{words}</Text>
        </Pressable>
      ) : null}
      <View style={styles.words}><TranslatedNote post={post} /></View>
      <View style={styles.words}><PostPeople post={post} /></View>
      {post.comments ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Open comments" style={styles.words} hitSlop={6} onPress={() => sheet('comments')}>
          <Text style={styles.view}>{post.comments === 1 ? 'View 1 comment' : `View all ${post.comments.toLocaleString('en-IN')} comments`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  card: { marginTop: 16, gap: 10, backgroundColor: Brand.surface, borderRadius: 24, padding: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: ink(0.1) },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  name: { color: Brand.text, fontSize: 15, fontWeight: '700' },
  when: { color: Brand.silver, fontSize: 13 },
  more: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  words: { paddingHorizontal: 4 },
  caption: { color: Brand.text, fontSize: 14, lineHeight: 20 },
  captionName: { fontWeight: '800' },
  view: { color: Brand.silver, fontSize: 13, fontWeight: '600' },
}));
