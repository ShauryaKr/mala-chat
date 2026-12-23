import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, FlatList, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { GlassModal, GlassPanel } from '@/components/glass';
import { Field, LinkButton } from '@/components/form';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Page, pageScroll } from '@/components/page';
import { Brand, themed } from '@/constants/brand';
import { Countries } from '@/constants/countries';
import { languageName } from '@/lib/calls';
import {
  addQuery, addRecent, clearQueries, clearRecents, loadQueries, loadRecents, removeQuery, removeRecent, type RecentPerson,
} from '@/lib/recent-searches';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Person = RecentPerson;
type Community = { conversation_id: string; name: string; description: string | null; avatar_path: string | null; members: number; joined: boolean };
type Place = { locality_id: string; name: string; city: string };
type Chip = 'ai' | 'profiles' | 'audio' | 'tags';
type Ai = { query: string; answer?: string; left?: number; error?: string; limit?: boolean };

const CHIPS: [Chip, string][] = [['ai', 'AI'], ['profiles', 'Profiles'], ['audio', 'Audio'], ['tags', 'Tags']];
const CHIP_WIDTH = 96;
const flag = (code: string) => String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0)));

// Sample tiles until real posts and reels exist.
const SAMPLES = [
  { id: 's1', views: '2,790', color: '#2B3A4A' }, { id: 's2', views: '514K', color: '#5A2E14' },
  { id: 's3', views: '88K', color: '#2E4A3A' }, { id: 's4', views: '1.2M', color: '#4A2E4A' },
  { id: 's5', views: '9,310', color: '#4A432E' }, { id: 's6', views: '240K', color: '#2E3F5A' },
];

/** Starting with two digits (or a +) means a phone number. Any letter, _ or . brings back the username search. */
const isNumberText = (text: string) => /^\+?\s*\d/.test(text) && !/[a-z_.@]/i.test(text) && text.replace(/\D/g, '').length >= 2;

