import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Brand, themed } from '@/constants/brand';
import { cacheKeyFor, cachedFile, freshLink, knownAvatar, subscribeAvatars, type AvatarBucket } from '@/lib/avatar-cache';

/** Shows the photo, or the first letter of the name. `uri` previews a photo not yet uploaded. */
export function Avatar({ path, uri, name, size = 44, bucket = 'avatars', circle }: {
  path?: string | null;
  /** Storage bucket: people use 'avatars', communities use 'community-avatars'. */
  bucket?: AvatarBucket;
  uri?: string;
  name: string;
  size?: number;
  /** A full circle, for profile photos. Everywhere else photos are rounded squares. */
  circle?: boolean;
}) {
  const [, setLink] = useState<string>();
  const [onPhone, setOnPhone] = useState<{ path: string; uri: string }>();

  // Redraw when this photo's link arrives or a new photo is chosen anywhere in the app.
  useEffect(() => (path ? subscribeAvatars(() => setLink(knownAvatar(bucket, path)?.uri)) : undefined), [path, bucket]);

  useEffect(() => {
    if (!path || uri) return;
    let alive = true;
    const known = knownAvatar(bucket, path);
    if (!known?.fresh) {
      // Show the copy the phone already has while a new link is fetched; then the cache hit keeps it from flashing.
      if (!known) cachedFile(bucket, path).then((file) => alive && file && setOnPhone({ path, uri: file }));
      freshLink(bucket, path);
    }
    return () => {
      alive = false;
    };
  }, [path, bucket, uri]);

  const known = path ? knownAvatar(bucket, path) : undefined;
  const source = uri ?? known?.uri ?? (path && onPhone?.path === path ? onPhone.uri : undefined);
  const cacheKey = path && !uri && !known?.local ? cacheKeyFor(bucket, path) : undefined;
  // Rounded squares, not circles: the Mala.chat look.
  const round = { width: size, height: size, borderRadius: circle ? size / 2 : Math.round(size * 0.3) };
  return source ? (
    <Image source={{ uri: source, cacheKey }} style={round} contentFit="cover" cachePolicy="disk" transition={0} />
  ) : (
    <View style={[styles.blank, round]}>
      <Text style={[styles.letter, { fontSize: size * 0.4 }]}>{name.trim().charAt(0).toUpperCase() || '+'}</Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  blank: { backgroundColor: Brand.scheme === 'light' && !Brand.picture ? Brand.raised : Brand.surface, alignItems: 'center', justifyContent: 'center' },
  letter: { color: Brand.text, fontWeight: '700' },
}));
