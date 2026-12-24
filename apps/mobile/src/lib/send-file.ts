import { File, FileMode, Paths, UploadType } from 'expo-file-system';

import { findPlaces } from '@/lib/video-privacy';

// The phone version. A big video is read and sent straight from storage, so it never has to fit in memory.

export const fileSize = async (uri: string) => new File(uri).size ?? 0;

/** Uploads one file to a link made by the server. `onSent` gets the bytes sent so far. */
export async function sendFile(url: string, file: { uri: string; type: string }, onSent: (bytes: number) => void) {
  const task = new File(file.uri).createUploadTask(url, {
    httpMethod: 'PUT',
    uploadType: UploadType.BINARY_CONTENT,
    headers: { 'Content-Type': file.type },
    mimeType: file.type,
    sessionType: 'foreground',
    onProgress: ({ bytesSent }) => onSent(bytesSent),
  });
  const { status } = await task.uploadAsync();
  if (status < 200 || status >= 300) throw new Error(`Upload ${status}`);
}

/** Blanks out where a video was filmed. Works on a copy, so the video in your photos is never touched. */
export async function hidePlace(uri: string, type: string): Promise<string> {
  const original = new File(uri);
  const reading = original.open(FileMode.ReadOnly);
  let patches;
  try {
    patches = await findPlaces({
      size: original.size ?? 0,
      read: async (offset, length) => {
        reading.offset = offset;
        return reading.readBytes(length);
      },
    });
  } finally {
    reading.close();
  }
  if (!patches.length) return uri;
  const copy = new File(Paths.cache, `post-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${type === 'video/quicktime' ? 'mov' : 'mp4'}`);
  await original.copy(copy);
  const writing = copy.open(FileMode.ReadWrite);
  try {
    for (const { offset, bytes } of patches) {
      writing.offset = offset;
      await writing.writeBytes(bytes);
    }
  } finally {
    writing.close();
  }
  return copy.uri;
}
