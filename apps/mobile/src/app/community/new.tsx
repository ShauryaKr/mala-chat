import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field } from '@/components/form';
import { Page } from '@/components/page';
import { Brand } from '@/constants/brand';
import { pickPhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function NewCommunity() {
  const { profile } = useSession();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<Photo>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clean = name.trim();

  async function create() {
    setBusy(true);
    setError('');
    try {
      const path = photo ? await uploadPhoto(profile!.id, photo, 'community-avatars') : null;
      const { data, error: failed } = await supabase.rpc('create_community', {
        p_name: clean,
        p_description: description.trim(),
        p_avatar_path: path,
      });
      if (failed) {
        // The photo is no use if the community was not made.
        if (path) supabase.storage.from('community-avatars').remove([path]);
        return setError(failed.message);
      }
      router.replace({ pathname: '/chat/[id]', params: { id: data as string, name: clean, community: '1' } });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not create the community.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="New community" back>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose a photo"
          style={styles.photo}
          onPress={async () => {
            try {
              setPhoto((await pickPhoto()) ?? photo);
            } catch {
              setError('Could not open your photos.');
            }
          }}>
          <Avatar uri={photo?.uri} name={clean || '+'} size={96} />
          <Text style={styles.link}>{photo ? 'Change photo' : 'Add a photo (optional)'}</Text>
        </Pressable>
        <View style={styles.field}>
          <Text style={styles.label}>Name</Text>
          <Field value={name} onChangeText={setName} maxLength={50} placeholder="For example, Patna Cricket Fans" accessibilityLabel="Community name" />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Description (optional)</Text>
          <Field
            value={description}
            onChangeText={setDescription}
            maxLength={300}
            multiline
            placeholder="What is this community about?"
            accessibilityLabel="Community description"
            style={[styles.input, styles.multiline]}
          />
          <Text style={styles.count}>{description.length}/300</Text>
        </View>
        <Text style={styles.note}>Anyone can find and join it. You can remove members and delete messages as its creator.</Text>
        <ErrorText message={error} />
        <Button label="Create community" onPress={create} busy={busy} disabled={clean.length < 2} />
      </ScrollView>
    </Page>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16, paddingVertical: 16, paddingBottom: 48 },
  photo: { alignItems: 'center', gap: 8, minHeight: 44 },
  link: { color: Brand.saffron, fontSize: 15, fontWeight: '600' },
  field: { gap: 6 },
  label: { color: Brand.silver, fontSize: 14, fontWeight: '600' },
  input: { backgroundColor: Brand.surface, color: Brand.white, borderRadius: 12, paddingHorizontal: 16, fontSize: 18 },
  multiline: { minHeight: 110, paddingTop: 14, textAlignVertical: 'top' },
  count: { color: Brand.gray, fontSize: 12, alignSelf: 'flex-end' },
  note: { color: Brand.gray, fontSize: 13 },
});
