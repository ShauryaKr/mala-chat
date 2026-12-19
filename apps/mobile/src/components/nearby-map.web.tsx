import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';

import { LEAFLET_CSS } from '@/components/leaflet-css';
import { drawMap, MAP_CSS, type MapData } from '@/components/nearby-map-core';

/** The community map on the website: Leaflet and OpenStreetMap. */
export function NearbyMap({ data, onAct }: { data: MapData; onAct: (what: 'join' | 'open', id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const act = useRef(onAct);
  act.current = onAct;

  useEffect(() => {
    if (!document.getElementById('mala-map-css')) {
      const style = document.createElement('style');
      style.id = 'mala-map-css';
      style.textContent = LEAFLET_CSS + MAP_CSS;
      document.head.append(style);
    }
    if (!box.current) return;
    const map = drawMap(L, box.current, data, (what, id) => act.current(what, id));
    return () => {
      map.remove();
    };
  }, [data]);

  return (
    <View style={{ height: 320, borderRadius: 16, overflow: 'hidden' }} accessibilityLabel="Map of nearby communities">
      <div ref={box} style={{ width: '100%', height: '100%' }} />
    </View>
  );
}
