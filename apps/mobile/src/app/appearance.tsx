import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { PICTURES } from '@/components/backdrop';
import { ErrorText } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { Pressable } from '@/components/pressable';
import { activeTheme, Brand, palettes, themed, THEMES, type ThemeName } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { chooseTheme, setThemeNote, useThemeChoice, useThemeNote, type ThemeChoice } from '@/lib/theme';

const NAMES: Record<ThemeName, string> = { dark: 'Dark', light: 'Light', waves: 'Green waves', beach: 'Pink beach', doodle: 'Doodle wall', moon: 'Sleepy moon' };

/** A tiny chat drawn in a look's own colours. */
function Preview({ name }: { name: ThemeName }) {
  const look = palettes[name];
  const picture = PICTURES[name];
  return (
    <View style={[styles.preview, { backgroundColor: look.base }]}>
      {picture ? <Image source={picture.tall} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} /> : null}
      <View style={[styles.head, { backgroundColor: look.bar }]}>
        <View style={[styles.dot, { backgroundColor: look.saffron }]} />
        <View style={[styles.line, { width: 40, backgroundColor: look.text }]} />
      </View>
      <View style={styles.talk}>
        <View style={[styles.bubble, { backgroundColor: look.bubble }]}><Text style={[styles.words, { color: look.text }]}>Namaste!</Text></View>
        <View style={[styles.bubble, styles.mine, { backgroundColor: look.saffron }]}><Text style={[styles.words, { color: look.onSaffron }]}>Hello</Text></View>
      </View>
      <View style={[styles.box, { backgroundColor: look.glass }]} />
    </View>
  );
}

export default function Appearance() {
  const { saveSettings } = useSession();
  const choice = useThemeChoice();
  const error = useThemeNote();
  async function pick(next: ThemeChoice) {
    setThemeNote('');
    // The look changes at once here; saving it to the account brings it to your other devices.
    chooseTheme(next);
    if (await saveSettings({ theme: next })) setThemeNote('Changed on this device. It couldn’t be saved to your account, so your other devices keep their look.');
  }
  return (
    <Page title="Appearance" back>
      <ScrollView style={pageScroll.list} contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <View style={styles.system}>
          <View style={styles.flex}>
            <Text style={styles.title}>Match my device</Text>
            <Text style={styles.hint}>Dark or Light, whichever your phone or computer uses</Text>
          </View>
          <Switch
            value={choice === 'system'}
            onValueChange={(on) => pick(on ? 'system' : activeTheme())}
            accessibilityLabel="Match my device"
            trackColor={{ true: Brand.saffron, false: Brand.raised }}
            thumbColor="#FFFFFF"
          />
        </View>
        <ErrorText message={error} />
        <Text style={styles.hint}>Theme for the whole app. Only you see it.</Text>
        <View style={styles.grid}>
          {THEMES.map((name) => {
            const on = choice === name;
            return (
              <Pressable key={name} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={NAMES[name]} onPress={() => pick(name)} style={styles.card}>
                <View style={[styles.frame, on && styles.frameOn]}>
                  <Preview name={name} />
                  {on ? <View style={styles.check}><Ionicons name="checkmark" size={18} color={Brand.onSaffron} /></View> : null}
                </View>
                <Text style={[styles.name, on && styles.nameOn]}>{NAMES[name]}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 16, paddingTop: 16, paddingBottom: 32 },
  flex: { flex: 1, gap: 2 },
  system: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: Brand.surface },
  title: { color: Brand.text, fontSize: 17, fontWeight: '600' },
  hint: { color: Brand.gray, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6, rowGap: 16 },
  card: { width: '33.333%', paddingHorizontal: 6, gap: 8, alignItems: 'center' },
  frame: { width: '100%', borderRadius: 20, borderWidth: 3, borderColor: 'transparent', padding: 2 },
  frameOn: { borderColor: Brand.saffron },
  name: { color: Brand.text, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  nameOn: { color: Brand.accent, fontWeight: '800' },
  check: { position: 'absolute', right: 8, bottom: 8, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.saffron },
  preview: { height: 190, borderRadius: 15, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(128,128,128,0.45)' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 26, paddingHorizontal: 8 },
  dot: { width: 12, height: 12, borderRadius: 4 },
  line: { height: 4, borderRadius: 2, opacity: 0.8 },
  talk: { flex: 1, padding: 8, gap: 6, justifyContent: 'center' },
  bubble: { alignSelf: 'flex-start', borderRadius: 9, paddingHorizontal: 8, paddingVertical: 5 },
  mine: { alignSelf: 'flex-end' },
  words: { fontSize: 11, fontWeight: '600' },
  box: { height: 16, borderRadius: 8, margin: 8 },
}));
