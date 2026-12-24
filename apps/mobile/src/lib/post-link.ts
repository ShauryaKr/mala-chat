// A post sent to a chat is a normal text message with nothing but the post's address. The app shows it as a card.
// Whether someone may see the post is decided when their own app asks for it, not by having the address.
const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const LINK = new RegExp(`https://mala\\.chat/post/(${ID})`);
const ONLY = new RegExp(`^\\s*${LINK.source}\\s*$`);

export const postLink = (id: string) => `https://mala.chat/post/${id}`;
/** The post's id when a message is only that address. */
export const postInLink = (text: string | null | undefined) => ONLY.exec(text ?? '')?.[1];
/** For one-line previews: words instead of the address. */
export const withoutPostLink = (text: string) => text.replace(LINK, 'Shared a post');
