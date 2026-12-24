import { setTranslation, type Post } from '@/lib/posts';
import { nearDatabase } from '@/lib/near-database';
import { supabase } from '@/lib/supabase';

export type Verdict = 'true' | 'mostly_true' | 'misleading' | 'false' | 'unclear' | 'nothing_to_check';
export type Answer = {
  text: string;
  /** Only for a fact check. */
  verdict?: Verdict;
  sources: { title: string; url: string }[];
  searches: string[];
  /** The AI couldn't look at everything (a long video, or many photos). */
  partly?: boolean;
  /** Questions left today. */
  left: number;
};

async function askServer<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(nearDatabase('post-ai'), { body });
  if (!error) return data as T;
  let said: string | undefined;
  try {
    said = ((await (error as { context?: Response }).context?.json()) as { error?: string } | undefined)?.error;
  } catch {
    // Not an answer from our function.
  }
  throw new Error(said ?? 'Couldn’t connect. Check your internet and try again.');
}

/** Explains a post, or checks its facts. Throws words that can be shown. */
export async function askAbout(id: string, what: 'explain' | 'check'): Promise<Answer> {
  const answer = await askServer<Answer & { limit_reached?: boolean; limit?: number }>({ action: 'ask', id, what });
  if (answer.limit_reached) throw new Error(`You’ve used all ${answer.limit ?? 10} questions for today. You can ask again tomorrow.`);
  return answer;
}

// ---- Translations. Asked for one by one as things come on the screen, sent together.
type Kind = 'posts' | 'comments';
type Wish = { kind: Kind; id: string; done: (words: string | undefined) => void };
let wishes: Wish[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
/** Today's allowance is used up: nothing is translated by itself until the app starts again. */
let full = false;

async function sendWishes() {
  timer = undefined;
  const now = wishes.slice(0, 20);
  wishes = wishes.slice(20);
  if (wishes.length) timer = setTimeout(sendWishes, 0);
  const ids = (kind: Kind) => [...new Set(now.filter((wish) => wish.kind === kind).map((wish) => wish.id))];
  let got: { posts?: Record<string, string>; comments?: Record<string, string>; limit_reached?: boolean } = {};
  try {
    got = await askServer({ action: 'translate', posts: ids('posts'), comments: ids('comments') });
    if (got.limit_reached) full = true;
  } catch {
    // They stay in their own language, with Translate to try again.
  }
  now.forEach((wish) => wish.done(got[wish.kind]?.[wish.id]));
}

/** The words in my language, or nothing if that didn't work. */
export function translated(kind: Kind, id: string): Promise<string | undefined> {
  return new Promise((done) => {
    wishes.push({ kind, id, done });
    timer ??= setTimeout(sendWishes, 60);
  });
}

const tried = new Set<string>();
/** Translates a caption by itself, once, when its writer and I share no language. */
export async function translateIfForeign(post: Post) {
  if (!post.foreign_words || !post.caption || post.translation || full || tried.has(post.id)) return;
  tried.add(post.id);
  const words = await translated('posts', post.id);
  if (words) setTranslation(post.id, words);
}
export const translationsUsedUp = () => full;

/** The words on a story in my language: its caption first, then its texts. Nothing if that didn't work. */
export async function translateStory(id: string): Promise<string[] | undefined> {
  if (full) return undefined;
  try {
    const { words, limit_reached } = await askServer<{ words?: string[]; limit_reached?: boolean }>({ action: 'story', id });
    if (limit_reached) full = true;
    return words;
  } catch {
    return undefined;
  }
}
