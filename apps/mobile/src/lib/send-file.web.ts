import { findPlaces } from '@/lib/video-privacy';

// The website version of sending a file.
const blobOf = async (uri: string) => (await fetch(uri)).blob();

export const fileSize = async (uri: string) => (await blobOf(uri)).size;

/** Uploads one file to a link made by the server. `onSent` gets the bytes sent so far. */
export async function sendFile(url: string, file: { uri: string; type: string }, onSent: (bytes: number) => void) {
  const blob = await blobOf(file.uri);
  // fetch can't tell how far an upload is, so this uses the older way.
  await new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', file.type);
    request.upload.onprogress = (event) => onSent(event.loaded);
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error(`Upload ${request.status}`)));
    request.onerror = () => reject(new Error('Upload failed'));
    request.send(blob);
  });
}

/** Blanks out where a video was filmed. */
export async function hidePlace(uri: string, type: string): Promise<string> {
  const blob = await blobOf(uri);
  const patches = await findPlaces({ size: blob.size, read: async (offset, length) => new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()) });
  if (!patches.length) return uri;
  const parts: BlobPart[] = [];
  let at = 0;
  for (const { offset, bytes } of patches) {
    parts.push(blob.slice(at, offset), bytes as Uint8Array<ArrayBuffer>);
    at = offset + bytes.length;
  }
  parts.push(blob.slice(at));
  return URL.createObjectURL(new Blob(parts, { type }));
}