function PersonRow({ person, onPress, onRemove }: { person: Person; onPress: () => void; onRemove?: () => void }) {
  return (
    <View style={styles.result}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${person.display_name}`} style={styles.rowTap} onPress={onPress}>
        <Avatar path={person.avatar_path} name={person.display_name} />
        <View style={styles.words}>
          <Text style={styles.name} numberOfLines={1}>{person.display_name}</Text>
          <Text style={styles.sub} numberOfLines={1}>{[person.username ? `@${person.username}` : '', person.language ? languageName(person.language) : ''].filter(Boolean).join(' · ')}</Text>
        </View>
      </Pressable>
      {onRemove ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${person.display_name} from recent searches`} style={styles.remove} onPress={onRemove}>
          <Ionicons name="close" size={20} color={Brand.gray} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Search for anything: people, numbers, communities and places. The AI button answers only when tapped. */
export default function SearchTab() {
  const { profile } = useSession();
  const me = profile!.id;
  const [text, setText] = useState('');
  const [country, setCountry] = useState<CountryCode>('IN');
  const [picker, setPicker] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [chip, setChip] = useState<Chip | null>(null);
  const [submitted, setSubmitted] = useState('');
  const [people, setPeople] = useState<{ query: string; list: Person[] }>();
  const [more, setMore] = useState<{ query: string; list: Person[] }>();
  const [communities, setCommunities] = useState<Community[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [found, setFound] = useState<{ number: string; person: Person | null }>();
  const [lookingUp, setLookingUp] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [ai, setAi] = useState<Ai>();
  const [asking, setAsking] = useState(false);
  const [recents, setRecents] = useState<RecentPerson[]>(() => loadRecents(me));
  const [queries, setQueries] = useState<string[]>(() => loadQueries(me));
  const slide = useRef(new Animated.Value(0)).current;

  const numberMode = isNumberText(text);
  const digits = text.replace(/\D/g, '');
  const parsed = numberMode ? parsePhoneNumberFromString(digits, country) : undefined;
  const fullNumber = parsed?.isValid() ? parsed.number : null;
  const query = text.trim().replace(/^@/, '');
  const key = query.toLowerCase();

  // The country chip slides in when a number starts, and back out when it stops being one.
  useEffect(() => {
    Animated.timing(slide, { toValue: numberMode ? 1 : 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [numberMode, slide]);

  function change(next: string) {
    setNotice('');
    // A pasted "+91 98…" picks the country and keeps only the number.
    if (next.trim().startsWith('+')) {
      const full = parsePhoneNumberFromString(next.replace(/[^\d+]/g, ''));
      if (full?.country) {
        setCountry(full.country);
        return setText(full.nationalNumber);
      }
    }
    setText(next);
  }

  // Live matches while typing, after a short pause. Only the newest answer is shown.
  useEffect(() => {
    if (numberMode || !key) return;
    let current = true;
    const timer = setTimeout(async () => {
      const { data, error: failed } = await supabase.rpc('search_people', { p_query: key, p_limit: 5 });
      if (!current) return;
      if (failed) return setError(failed.message);
      setError('');
      setPeople({ query: key, list: (data as Person[]) ?? [] });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [numberMode, key]);

  // A complete, valid number in the chosen country is looked up by itself.
  useEffect(() => {
    if (!fullNumber) return;
    let current = true;
    setLookingUp(true);
    const timer = setTimeout(async () => {
      const { data, error: failed } = await supabase.rpc('find_person', { p_kind: 'phone', p_query: fullNumber });
      if (!current) return;
      setLookingUp(false);
      if (failed) return setError(failed.message);
      setError('');
      setFound({ number: fullNumber, person: ((data as Person[]) ?? [])[0] ?? null });
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [fullNumber]);

  async function submit() {
    if (numberMode || !key) return;
    setSubmitted(key);
    setQueries(addQuery(me, query));
    const [list, comm, place] = await Promise.all([
      supabase.rpc('search_people', { p_query: key, p_limit: 8 }),
      supabase.rpc('list_communities', { p_query: key }),
      supabase.rpc('search_places', { p_query: key }),
    ]);
    if (list.error) return setError(list.error.message);
    setPeople({ query: key, list: (list.data as Person[]) ?? [] });
    setCommunities(((comm.data as Community[]) ?? []).slice(0, 3));
    setPlaces((place.data as Place[]) ?? []);
  }

  async function loadMore() {
    const { data, error: failed } = await supabase.rpc('search_people', { p_query: key, p_limit: 40 });
    if (failed) return setError(failed.message);
    setMore({ query: key, list: (data as Person[]) ?? [] });
  }

  async function askAi(asked: string) {
    setAsking(true);
    setAi({ query: asked });
    const { data, error: failed } = await supabase.functions.invoke('ai-search', { body: { query: asked } });
    setAsking(false);
    if (failed || !data) return setAi({ query: asked, error: 'AI couldn’t answer right now. Try again.' });
    if (data.limit_reached) return setAi({ query: asked, limit: true, left: 0 });
    if (data.error) return setAi({ query: asked, error: String(data.error) });
    setAi({ query: asked, answer: data.answer, left: Math.max((data.limit ?? 10) - (data.used ?? 0), 0) });
  }

  function pressChip(next: Chip) {
    if (chip === next) return setChip(null);
    setChip(next);
    if (next === 'profiles' && key && more?.query !== key) loadMore();
    // The AI is asked only now, by this tap.
    if (next === 'ai' && key && ai?.query !== key) askAi(query);
  }

  function open(person: Person) {
    setRecents(addRecent(me, person));
    router.push({ pathname: '/person/[id]', params: { id: person.id } });
  }

  async function invite() {
    const message = 'Join me on Mala.chat, multi-lingual social app: https://mala.chat';
    try {
      await Share.share({ message });
    } catch {
      await Clipboard.setStringAsync(message);
      setNotice('Invite copied. Paste it to send.');
    }
  }

  const liveList = people?.query === key ? people.list : undefined;
  const showResults = !!submitted && submitted === key;
  const profileList = more?.query === key ? more.list : liveList;
  const countryMatches = Countries.filter(([code, name]) => {
    const q = countrySearch.trim().toLowerCase().replace(/^\+/, '');
    return name.toLowerCase().includes(q) || getCountryCallingCode(code).startsWith(q);
  });

  const chipWidth = slide.interpolate({ inputRange: [0, 1], outputRange: [0, CHIP_WIDTH] });
  const chipGap = slide.interpolate({ inputRange: [0, 1], outputRange: [0, 8] });

  return (
    <Page title="">
      <ScrollView style={pageScroll.list} keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_SPACE }, pageScroll.tabSheet]} keyboardShouldPersistTaps="handled">
        <View style={styles.bar}>
          <Animated.View style={{ width: chipWidth, marginRight: chipGap, opacity: slide, overflow: 'hidden' }} pointerEvents={numberMode ? 'auto' : 'none'}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Country code"
              style={styles.code}
              onPress={() => {
                setCountrySearch('');
                setPicker(true);
              }}>
              <Text style={styles.codeText} numberOfLines={1}>{flag(country)} +{getCountryCallingCode(country)}</Text>
            </Pressable>
          </Animated.View>
          <View style={styles.field}>
            <Ionicons name="search" size={20} color={Brand.gray} style={styles.searchIcon} />
            <TextInput
              value={text}
              onChangeText={change}
              onSubmitEditing={submit}
              returnKeyType="search"
              placeholder="Search"
              placeholderTextColor={Brand.gray}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Search"
              testID="pill-input"
              style={styles.input}
            />
            {text ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear search" style={styles.clearTap} onPress={() => { setText(''); setSubmitted(''); setChip(null); }}>
                <Ionicons name="close-circle" size={20} color={Brand.gray} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          {CHIPS.map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: chip === value }}
              style={[styles.chip, chip === value && styles.chipOn]}
              onPress={() => pressChip(value)}>
              {value === 'ai' ? <Ionicons name="sparkles" size={14} color={chip === value ? Brand.onSaffron : Brand.accent} /> : null}
              <Text style={[styles.chipText, chip === value && styles.chipTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}

        {/* Nothing typed: recent searches */}
        {!text ? (
          queries.length + recents.length > 0 ? (
            <View style={styles.list}>
              <View style={styles.head}>
                <Text style={styles.heading}>Recent</Text>
                <Pressable accessibilityRole="button" style={styles.clear} onPress={() => { setQueries(clearQueries(me)); setRecents(clearRecents(me)); }}>
                  <Text style={styles.clearText}>Clear all</Text>
                </Pressable>
              </View>
              {queries.map((q) => (
                <View key={q} style={styles.result}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Search ${q} again`} style={styles.rowTap} onPress={() => change(q)}>
                    <Ionicons name="time-outline" size={22} color={Brand.gray} />
                    <Text style={styles.name} numberOfLines={1}>{q}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${q} from recent searches`} style={styles.remove} onPress={() => setQueries(removeQuery(me, q))}>
                    <Ionicons name="close" size={20} color={Brand.gray} />
                  </Pressable>
                </View>
              ))}
              {recents.map((person) => (
                <PersonRow key={person.id} person={person} onPress={() => open(person)} onRemove={() => setRecents(removeRecent(me, person.id))} />
              ))}
            </View>
          ) : (
            <Text style={styles.none}>Search people, numbers, communities and places. Type a phone number to find someone by number.</Text>
          )
        ) : null}

        {/* A phone number */}
        {numberMode ? (
          <View style={styles.list}>
            {!fullNumber ? <Text style={styles.none}>Keep typing the full number.</Text> : null}
            {fullNumber && (lookingUp || found?.number !== fullNumber) && !error ? <Text style={styles.none}>Looking…</Text> : null}
            {fullNumber && !lookingUp && found?.number === fullNumber && found.person ? (
              <PersonRow person={found.person} onPress={() => open(found.person!)} />
            ) : null}
            {fullNumber && !lookingUp && found?.number === fullNumber && !found.person ? (
              <View style={styles.list}>
                <Text style={styles.none}>No Mala.chat account with this number.</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Invite" style={styles.invite} onPress={invite}>
                  <Ionicons name="paper-plane-outline" size={20} color={Brand.onSaffron} />
                  <Text style={styles.inviteText}>Invite</Text>
                </Pressable>
                {notice ? <Text style={styles.none}>{notice}</Text> : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Words */}
        {!numberMode && key && chip !== 'audio' && chip !== 'tags' && chip !== 'ai' ? (
          <View style={styles.list}>
            {chip === 'profiles' ? <Text style={styles.heading}>Profiles</Text> : null}
            {!profileList && !error ? <ActivityIndicator color={Brand.accent} style={styles.wait} /> : null}
            {profileList && profileList.length === 0 ? <Text style={styles.none}>No people found. Check the spelling.</Text> : null}
            {profileList?.map((person) => <PersonRow key={person.id} person={person} onPress={() => open(person)} />)}

            {chip !== 'profiles' && showResults ? (
              <>
                {communities.length > 0 || places.length > 0 ? <Text style={styles.heading}>Communities and places</Text> : null}
                {communities.map((community) => (
                  <View key={community.conversation_id} style={styles.result}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Open community ${community.name}`}
                      style={styles.rowTap}
                      onPress={() => router.push({ pathname: '/community/[id]', params: { id: community.conversation_id, name: community.name } })}>
                      <Avatar path={community.avatar_path} name={community.name} bucket="community-avatars" />
                      <View style={styles.words}>
                        <Text style={styles.name} numberOfLines={1}>{community.name}</Text>
                        <Text style={styles.sub} numberOfLines={1}>{community.members} members{community.joined ? ' · Joined' : ''}</Text>
                      </View>
                    </Pressable>
                  </View>
                ))}
                {places.map((place) => (
                  <View key={place.locality_id} style={styles.result}>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${place.name} in Communities`} style={styles.rowTap} onPress={() => router.navigate('/communities')}>
                      <View style={styles.placeIcon}><Ionicons name="location" size={22} color={Brand.accent} /></View>
                      <View style={styles.words}>
                        <Text style={styles.name} numberOfLines={1}>{place.name}</Text>
                        <Text style={styles.sub} numberOfLines={1}>{place.city} · Neighbourhood community</Text>
                      </View>
                    </Pressable>
                  </View>
                ))}

                <Text style={styles.heading}>Posts and reels</Text>
                <Text style={styles.sub}>Samples for now. Real posts and reels are coming.</Text>
                <View style={styles.grid}>
                  {SAMPLES.map((sample) => (
                    <View key={sample.id} style={[styles.tile, { backgroundColor: sample.color }]} accessibilityLabel={`Sample post, ${sample.views} views`}>
                      <View style={styles.views}>
                        <Ionicons name="eye" size={14} color={Brand.text} />
                        <Text style={styles.viewsText}>{sample.views}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              </>
            ) : null}
            {chip === 'profiles' && profileList && profileList.length >= 5 && more?.query !== key ? (
              <LinkButton label="Show more" onPress={loadMore} />
            ) : null}
          </View>
        ) : null}

        {/* AI: asks only when the AI button is tapped */}
        {chip === 'ai' ? (
          <View style={styles.aiCard}>
            {!key ? <Text style={styles.none}>Type something, then tap AI.</Text> : null}
            {key && asking ? <ActivityIndicator color={Brand.accent} /> : null}
            {key && !asking && ai?.query === query && ai.answer ? (
              <>
                <Text style={styles.aiText} selectable>{ai.answer}</Text>
                <Text style={styles.sub}>AI can make mistakes. Check important things. {ai.left} of 10 AI searches left today.</Text>
              </>
            ) : null}
            {key && !asking && ai?.query === query && ai.limit ? <Text style={styles.none}>You have used all 10 AI searches for today. Try again tomorrow.</Text> : null}
            {key && !asking && ai?.query === query && ai.error ? <Text style={styles.error}>{ai.error}</Text> : null}
            {key && !asking && ai?.query !== query ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Ask AI" style={styles.invite} onPress={() => askAi(query)}>
                <Ionicons name="sparkles" size={18} color={Brand.onSaffron} />
                <Text style={styles.inviteText}>Ask AI</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {chip === 'audio' || chip === 'tags' ? (
          <Text style={styles.none}>{chip === 'audio' ? 'Audio' : 'Tags'} search is coming soon.</Text>
        ) : null}
      </ScrollView>

      <GlassModal visible={picker} onClose={() => setPicker(false)}>
        <GlassPanel style={styles.sheet}>
          <Field value={countrySearch} onChangeText={setCountrySearch} placeholder="Search country or code" accessibilityLabel="Search country" />
          <FlatList keyboardDismissMode="on-drag"
            style={styles.countryList}
            data={countryMatches}
            keyExtractor={([code]) => code}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item: [code, name] }) => (
              <Pressable accessibilityRole="button" style={styles.countryItem} onPress={() => { setCountry(code); setPicker(false); }}>
                <Text style={[styles.name, styles.words]}>{flag(code)}  {name}</Text>
                <Text style={styles.sub}>+{getCountryCallingCode(code)}</Text>
              </Pressable>
            )}
          />
          <LinkButton label="Close" onPress={() => setPicker(false)} />
        </GlassPanel>
      </GlassModal>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 14, paddingTop: 8 },
  bar: { flexDirection: 'row', alignItems: 'center' },
  code: { backgroundColor: Brand.surface, borderRadius: 14, minHeight: 48, width: CHIP_WIDTH, alignItems: 'center', justifyContent: 'center' },
  codeText: { color: Brand.text, fontSize: 16, fontWeight: '600' },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: Brand.surface, borderRadius: 14, minHeight: 48, paddingHorizontal: 12 },
  searchIcon: { marginRight: 8 },
  input: { flex: 1, color: Brand.text, fontSize: 17, minHeight: 48, outlineWidth: 0 } as object,
  clearTap: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  chips: { gap: 8, paddingVertical: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, borderColor: Brand.surface, backgroundColor: Brand.page },
  chipOn: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  chipText: { color: Brand.text, fontSize: 15, fontWeight: '600' },
  chipTextOn: { color: Brand.onSaffron },
  none: { color: Brand.gray, fontSize: 14 },
  error: { color: Brand.danger, fontSize: 14 },
  wait: { marginTop: 12 },
  list: { gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { color: Brand.text, fontSize: 16, fontWeight: '600', marginTop: 6 },
  clear: { minHeight: 44, justifyContent: 'center' },
  clearText: { color: Brand.accent, fontSize: 14, fontWeight: '600' },
  result: { flexDirection: 'row', alignItems: 'center', backgroundColor: Brand.surface, borderRadius: 14 },
  rowTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  remove: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.text, fontSize: 17, fontWeight: '600' },
  sub: { color: Brand.gray, fontSize: 14 },
  placeIcon: { width: 44, height: 44, borderRadius: 13, backgroundColor: Brand.page, alignItems: 'center', justifyContent: 'center' },
  invite: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 14, backgroundColor: Brand.saffron },
  inviteText: { color: Brand.onSaffron, fontSize: 16, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tile: { width: '32%', aspectRatio: 0.75, borderRadius: 12, justifyContent: 'flex-end', padding: 8 },
  views: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  viewsText: { color: Brand.onPhoto, fontSize: 13, fontWeight: '700' },
  aiCard: { backgroundColor: Brand.surface, borderRadius: 16, padding: 16, gap: 10 },
  aiText: { color: Brand.text, fontSize: 16, lineHeight: 23 },
  sheet: { padding: 16, gap: 8 },
  countryList: { maxHeight: 360 },
  countryItem: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 8 },
}));
