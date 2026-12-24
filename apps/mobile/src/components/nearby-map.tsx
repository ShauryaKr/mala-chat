import { requireOptionalNativeModule } from 'expo';
import { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DRAW_SOURCE, MAP_CSS, type MapData } from '@/components/nearby-map-core';
import { Pressable } from '@/components/pressable';
import { keepSwipe } from '@/lib/swipes';
import { Brand, themed } from '@/constants/brand';

type WebViewModule = typeof import('react-native-webview');

function loadWebView(): WebViewModule['WebView'] | null {
  try {
    if (!requireOptionalNativeModule('RNCWebViewModule') && !requireOptionalNativeModule('RNCWebView')) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('react-native-webview') as WebViewModule).WebView;
  } catch {
    return null;
  }
}

/** A page that draws the map with Leaflet. The area data is sent in, the button presses come back. */
function page(data: MapData) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#m{margin:0;height:100%;width:100%}${MAP_CSS}</style></head><body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var data=${JSON.stringify(data).replace(/</g, '\\u003c')};
function drawMap(L,element,data,act){${DRAW_SOURCE}}
try{
  drawMap(L,document.getElementById('m'),data,function(what,id){window.ReactNativeWebView.postMessage(JSON.stringify({what:what,id:id}))});
}catch(e){window.ReactNativeWebView.postMessage(JSON.stringify({what:'error'}))}
</script></body></html>`;
}

/** The community map on the phone: Leaflet inside a web view. Falls back to a plain list if the web view is missing. */
export function NearbyMap({ data, onAct }: { data: MapData; onAct: (what: 'join' | 'open', id: string) => void }) {
  const WebView = useRef(loadWebView()).current;
  if (!WebView) {
    return (
      <View style={styles.list}>
        <Text style={styles.note}>The map needs the latest app update. Meanwhile, here are the areas near you.</Text>
        {data.areas.map((area) => (
          <Pressable key={area.id} accessibilityRole="button" style={styles.row} onPress={() => onAct(area.joined ? 'open' : 'join', area.id)}>
            <Text style={styles.name}>{area.name}</Text>
            <Text style={styles.note}>{area.members} {area.members === 1 ? 'user' : 'users'}</Text>
            <Text style={styles.action}>{area.joined ? 'Open' : 'Join'}</Text>
          </Pressable>
        ))}
      </View>
    );
  }
  return (
    <View {...keepSwipe} style={styles.map} accessibilityLabel="Map of nearby communities">
      <WebView
        originWhitelist={['*']}
        source={{ html: page(data), baseUrl: 'https://mala.chat' }}
        style={{ backgroundColor: Brand.page }}
        javaScriptEnabled
        onMessage={(event) => {
          try {
            const message = JSON.parse(event.nativeEvent.data) as { what: 'join' | 'open' | 'error'; id: string };
            if (message.what === 'join' || message.what === 'open') onAct(message.what, message.id);
          } catch {
            // Ignore messages we did not send.
          }
        }}
      />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  map: { height: 240, borderRadius: 16, overflow: 'hidden', backgroundColor: Brand.surface },
  list: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Brand.surface, borderRadius: 12, padding: 12, minHeight: 48 },
  name: { flex: 1, color: Brand.text, fontSize: 15, fontWeight: '700' },
  note: { color: Brand.silver, fontSize: 12 },
  action: { color: Brand.accent, fontSize: 14, fontWeight: '800' },
}));
