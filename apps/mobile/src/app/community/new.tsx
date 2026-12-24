import { router, useLocalSearchParams } from 'expo-router';
import { Pressable } from '@/components/pressable';
import { goBack } from '@/lib/nav';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, Field } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { Brand, themed } from '@/constants/brand';
import { pickPhoto, uploadPhoto, type Photo } from '@/lib/photo';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/** Creates a community. With an `id` it edits that community instead (creator only). */
export default function CommunityForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = !!id;
  const { profile } = useSession();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<Photo>();
  const [current, setCurrent] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clean = name.trim();

  useEffect(() => {
    if (!id) return;
    supabase.from('conversations').select('name, description, avatar_path').eq('id', id).maybeSingle().then(({ data, error: failed }) => {
      if (failed) return setError(failed.message);
      if (data) {
        setName(data.name ?? '');
        setDescription(data.description ?? '');
        setCurrent(data.avatar_path);
      }
      setLoaded(true);
    });
  }, [id]);

  async function save() {
    setBusy(true);
    setError('');
    let path: string | null = null;
    try {
      path = photo ? await uploadPhoto(profile!.id, photo, 'community-avatars') : null;
      const { data, error: failed } = id
        ? await supabase.rpc('edit_community', {
            p_conversation: id,
            p_name: clean,
            p_description: description.trim(),
            p_avatar_path: path,
          })
        : await supabase.rpc('create_community', {
            p_name: clean,
            p_description: description.trim(),
            p_avatar_path: path,
          });
      if (failed) {
        // The new photo is no use if nothing was saved.
        if (path) supabase.storage.from('community-avatars').remove([path]);
        return setError(failed.message);
      }
      if (id) {
        // The old photo is replaced, so remove it (this only works for the person who uploaded it).
        if (path && current) supabase.storage.from('community-avatars').remove([current]);
        return goBack('/communities');
      }
      router.replace({ pathname: '/chat/[id]', params: { id: data as string, name: clean, community: '1' } });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save the community.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title={editing ? 'Edit community' : 'New community'} back>
      <ScrollView style={pageScroll.list} keyboardDismissMode="on-drag" contentContainerStyle={[styles.form, pageScroll.sheet]} keyboardShouldPersistTaps="handled">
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
          <Avatar uri={photo?.uri} path={photo ? undefined : current} bucket="community-avatars" name={clean || '+'} size={96} />
          <Text style={styles.link}>{photo || current ? 'Change photo' : 'Add a photo (optional)'}</Text>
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
        {editing ? null : (
          <Text style={styles.note}>Anyone can find and join it. You can remove members and delete messages as its creator.</Text>
        )}
        <ErrorText message={error} />
        <Button label={editing ? 'Save changes' : 'Create community'} onPress={save} busy={busy} disabled={clean.length < 2 || !loaded} />
      </ScrollView>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  form: { gap: 16, paddingVertical: 16, paddingBottom: 48 },
  photo: { alignItems: 'center', gap: 8, minHeight: 44 },
  link: { color: Brand.accent, fontSize: 15, fontWeight: '600' },
  field: { gap: 6 },
  label: { color: Brand.silver, fontSize: 14, fontWeight: '600' },
  input: { backgroundColor: Brand.surface, color: Brand.text, borderRadius: 12, paddingHorizontal: 16, fontSize: 18 },
  multiline: { minHeight: 110, paddingTop: 14, textAlignVertical: 'top' },
  count: { color: Brand.gray, fontSize: 12, alignSelf: 'flex-end' },
  note: { color: Brand.gray, fontSize: 13 },
}));
