// What the "stories" function does, kept apart from the server parts so it can be tested on its own.
// The photo or video itself is uploaded with the "posts" function's "upload" (the same bucket and the same rules).
//
//   rail    : who has a story now, for the row on Home. Also erases stories that are over, every ten minutes at most
//   of      : one person's stories
//   one     : one story, for one that was sent to a chat or named me
//   publish : checks that the file really arrived, then makes the story
//   delete  : deletes a story and its files
import { cleanUp, TYPES } from '../posts/handler.mjs';

export const MAX_SECONDS = 60;
export const MAX_TEXTS = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId = (value) => typeof value === 'string' && UUID.test(value);
const whole = (value, max, min = 1) => Number.isInteger(value) && value >= min && value <= max;
const length = (words) => [...words].length;

/** When this running copy of the function last erased what is over. */
let cleanedAt = 0;
const CLEAN_EVERY_MS = 10 * 60_000;

/** Something the person can be told. Anything else is only logged. */
class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const fromDatabase = (error) => (error.code === 'P0001' ? new Problem(error.message) : new Error(error.message));

/** Only the known parts of a text on a story, each inside its limits. */
function cleanText(item) {
  const words = typeof item?.text === 'string' ? item.text.trim() : '';
  const inside = (value) => typeof value === 'number' && value >= 0 && value <= 1;
  if (!words || length(words) > 200 || !inside(item.x) || !inside(item.y) || !whole(item.size, 3) || !whole(item.color, 20, 0) || !whole(item.style, 2, 0) || (item.user != null && !isId(item.user))) {
    throw new Problem('A text on the story can’t be used. Change it and try again.');
  }
  const near = (value) => Math.round(value * 10000) / 10000;
  return { text: words, x: near(item.x), y: near(item.y), size: item.size, color: item.color, style: item.style, ...(item.user ? { user: item.user } : {}) };
}

/** `later` keeps the function running for work nobody has to wait for. */
export async function handle({ body, userId, r2, asUser, admin, later = () => undefined }) {
  const call = async (who, name, args) => {
    const { data, error } = await who.rpc(name, args);
    if (error) throw fromDatabase(error);
    return data;
  };
  const link = async (path) => (path ? r2.viewLink(path) : null);
  /** Swaps the stored paths for links. The path stays as a key, so the app can recognise a file it already has. */
  const withLinks = (rows) => Promise.all((rows ?? []).map(async ({ path, thumb, ...row }) => ({ ...row, key: path, url: await link(path), thumbKey: thumb, thumbUrl: await link(thumb) })));

  switch (body?.action) {
    case 'rail':
      // People open Home all day, so a story's files go soon after its 24 hours, not only when someone uploads.
      if (Date.now() - cleanedAt > CLEAN_EVERY_MS) {
        cleanedAt = Date.now();
        later(cleanUp({ r2, admin }));
      }
      return { people: await Promise.all((await call(asUser, 'story_rail', {}) ?? []).map(async ({ thumb, ...row }) => ({ ...row, thumbKey: thumb, thumbUrl: await link(thumb) }))) };

    case 'of':
      if (!isId(body.user)) throw new Problem('Not found', 404);
      return { stories: await withLinks(await call(asUser, 'stories_of', { p_user: body.user })) };

    case 'one':
      if (!isId(body.id)) throw new Problem('Not found', 404);
      return { stories: await withLinks(await call(asUser, 'story_rows', { p_ids: [body.id] })) };

    case 'publish': {
      const { id, story, chats = [] } = body;
      if (!isId(id) || !story || !['image', 'video', 'text'].includes(story.kind) || !['all', 'close', 'sent'].includes(story.audience)) throw new Problem('Something is missing. Try again.');
      if (!Array.isArray(chats) || chats.length > 5 || !chats.every(isId)) throw new Problem('Choose up to 5 of your chats.');
      const texts = story.texts ?? [];
      if (!Array.isArray(texts) || texts.length > MAX_TEXTS) throw new Problem(`A story can have up to ${MAX_TEXTS} texts.`);
      if (story.caption != null && (typeof story.caption !== 'string' || length(story.caption) > 500)) throw new Problem('A caption can have up to 500 characters.');
      const clean = {
        kind: story.kind,
        audience: story.audience,
        fit: story.fit === 'contain' ? 'contain' : 'cover',
        background: whole(story.background, 20, 0) ? story.background : 0,
        caption: story.caption ?? null,
        texts: texts.map(cleanText),
      };
      if (story.kind === 'text') {
        if (!clean.texts.length) throw new Problem('Write something first.');
      } else {
        const mine = (path) => typeof path === 'string' && path.startsWith(`posts/${userId}/`);
        if (!mine(story.path) || !mine(story.thumb) || !whole(story.width, 20000) || !whole(story.height, 20000)) throw new Problem('The photo or video is missing. Try again.');
        const video = story.kind === 'video';
        // A second of room, because phones don't cut at the exact millisecond.
        if (video && !(typeof story.seconds === 'number' && story.seconds > 0 && story.seconds <= MAX_SECONDS + 1)) throw new Problem(`A story video can be up to ${MAX_SECONDS} seconds.`);
        await Promise.all([[story.path, story.kind], [story.thumb, 'thumb']].map(async ([path, role]) => {
          const found = await r2.look(path);
          if (!found) throw new Problem('The photo or video didn’t finish uploading. Try again.');
          if (!Object.hasOwn(TYPES[role].types, found.type) || found.size < 1 || found.size > TYPES[role].max) throw new Problem('The photo or video is too big or the wrong kind.');
        }));
        Object.assign(clean, { path: story.path, thumb: story.thumb, width: story.width, height: story.height, seconds: video ? Math.round(story.seconds * 100) / 100 : null });
      }
      return { id: await call(admin, 'publish_story', { p_author: userId, p_id: id, p_story: clean, p_chats: story.audience === 'sent' ? chats : [] }) };
    }

    case 'delete': {
      if (!isId(body.id)) throw new Problem('Not found', 404);
      const paths = (await call(asUser, 'delete_story', { p_story: body.id }) ?? []).filter(Boolean);
      // The story is gone either way. Files that can't be erased now stay in the trash and are tried again later.
      try {
        if (paths.length) {
          await r2.erase(paths);
          const { error } = await admin.from('post_trash').delete().in('path', paths);
          if (error) throw new Error(error.message);
        }
      } catch (problem) {
        console.error('Erasing files failed', problem);
      }
      return { deleted: true };
    }

    default:
      throw new Problem('Unknown action');
  }
}

/** Runs `handle` and turns what happened into an answer for the app. */
export async function answer(input) {
  try {
    return { status: 200, body: await handle(input) };
  } catch (problem) {
    if (problem instanceof Problem) return { status: problem.status, body: { error: problem.message } };
    console.error('stories failed', problem);
    return { status: 500, body: { error: 'Something went wrong. Try again.' } };
  }
}
