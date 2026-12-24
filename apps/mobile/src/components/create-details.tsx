import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FramedPhoto } from '@/components/crop-photo';
import { StillOf } from '@/components/create-post';
import { useTrim } from '@/components/loop-video';
import { Button, ErrorText, Field, LinkButton } from '@/components/form';
import { GlassDialog, GlassModal, GlassPanel } from '@/components/glass';
import { Page, pageScroll } from '@/components/page';
import { PeoplePicker, type Person } from '@/components/people-picker';
import { Pressable } from '@/components/pressable';
import { makePoster } from '@/components/video-poster';
import { Brand, ink, themed } from '@/constants/brand';
import { useHyperlocal } from '@/lib/hyperlocal';
import type { Attachment } from '@/lib/media';
import { MAX_CAPTION } from '@/lib/posts';
import { canEditVideo } from '@/lib/video-edit';

export type Details = { caption: string; place: string; people: Person[] };
const MAX_PEOPLE = 20;
const COVERS = 10;

function Line({ icon, label, value, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; value?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}: ${value}` : label} onPress={onPress} style={styles.line}>
      <Ionicons name={icon} size={22} color={Brand.accent} />
      <Text style={styles.lineText}>{label}</Text>
      <Text style={styles.value} numberOfLines={1}>{value}</Text>
      <Ionicons name="chevron-forward" size={18} color={Brand.silver} />
    </Pressable>
  );
}

/** The picture of a video at its chosen cover. */
function useCover(file: Attachment) {
  const [made, setMade] = useState<{ ms?: number; uri: string }>();
  const { uri, cover, kind } = file;
  useEffect(() => {
    if (kind !== 'video' || cover === undefined) return;
    let alive = true;
    makePoster(uri, cover).then((picture) => alive && setMade({ ms: cover, uri: picture }), () => undefined);
    return () => {
      alive = false;
    };
  }, [uri, cover, kind]);
  return cover !== undefined ? made?.uri : undefined;
}

function CoverPicker({ file, visible, onPick, onClose }: { file: Attachment; visible: boolean; onPick: (ms: number) => void; onClose: () => void }) {
  const trim = useTrim(file, () => undefined);
  const { start, end } = trim.range;
  const [ms, setMs] = useState<number>();
  const now = ms ?? file.cover ?? Math.min(start + 500, end);
  const [big, setBig] = useState<string>();
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    makePoster(file.uri, now).then((picture) => alive && setBig(picture), () => undefined);
    return () => {
      alive = false;
    };
  }, [visible, file.uri, now]);
  // Ten moments along the part that is kept; each shows the nearest little picture there is.
  const moments = Array.from({ length: COVERS }, (_, i) => Math.round(start + ((end - start) * (i + 0.5)) / COVERS));
  const nearest = moments.reduce((best, one) => (Math.abs(one - now) < Math.abs(best - now) ? one : best), moments[0]);
  return (
    <GlassModal visible={visible} onClose={onClose}>
      <GlassPanel style={styles.coverPanel}>
        <Text style={styles.title} accessibilityRole="header">Cover</Text>
        <View style={styles.coverBig}>{big ? <Image source={{ uri: big }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel="Cover preview" /> : <ActivityIndicator color={Brand.accent} />}</View>
        <View style={styles.moments}>
          {moments.map((moment, i) => {
            const picture = trim.total ? trim.frames[Math.min(COVERS - 1, Math.floor((moment / trim.total) * COVERS))] : undefined;
            return (
              <Pressable key={i} accessibilityRole="radio" accessibilityLabel={`Moment ${i + 1} of ${COVERS}`} accessibilityState={{ checked: moment === nearest }} aria-checked={moment === nearest} onPress={() => setMs(moment)} style={[styles.moment, moment === nearest && styles.momentOn]}>
                {picture ? <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
              </Pressable>
            );
          })}
        </View>
        <Button label="Use this cover" onPress={() => onPick(now)} />
        <LinkButton label="Cancel" onPress={onClose} />
      </GlassPanel>
    </GlassModal>
  );
}

/** The last step for a post or a reel: caption, people, place, and Share. */
export function CreateDetails({ items, shape, photoShape, details, step, error, onDetails, onCover, onBack, onShare }: {
  items: Attachment[];
  shape: number;
  photoShape: (item: Attachment) => number | undefined;
  details: Details;
  step?: { words: string; share: number };
  error: string;
  onDetails: (part: Partial<Details>) => void;
  onCover: (ms: number) => void;
  onBack: () => void;
  onShare: () => void;
}) {
  const { here } = useHyperlocal();
  const [open, setOpen] = useState<'people' | 'place' | 'cover' | null>(null);
  const [place, setPlace] = useState('');
  const reel = items.length === 1 && items[0].kind === 'video';
  const cover = useCover(items[0]);
  const height = 190;
  const small = { width: Math.round(height * (reel ? 0.62 : shape)), height };
  const nearby = here ? (here.city && !here.name.includes(here.city) ? `${here.name}, ${here.city}` : here.name) : undefined;
  const names = details.people.map((one) => one.name);
  const busy = !!step;
  return (
    <Page title={reel ? 'New reel' : 'New post'} back onBack={onBack}>
      <ScrollView style={pageScroll.list} contentContainerStyle={[styles.content, pageScroll.sheet]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
        <View style={styles.gap} pointerEvents={busy ? 'none' : 'auto'}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.previews}>
            {items.map((item) => (
              <View key={item.uri} style={[styles.preview, small]}>
                {item.kind === 'image' ? <FramedPhoto uri={item.uri} crop={item.crop} photo={photoShape(item)} size={small} /> : reel && cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <StillOf file={item} />}
                {item.kind === 'video' && !reel ? <Ionicons name="videocam" size={16} color={Brand.onPhoto} style={styles.mark} /> : null}
                {reel && canEditVideo ? (
                  <Pressable accessibilityRole="button" accessibilityLabel="Edit cover" onPress={() => setOpen('cover')} style={styles.edit}><Text style={styles.editText}>Edit cover</Text></Pressable>
                ) : null}
              </View>
            ))}
          </ScrollView>
          <Field value={details.caption} onChangeText={(caption) => onDetails({ caption })} placeholder={reel ? 'Write a caption and #hashtags…' : 'Write a caption…'} accessibilityLabel="Caption" multiline maxLength={MAX_CAPTION} style={styles.caption} />
          {details.caption.length > MAX_CAPTION - 200 ? <Text style={styles.left}>{MAX_CAPTION - details.caption.length} left</Text> : null}
          <View style={styles.lines}>
            <Line icon="person-add-outline" label="Tag people" value={names.length > 2 ? `${names[0]} and ${names.length - 1} others` : names.join(', ')} onPress={() => setOpen('people')} />
            <View style={styles.divider} />
            <Line icon="location-outline" label="Add location" value={details.place} onPress={() => { setPlace(details.place); setOpen('place'); }} />
          </View>
          <Text style={styles.hint}>Tagged people are told, and can take their name off.</Text>
        </View>
        <ErrorText message={error} />
        {step ? (
          <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={step.words} accessibilityValue={{ min: 0, max: 100, now: Math.round(step.share * 100) }}>
            <View style={styles.between}><Text style={styles.progressText}>{step.words}</Text><Text style={styles.progressText}>{Math.round(step.share * 100)}%</Text></View>
            <View style={styles.track}><View style={[styles.done, { width: `${Math.round(step.share * 100)}%` }]} /></View>
            <Text style={styles.hint}>Keep Mala.chat open until it’s done.</Text>
          </View>
        ) : (
          <Button label="Share" onPress={onShare} />
        )}
      </ScrollView>
      <PeoplePicker visible={open === 'people'} title="Tag people" chosen={details.people} most={MAX_PEOPLE} onClose={() => setOpen(null)}
        onPick={(person) => onDetails({ people: details.people.some((one) => one.id === person.id) ? details.people.filter((one) => one.id !== person.id) : [...details.people, person] })} />
      <GlassDialog visible={open === 'place'} onClose={() => setOpen(null)}>
        <Text style={styles.title} accessibilityRole="header">Location</Text>
        <Field value={place} onChangeText={setPlace} placeholder="For example: Boring Road, Patna" accessibilityLabel="Location" maxLength={80} autoFocus={Platform.OS !== 'web'} />
        {nearby && place !== nearby ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Use ${nearby}`} onPress={() => setPlace(nearby)} style={styles.nearby}><Ionicons name="navigate" size={15} color={Brand.accent} /><Text style={styles.nearbyText} numberOfLines={1}>{nearby}</Text></Pressable>
        ) : null}
        <Text style={styles.hint}>Only these words are shared, never your exact position.</Text>
        <Button label="Save" onPress={() => { onDetails({ place: place.trim() }); setOpen(null); }} />
        {details.place ? <LinkButton label="Remove" onPress={() => { onDetails({ place: '' }); setOpen(null); }} /> : <LinkButton label="Cancel" onPress={() => setOpen(null)} />}
      </GlassDialog>
      {reel ? <CoverPicker file={items[0]} visible={open === 'cover'} onClose={() => setOpen(null)} onPick={(ms) => { onCover(ms); setOpen(null); }} /> : null}
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 16, paddingTop: 12, paddingBottom: 40 },
  gap: { gap: 14 },
  strip: { flexGrow: 0 },
  previews: { gap: 8, flexGrow: 1, justifyContent: 'center' },
  preview: { borderRadius: 18, overflow: 'hidden', backgroundColor: '#101012' },
  mark: { position: 'absolute', right: 8, top: 8 },
  edit: { position: 'absolute', left: 6, right: 6, bottom: 6, minHeight: 36, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  editText: { color: Brand.onPhoto, fontSize: 13, fontWeight: '700' },
  caption: { minHeight: 96, maxHeight: 200, textAlignVertical: 'top' },
  left: { color: Brand.gray, fontSize: 13, textAlign: 'right' },
  lines: { backgroundColor: Brand.surface, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: ink(0.1) },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 16 },
  lineText: { color: Brand.text, fontSize: 16, fontWeight: '600' },
  value: { flex: 1, color: Brand.silver, fontSize: 14, textAlign: 'right' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: ink(0.14), marginHorizontal: 16 },
  title: { color: Brand.text, fontSize: 20, fontWeight: '700' },
  hint: { color: Brand.gray, fontSize: 13, lineHeight: 18 },
  nearby: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', minHeight: 40, borderRadius: 14, paddingHorizontal: 12, backgroundColor: ink(0.08) },
  nearbyText: { color: Brand.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  coverPanel: { padding: 18, gap: 12 },
  coverBig: { height: 320, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  moments: { flexDirection: 'row', gap: 3 },
  moment: { flex: 1, height: 52, borderRadius: 8, overflow: 'hidden', backgroundColor: Brand.raised, borderWidth: 2, borderColor: 'transparent' },
  momentOn: { borderColor: Brand.saffron },
  progress: { gap: 8 },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  progressText: { color: Brand.text, fontSize: 15, fontWeight: '600' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: Brand.raised },
  done: { height: 8, borderRadius: 4, backgroundColor: Brand.saffron },
}));
