import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Image, PanResponder, Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { drag, MAX_ZOOM, placeInFrame, settle, WHOLE, type Crop } from '@/lib/crop-math';

type Size = { width: number; height: number };
const spread = ({ nativeEvent: { touches } }: GestureResponderEvent) => (touches.length < 2 ? 0 : Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY));

/** A photo in its frame, the way it will be shared. */
export function FramedPhoto({ uri, crop, photo, size }: { uri: string; crop?: Crop; /** The photo's own shape. Until it is known the photo just fills the frame. */ photo?: number; size: Size }) {
  return photo ? <Image source={{ uri }} style={[styles.free, placeInFrame(crop, photo, size)]} resizeMode="stretch" /> : <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />;
}

/** The same, but you can move it with one finger and make it bigger with two (on a computer: the mouse and its wheel). */
export function CropPhoto({ uri, crop = WHOLE, photo, size, onChange }: { uri: string; crop?: Crop; photo?: number; size: Size; onChange: (crop: Crop) => void }) {
  const live = useRef({ crop, photo, size, onChange });
  useEffect(() => {
    live.current = { crop, photo, size, onChange };
  });
  const from = useRef({ crop, dx: 0, dy: 0, apart: 0 });
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        from.current = { crop: live.current.crop, dx: 0, dy: 0, apart: spread(event) };
      },
      onPanResponderMove: (event, { dx, dy }) => {
        const { photo: shape, size: frame, onChange: tell, crop: now } = live.current;
        if (!shape) return;
        const apart = spread(event);
        // A finger was added or lifted: go on from here, so nothing jumps.
        if (!!apart !== !!from.current.apart) {
          from.current = { crop: now, dx, dy, apart };
          return;
        }
        const zoomed = apart ? settle({ ...from.current.crop, zoom: (from.current.crop.zoom * apart) / from.current.apart }, shape, frame.width / frame.height) : from.current.crop;
        tell(drag(zoomed, dx - from.current.dx, dy - from.current.dy, shape, frame));
      },
    }),
  );
  const box = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !box.current) return;
    const element = box.current as unknown as HTMLElement;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const { photo: shape, size: frame, onChange: tell, crop: now } = live.current;
      if (shape) tell(settle({ ...now, zoom: Math.min(MAX_ZOOM, now.zoom * Math.exp(-event.deltaY / 400)) }, shape, frame.width / frame.height));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);
  return (
    <View ref={box} {...pan.panHandlers} accessibilityLabel="Move the photo" style={[StyleSheet.absoluteFill, WEB_GRAB]}>
      <FramedPhoto uri={uri} crop={crop} photo={photo} size={size} />
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {['33.33%', '66.66%'].map((at) => <View key={at} style={[styles.line, { left: at as `${number}%`, top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />)}
        {['33.33%', '66.66%'].map((at) => <View key={at} style={[styles.line, { top: at as `${number}%`, left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />)}
      </View>
    </View>
  );
}
const WEB_GRAB = Platform.OS === 'web' ? ({ cursor: 'move', touchAction: 'none' } as object) : undefined;

const styles = StyleSheet.create({
  free: { position: 'absolute' },
  line: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.65)' },
});
