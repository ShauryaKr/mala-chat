// A post or story sent to a chat is a normal text message with nothing but its address. The app shows it as a card.
// Whether someone may see it is decided when their own app asks for it, not by having the address.
const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const LINK = new RegExp(`https://mala\\.chat/(post|story)/(${ID})`);
const ONLY = new RegExp(`^\\s*${LINK.source}\\s*$`);

export const postLink = (id: string) => `https://mala.chat/post/${id}`;
export const storyLink = (id: string) => `https://mala.chat/story/${id}`;
/** What a message shows, when it is only such an address. */
export function sharedInLink(text: string | null | undefined): { what: 'post' | 'story'; id: string } | undefined {
  const found = ONLY.exec(text ?? '');
  return found ? { what: found[1] as 'post' | 'story', id: found[2] } : undefined;
}
/** For one-line previews: words instead of the address. */
export const withoutPostLink = (text: string) => text.replace(LINK, (_, what: string) => `Shared a ${what}`);
