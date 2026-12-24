// What the "posts" function does, kept apart from the server parts so it can be tested on its own.
//
//   upload  : checks the files someone wants to post and gives a link to upload each one straight to R2
//   publish : checks that every file really arrived, then makes the post
//   list    : a person's posts with links to their pictures and videos
//   one     : one post
//   home    : the next posts for Home, best first (the database scores them, see 0046_home_feed.sql)
//   reels   : the same for the Reels page (see 0048_reels_story_replies.sql)
//   saved   : the posts someone saved
//   delete  : deletes a post and its files

const MB = 1024 * 1024;
/** What may be stored, and the largest size. A thumb is the small picture for the grid. */
export const TYPES = {
  image: { types: { 'image/jpeg': 'jpg' }, max: 10 * MB },
  video: { types: { 'video/mp4': 'mp4', 'video/quicktime': 'mov' }, max: 50 * MB },
  thumb: { types: { 'image/jpeg': 'jpg' }, max: 1 * MB },
};
export const MAX_ITEMS = 10;
export const MAX_SECONDS = 90;
export const MAX_TAGS = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId = (value) => typeof value === 'string' && UUID.test(value);
const whole = (value, max) => Number.isInteger(value) && value >= 1 && value <= max;

/** Something the person can be told. Anything else is only logged. */
class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
/** Messages the database writes for people come through as they are; other errors don't. */
const fromDatabase = (error) => (error.code === 'P0001' ? new Problem(error.message) : new Error(error.message));

/** Swaps the stored paths for links. The path stays as `key`, so the app can recognise a file it already has. */
async function withLinks(rows, r2) {
  return Promise.all((rows ?? []).map(async (row) => ({
    ...row,
    media: await Promise.all((row.media ?? []).map(async ({ path, thumb, ...item }) => ({
      ...item, key: path, url: await r2.viewLink(path), thumbKey: thumb, thumbUrl: await r2.viewLink(thumb),
    }))),
  })));
}

async function eraseFiles(paths, { r2, admin }) {
  if (!paths.length) return;
  await r2.erase(paths);
  const { error } = await admin.from('post_trash').delete().in('path', paths);
  if (error) throw new Error(error.message);
}
/** Deletes stories that are over, uploads nobody used, and their files. Never stops what the person asked for. */
export async function cleanUp({ r2, admin }) {
  try {
    const { data, error } = await admin.rpc('post_files_to_erase', { p_limit: 50 });
    if (error) throw new Error(error.message);
    await eraseFiles(data ?? [], { r2, admin });
  } catch (problem) {
    console.error('Cleaning up failed', problem);
  }
}

/** Keeps the order, but avoids two posts in a row from the same person where another one of the same kind can go between. */
export function spread(posts, last) {
  const waiting = [...posts];
  const out = [];
  let before = last;
  while (waiting.length) {
    const kind = (post) => `${post.suggested}${post.seen}`;
    const at = waiting.findIndex((post) => post.author_id !== before && kind(post) === kind(waiting[0]));
    const [next] = waiting.splice(Math.max(at, 0), 1);
    out.push(next);
    before = next.author_id;
  }
  return out;
}

/** On Reels people I follow and others are mixed, so only what I have already watched stays at the end. */
export const spreadReels = (posts, last) => {
  const plain = spread(posts.map((post) => ({ ...post, suggested: false, was: post.suggested })), last);
  return plain.map(({ was, ...post }) => ({ ...post, suggested: was }));
};

