import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentRef } from 'react';
import { LayoutAnimation, Platform, Pressable, StyleSheet, TextInput, UIManager, View } from 'react-native';

import { Brand } from '@/constants/brand';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) UIManager.setLayoutAnimationEnabledExperimental(true);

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
  // The smooth slide: tell the layout system a change is coming whenever typing starts or stops.
  const change = (text: string) => {
    if (text.trim().length > 0 !== typing) LayoutAnimation.configureNext(LayoutAnimation.create(180, 'easeInEaseOut', 'opacity'));
    onChange(text);
  };
  const showSend = typing || editing || !hasMic;
  return (
    <View style={styles.bar}>
      {editing ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel={panelOpen ? 'Show keyboard' : 'Attach'} onPress={onTogglePanel} disabled={busy} style={styles.round}>
          <Ionicons name={panelOpen ? 'keypad-outline' : 'add'} size={panelOpen ? 24 : 28} color={Brand.saffron} />
        </Pressable>
      )}
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={change}
        onFocus={onFocus}
        onSubmitEditing={onSubmit}
        submitBehavior="submit"
        placeholder={placeholder}
        placeholderTextColor={Brand.gray}
        accessibilityLabel="Message"
        maxLength={4000}
        returnKeyType="send"
        style={styles.input}
      />
      {showSend ? null : (
        <Pressable accessibilityRole="button" accessibilityLabel="Take a photo or video" onPress={onCamera} disabled={busy} style={styles.round}>
          <Ionicons name="camera-outline" size={26} color={Brand.saffron} />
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

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.surface },
  action: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  actionOn: { backgroundColor: Brand.saffron },
  input: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: Brand.surface,
    color: Brand.white,
    fontSize: 16,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
});
