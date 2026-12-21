import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import { supabase } from '@/lib/supabase';

/** Shows the photo, or the first letter of the name. `uri` previews a photo not yet uploaded. */
export function Avatar({ path, uri, name, size = 44, bucket = 'avatars', circle }: {
  path?: string | null;
  /** Storage bucket: people use 'avatars', communities use 'community-avatars'. */
  bucket?: 'avatars' | 'community-avatars';
  uri?: string;
  name: string;
  size?: number;
  /** A full circle, for profile photos. Everywhere else photos are rounded squares. */
  circle?: boolean;
}) {
  const [signed, setSigned] = useState<{ path: string; url: string }>();

  useEffect(() => {
    if (!path) return;
    supabase.storage.from(bucket).createSignedUrl(path, 3600).then(({ data }) => {
      if (data) setSigned({ path, url: data.signedUrl });
    });
  }, [path, bucket]);

  const source = uri ?? (path && signed?.path === path ? signed.url : undefined);
  // Rounded squares, not circles: the Mala.chat look.
  const round = { width: size, height: size, borderRadius: circle ? size / 2 : Math.round(size * 0.3) };
  return source ? (
    <Image source={{ uri: source }} style={round} contentFit="cover" />
  ) : (
    <View style={[styles.blank, round]}>
      <Text style={[styles.letter, { fontSize: size * 0.4 }]}>{name.trim().charAt(0).toUpperCase() || '+'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  blank: { backgroundColor: Brand.surface, alignItems: 'center', justifyContent: 'center' },
  letter: { color: Brand.white, fontWeight: '700' },
});