/** `asUser` runs database functions with the person's own rights; `admin` with the server's. */
export async function handle({ body, userId, r2, asUser, admin, newId = () => crypto.randomUUID() }) {
  const call = async (who, name, args) => {
    const { data, error } = await who.rpc(name, args);
    if (error) throw fromDatabase(error);
    return data;
  };
  const erase = (paths) => eraseFiles(paths, { r2, admin });

  switch (body?.action) {
    case 'upload': {
      const files = body.files;
      if (!Array.isArray(files) || !files.length || files.length > MAX_ITEMS * 2) throw new Problem('Choose up to 10 photos and videos.');
      const wanted = files.map((file) => {
        const rule = Object.hasOwn(TYPES, file?.role) ? TYPES[file.role] : undefined;
        const ending = rule && Object.hasOwn(rule.types, file.type) ? rule.types[file.type] : undefined;
        if (!ending) throw new Problem('This kind of file can’t be posted.');
        if (!whole(file.size, rule.max)) throw new Problem(`This ${file.role === 'video' ? 'video' : 'photo'} is over ${rule.max / MB} MB.`);
        return { path: `posts/${userId}/${newId()}.${ending}`, type: file.type };
      });
      // A little cleaning up each time, so nothing has to run on a clock. If it fails, the next upload tries again.
      await cleanUp({ r2, admin });
      await call(admin, 'note_post_uploads', { p_user: userId, p_files: wanted });
      return { files: await Promise.all(wanted.map(async ({ path, type }) => ({ path, url: await r2.uploadLink(path, type) }))) };
    }

    case 'publish': {
      const { media, caption, place, frame, tags } = body;
      if (!Array.isArray(media) || !media.length || media.length > MAX_ITEMS) throw new Problem('Choose up to 10 photos and videos.');
      if (caption != null && (typeof caption !== 'string' || [...caption].length > 2200)) throw new Problem('A caption can have up to 2,200 characters.');
      if (place != null && (typeof place !== 'string' || [...place.trim()].length > 80)) throw new Problem('A place can have up to 80 characters.');
      if (frame != null && !(typeof frame === 'number' && frame >= 0.74 && frame <= 1.92)) throw new Problem('That shape can’t be used. Choose another one.');
      if (tags != null && (!Array.isArray(tags) || tags.length > MAX_TAGS || !tags.every(isId))) throw new Problem(`You can tag up to ${MAX_TAGS} people.`);
      const mine = (path) => typeof path === 'string' && path.startsWith(`posts/${userId}/`);
      const items = media.map((item) => {
        const video = item?.kind === 'video';
        if (!(video || item?.kind === 'image') || !mine(item.path) || !mine(item.thumb) || !whole(item.width, 20000) || !whole(item.height, 20000)) {
          throw new Problem('A photo or video is missing. Try again.');
        }
        // A second of room, because phones don't cut at the exact millisecond.
        if (video && !(typeof item.seconds === 'number' && item.seconds > 0 && item.seconds <= MAX_SECONDS + 1)) throw new Problem(`A video can be up to ${MAX_SECONDS} seconds.`);
        return { kind: item.kind, path: item.path, thumb: item.thumb, width: item.width, height: item.height, seconds: video ? Math.round(item.seconds * 100) / 100 : null };
      });
      // The size the app told us before the upload isn't proof, so look at what arrived.
      await Promise.all(items.flatMap((item) => [[item.path, item.kind], [item.thumb, 'thumb']]).map(async ([path, role]) => {
        const found = await r2.look(path);
        if (!found) throw new Problem('A photo or video didn’t finish uploading. Try again.');
        if (!Object.hasOwn(TYPES[role].types, found.type) || found.size < 1 || found.size > TYPES[role].max) throw new Problem('A photo or video is too big or the wrong kind.');
      }));
      return { id: await call(admin, 'publish_post', { p_author: userId, p_caption: caption ?? null, p_media: items, p_place: place?.trim() || null, p_frame: frame ?? null, p_tags: tags ?? [] }) };
    }

    case 'list': {
      if (!isId(body.user) || (body.before != null && !isId(body.before))) throw new Problem('Not found', 404);
      const limit = 30;
      // One more than a page, to know whether there are more.
      const rows = await call(asUser, 'posts_of', { p_user: body.user, p_before: body.before ?? null, p_limit: limit + 1 }) ?? [];
      return { posts: await withLinks(rows.slice(0, limit), r2), more: rows.length > limit };
    }

    case 'one': {
      if (!isId(body.id)) throw new Problem('Not found', 404);
      return { post: (await withLinks(await call(asUser, 'post_rows', { p_ids: [body.id] }), r2))[0] ?? null };
    }

    case 'home':
    case 'reels': {
      const skip = body.skip ?? [];
      if (!Array.isArray(skip) || skip.length > 1000 || !skip.every(isId)) throw new Problem('Not found', 404);
      const home = body.action === 'home';
      const limit = home ? 10 : 8;
      const picked = await call(asUser, home ? 'home_feed' : 'reels_feed', { p_skip: skip, p_limit: limit + 1 }) ?? [];
      const page = picked.slice(0, limit);
      const rows = new Map((page.length ? await call(asUser, 'post_rows', { p_ids: page.map((post) => post.id) }) ?? [] : []).map((row) => [row.id, row]));
      const posts = page.filter((post) => rows.has(post.id)).map((post) => ({ ...rows.get(post.id), suggested: post.suggested, seen: post.seen }));
      return { posts: await withLinks((home ? spread : spreadReels)(posts, body.last), r2), more: picked.length > limit };
    }

    case 'saved': {
      if (body.before != null && !isId(body.before)) throw new Problem('Not found', 404);
      const limit = 30;
      const picked = (await call(asUser, 'saved_posts', { p_before: body.before ?? null, p_limit: limit + 1 }) ?? []).map((row) => (typeof row === 'string' ? row : row.id));
      const page = picked.slice(0, limit);
      const rows = new Map((page.length ? await call(asUser, 'post_rows', { p_ids: page }) ?? [] : []).map((row) => [row.id, row]));
      return { posts: await withLinks(page.map((id) => rows.get(id)).filter(Boolean), r2), more: picked.length > limit };
    }

    case 'delete': {
      if (!isId(body.id)) throw new Problem('Not found', 404);
      const paths = await call(asUser, 'delete_post', { p_post: body.id }) ?? [];
      // The post is gone either way. Files that can't be erased now stay in the trash and are tried again later.
      try {
        await erase(paths);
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
    console.error('posts failed', problem);
    return { status: 500, body: { error: 'Something went wrong. Try again.' } };
  }
}
