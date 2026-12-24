import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useState, type ComponentRef, type ReactNode } from 'react';
import { LayoutAnimation, Platform, StyleSheet, TextInput, UIManager, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed, ink } from '@/constants/brand';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) UIManager.setLayoutAnimationEnabledExperimental(true);

/** A piece of frosted glass: what is behind it shows through, blurred. */
function Glass({ children, style, wide, ring }: { children: ReactNode; style: object; wide?: boolean; ring?: boolean }) {
  return (
    <View style={[styles.glass, style, ring && { borderWidth: 0 }]}>
      <BlurView intensity={45} tint={Brand.scheme} blurMethod="dimezisBlurView" style={[StyleSheet.absoluteFill, styles.blur]} />
      <View style={[styles.above, wide && styles.aboveWide]}>{children}</View>
      {/* The saffron edge is its own rounded layer on top, so its curve is always exactly the pill's. */}
      {ring ? <View pointerEvents="none" style={styles.ring} /> : null}
    </View>
  );
}

/**
 * The message box row: [ + ] [ text pill ] [ camera ] [ mic ]. While you type, the camera slides away,
 * the pill grows and the mic turns into a send arrow.
 */
export function ComposerBar({ value, onChange, onSubmit, inputRef, onFocus, panelOpen, onTogglePanel, onCamera, onMic, hasMic, editing, busy, placeholder }: {
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  inputRef: React.RefObject<ComponentRef<typeof TextInput> | null>;
  onFocus: () => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onCamera: () => void;
  onMic: () => void;
  hasMic: boolean;
  editing: boolean;
  busy: boolean;
  placeholder: string;
}) {
  const typing = value.trim().length > 0;
  // The saffron edge is drawn on the rounded pill itself, so it follows the curve (the browser's own square outline is switched off).
  const [focused, setFocused] = useState(false);
  // The smooth slide: tell the layout system a change is coming whenever typing starts or stops.
  const change = (text: string) => {
    if (text.trim().length > 0 !== typing) LayoutAnimation.configureNext(LayoutAnimation.create(180, 'easeInEaseOut', 'opacity'));
    onChange(text);
  };
  const showSend = typing || editing || !hasMic;
  return (
    <View style={styles.bar} pointerEvents="box-none">
      {editing ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel={panelOpen ? 'Show keyboard' : 'Attach'} onPress={onTogglePanel} disabled={busy}>
          <Glass style={styles.round}>
            <Ionicons name={panelOpen ? 'keypad-outline' : 'add'} size={panelOpen ? 24 : 28} color={Brand.text} />
          </Glass>
        </Pressable>
      )}
      <Glass style={styles.pill} wide ring={focused}>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={change}
        onFocus={() => {
          setFocused(true);
          onFocus();
        }}
        onBlur={() => setFocused(false)}
        onSubmitEditing={onSubmit}
        submitBehavior="submit"
        placeholder={placeholder}
        placeholderTextColor={Brand.gray}
        accessibilityLabel="Message"
        maxLength={4000}
        returnKeyType="send"
        style={[styles.input, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
      />
      </Glass>
      {showSend ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel="Take a photo or video" onPress={onCamera} disabled={busy}>
          <Glass style={styles.round}>
            <Ionicons name="camera-outline" size={26} color={Brand.text} />
          </Glass>
        </Pressable>
      )}
      {showSend ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={editing ? 'Save' : 'Send'}
          onPress={onSubmit}
          disabled={busy || (!typing && !editing)}
          style={[styles.action, styles.actionOn]}>
          <Ionicons name={editing ? 'checkmark' : 'send'} size={22} color={Brand.onSaffron} />
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="Record a voice note" onPress={onMic} disabled={busy} style={[styles.action, styles.actionOn]}>
          <Ionicons name="mic" size={24} color={Brand.onSaffron} />
        </Pressable>
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  glass: { overflow: 'hidden', backgroundColor: Brand.glass, borderWidth: StyleSheet.hairlineWidth, borderColor: ink(0.22) },
  // Rounded itself too: inside a rounded window browsers don't clip the blur to its parent.
  blur: { borderRadius: 24, overflow: 'hidden' },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  above: { zIndex: 1, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch', flex: 1 },
  ring: { ...StyleSheet.absoluteFill, borderRadius: 24, borderWidth: 2, borderColor: Brand.saffron },
  aboveWide: { alignItems: 'stretch' },
  pill: { flex: 1, minHeight: 48, borderRadius: 24, justifyContent: 'center' },
  action: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  actionOn: { backgroundColor: Brand.saffron },
  input: {
    minHeight: 48,
    backgroundColor: 'transparent',
    zIndex: 1,
    color: Brand.text,
    fontSize: 16,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
}));
