import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { LinkButton } from '@/components/form';
import { GlassDivider, GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { GlassRing } from '@/components/glass-ring';
import { Pressable } from '@/components/pressable';
import { Brand, ink, themed } from '@/constants/brand';
import { openLink } from '@/lib/link-preview';
import { askAbout, translated, translationsUsedUp, type Answer, type Verdict } from '@/lib/post-ai';
import { readsTranslated, setTranslation, showWords, type Post } from '@/lib/posts';

const VERDICTS: Record<Verdict, { label: string; icon: keyof typeof Ionicons.glyphMap; color: () => string }> = {
  true: { label: 'True', icon: 'checkmark-circle', color: () => Brand.good },
  mostly_true: { label: 'Mostly true', icon: 'checkmark-circle-outline', color: () => Brand.good },
  misleading: { label: 'Misleading', icon: 'warning', color: () => Brand.warning },
  false: { label: 'False', icon: 'close-circle', color: () => Brand.danger },
  unclear: { label: 'Couldn’t confirm', icon: 'help-circle', color: () => Brand.silver },
  nothing_to_check: { label: 'No claim to check', icon: 'information-circle', color: () => Brand.silver },
};
type Asking = 'translate' | 'explain' | 'check';
const TITLES: Record<Asking, string> = { translate: 'Translate', explain: 'Explain context', check: 'Fact check' };

/** Ask AI about one post: translate it, explain it, or check whether it is true. */
export function AiSheet({ post, visible, onClose }: { post: Post; visible: boolean; onClose: () => void }) {
  const [asking, setAsking] = useState<Asking>();
  const [answer, setAnswer] = useState<Answer>();
  const [problem, setProblem] = useState('');
  /** Which question the screen is waiting for. An answer to an older one is ignored. */
  const turn = useRef(0);
  useEffect(() => {
    if (visible) return;
    turn.current++;
    setAsking(undefined);
    setAnswer(undefined);
    setProblem('');
  }, [visible]);

  const back = () => {
    turn.current++;
    setAsking(undefined);
    setAnswer(undefined);
    setProblem('');
  };
  const ask = async (what: Asking) => {
    const mine = ++turn.current;
    setAsking(what);
    setAnswer(undefined);
    setProblem('');
    const now = () => mine === turn.current;
    if (what === 'translate') {
      const words = post.translation ?? (await translated('posts', post.id));
      if (words && !post.translation) setTranslation(post.id, words);
      if (!now()) return;
      if (!words) return setProblem(translationsUsedUp() ? 'You’ve used all your translations for today. Try again tomorrow.' : 'Couldn’t translate just now. Try again.');
      if (words === post.caption) return setProblem('This is already in your language.');
      showWords(post.id, 'translation');
      return onClose();
    }
    try {
      const got = await askAbout(post.id, what);
      if (now()) setAnswer(got);
    } catch (caught) {
      if (now()) setProblem((caught as Error).message);
    }
  };
  const verdict = answer?.verdict ? VERDICTS[answer.verdict] : undefined;

  return (
    <GlassModal visible={visible} onClose={onClose}>
      <GlassPanel>
        <View style={styles.head}>
          {asking ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Back to Ask AI" onPress={back} style={styles.back}><Ionicons name="chevron-back" size={22} color={Brand.text} /></Pressable>
          ) : null}
          <Text style={styles.title} accessibilityRole="header">{asking ? TITLES[asking] : 'Ask AI'}</Text>
        </View>
        {!asking ? (
          <>
            {post.caption && !readsTranslated(post) ? (
              <>
                <GlassItem icon="language-outline" label="Translate" sub="Read it in your language" onPress={() => void ask('translate')} />
                <GlassDivider />
              </>
            ) : null}
            <GlassItem icon="bulb-outline" label="Explain context" sub="What this is about" onPress={() => void ask('explain')} />
            <GlassDivider />
            <GlassItem icon="shield-checkmark-outline" label="Fact check" sub="Is it true? With sources" onPress={() => void ask('check')} />
          </>
        ) : problem ? (
          <View style={styles.wait}>
            <Text style={styles.words} accessibilityRole="alert">{problem}</Text>
            <LinkButton label="Close" onPress={onClose} />
          </View>
        ) : !answer ? (
          <View style={styles.wait}>
            <GlassRing size={48} />
            <Text style={styles.small}>{asking === 'check' ? 'Checking with Google Search…' : asking === 'explain' ? 'Looking at the post…' : 'Translating…'}</Text>
          </View>
        ) : (
          <ScrollView style={styles.scroll} contentContainerStyle={styles.answer}>
            {verdict ? (
              <View style={styles.verdict} accessibilityLabel={`Verdict: ${verdict.label}`}>
                <Ionicons name={verdict.icon} size={24} color={verdict.color()} />
                <Text style={[styles.verdictText, { color: verdict.color() }]}>{verdict.label}</Text>
              </View>
            ) : null}
            <Text style={styles.words} selectable>{answer.text}</Text>
            {answer.sources.length ? (
              <View style={styles.links}>
                <Text style={styles.small}>Sources</Text>
                {answer.sources.map((source) => (
                  <Pressable key={source.url} accessibilityRole="link" accessibilityLabel={`Open ${source.title}`} style={styles.source} onPress={() => void openLink(source.url)}>
                    <Ionicons name="link" size={16} color={Brand.accent} />
                    <Text style={styles.sourceText} numberOfLines={1}>{source.title}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {answer.searches.length ? (
              <View style={styles.links}>
                <Text style={styles.small}>Searched on Google</Text>
                {answer.searches.map((words) => (
                  <Pressable key={words} accessibilityRole="link" accessibilityLabel={`Search Google for ${words}`} style={styles.source} onPress={() => void openLink(`https://www.google.com/search?q=${encodeURIComponent(words)}`)}>
                    <Ionicons name="search" size={16} color={Brand.accent} />
                    <Text style={styles.sourceText} numberOfLines={1}>{words}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Text style={styles.small}>
              {answer.partly ? 'AI couldn’t look at everything in this post. ' : ''}AI can be wrong. {answer.left} {answer.left === 1 ? 'question' : 'questions'} left today.
            </Text>
          </ScrollView>
        )}
      </GlassPanel>
    </GlassModal>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 20, paddingTop: 6 },
  back: { width: 40, height: 44, marginLeft: -12, alignItems: 'center', justifyContent: 'center' },
  title: { color: Brand.text, fontSize: 18, fontWeight: '700' },
  wait: { alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 18 },
  scroll: { maxHeight: 420, flexGrow: 0 },
  answer: { gap: 14, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20 },
  verdict: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  verdictText: { fontSize: 18, fontWeight: '800' },
  words: { color: Brand.text, fontSize: 16, lineHeight: 23 },
  small: { color: Brand.silver, fontSize: 13, lineHeight: 18 },
  links: { gap: 6 },
  source: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, borderRadius: 12, paddingHorizontal: 12, backgroundColor: ink(0.08) },
  sourceText: { flex: 1, color: Brand.accent, fontSize: 14, fontWeight: '600' },
}));
