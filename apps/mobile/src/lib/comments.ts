import { callPosts, countComments, inOrder } from '@/lib/posts';

export type Comment = {
  id: string;
  parent_id: string | null;
  author_id: string;
  name: string;
  username: string | null;
  avatar_path: string | null;
  body: string;
  created_at: string;
  likes: number;
  liked: boolean;
  replies: number;
  foreign_words: boolean;
  translation: string | null;
};
export const MAX_COMMENT = 1000;
const PAGE = 20;

/** Comments newest first, or the replies to one of them oldest first. */
export async function loadComments(post: string, { parent, after }: { parent?: string; after?: string } = {}) {
  const rows = (await callPosts('post_comment_list', { p_post: post, p_parent: parent ?? null, p_after: after ?? null, p_limit: PAGE + 1 })) as Comment[] | null;
  return { list: (rows ?? []).slice(0, PAGE), more: (rows ?? []).length > PAGE };
}
export async function addComment(post: string, text: string, parent?: string) {
  const id = (await callPosts('add_post_comment', { p_post: post, p_text: text, p_parent: parent ?? null })) as string;
  countComments(post, 1);
  return id;
}
export async function deleteComment(post: string, comment: Comment) {
  await callPosts('delete_post_comment', { p_comment: comment.id });
  countComments(post, -1 - (comment.parent_id ? 0 : comment.replies));
}
export const likeComment = (id: string, on: boolean) => inOrder(`comment:${id}`, () => callPosts('like_post_comment', { p_comment: id, p_on: on }));
export const reportComment = (id: string, reason: string, note?: string) => callPosts('report_post_comment', { p_comment: id, p_reason: reason, p_note: note ?? null });
