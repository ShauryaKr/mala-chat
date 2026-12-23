// DEMO: made-up posts to show the layout. Real photos and videos come with uploads.
// A post is a photo or a video (portrait or landscape) with an optional caption.
// Text-only content belongs in stories, never in posts.
export type DemoPost = {
  id: string;
  name: string;
  place: string;
  lang: string;
  kind: 'photo' | 'video';
  /** Original shape of the media. */
  width: number;
  height: number;
  /** Video length, for the badge. */
  seconds?: number;
  caption: string;
  /** English version of the caption, for Translate under Ask AI. Empty when the caption is already English. */
  translation: string;
  likes: number;
  comments: number;
  reposts: number;
  shares: number;
  tint: string;
  label: string;
  /** More than one picture in the post. The first is the same as `tint` and `label`. */
  pictures?: { tint: string; label: string }[];
};

export const DEMO_POSTS: DemoPost[] = [
  { id: 'p1', name: 'Priya Sharma', place: 'Patna', lang: 'हिन्दी', kind: 'photo', width: 4, height: 5, caption: 'सुबह की चाय और बारिश ☕🌧️ गंगा किनारे की एक शांत सुबह।', translation: 'Morning tea and the rain ☕🌧️ A quiet morning by the Ganga.', likes: 1284, comments: 96, reposts: 41, shares: 22, tint: '#3A2616', label: 'Portrait photo · 4:5', pictures: [{ tint: '#3A2616', label: 'Portrait photo · 4:5' }, { tint: '#23303A', label: 'Second photo' }, { tint: '#2A3A20', label: 'Third photo' }, { tint: '#3A1F33', label: 'Fourth photo' }] },
  { id: 'p2', name: 'Arjun Reddy', place: 'Hyderabad', lang: 'English', kind: 'photo', width: 16, height: 9, caption: 'Weekend trek done. Worth every step. 🏔️', translation: '', likes: 842, comments: 41, reposts: 12, shares: 9, tint: '#16303A', label: 'Landscape photo · 16:9', pictures: [{ tint: '#16303A', label: 'Landscape photo · 16:9' }, { tint: '#1F3A2B', label: 'Second photo' }] },
  { id: 'p3', name: 'Meera Nair', place: 'Kochi', lang: 'മലയാളം', kind: 'video', width: 9, height: 16, seconds: 24, caption: 'ഇന്നത്തെ സൂര്യാസ്തമയം 🌅 കടൽത്തീരത്ത് നിന്ന്.', translation: 'Today’s sunset 🌅 from the beach.', likes: 2310, comments: 188, reposts: 151, shares: 226, tint: '#3A1620', label: 'Tall video · 9:16 (cropped in the feed)' },
  { id: 'p4', name: 'Kabir Singh', place: 'Jaipur', lang: 'हिन्दी', kind: 'photo', width: 21, height: 9, caption: 'हवा महल का पूरा नज़ारा।', translation: 'The whole view of Hawa Mahal.', likes: 512, comments: 18, reposts: 5, shares: 7, tint: '#3A3416', label: 'Ultra-wide photo · 21:9 (cropped in the feed)' },
];

/** The feed shows media at its own shape, but never taller than 3:4 or wider than 1.91:1. */
export const FEED_MIN_ASPECT = 3 / 4;
export const FEED_MAX_ASPECT = 1.91;

export function feedAspect(post: Pick<DemoPost, 'width' | 'height'>) {
  return Math.min(FEED_MAX_ASPECT, Math.max(FEED_MIN_ASPECT, post.width / post.height));
}
