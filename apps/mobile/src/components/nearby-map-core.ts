import type { Area, Position } from '@/lib/hyperlocal';
import { areaOutline, leavesText } from '@/lib/hyperlocal';

/** What the map needs about one area. Plain data, so it can also be sent into the phone's web view. */
export type MapArea = {
  id: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
  members: number;
  joined: boolean;
  leaves: string;
  outline: [number, number][][][];
};

export type MapData = { position: Position; areas: MapArea[] };

export function toMapData(position: Position, areas: Area[]): MapData {
  return {
    position,
    areas: areas.map((a) => ({
      id: a.locality_id,
      name: a.name,
      city: a.city,
      lat: a.lat,
      lng: a.lng,
      members: a.members,
      joined: a.joined,
      leaves: a.joined ? leavesText(a.leaves_at) : '',
      outline: areaOutline(a),
    })),
  };
}

/** The map's own look. Dark tiles are plain OpenStreetMap tiles turned dark with a filter. */
export const MAP_CSS = `
.leaflet-container{background:#0B0B0D;font-family:-apple-system,system-ui,Roboto,sans-serif}
.leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.85) contrast(.9) saturate(.6)}
.mala-user{width:18px;height:18px;border-radius:50%;background:#3B82F6;border:3px solid #fff;box-shadow:0 0 0 6px rgba(59,130,246,.25)}
.mala-pin{width:34px;height:34px;border-radius:50%;background:#FF9933;border:2px solid #0B0B0D;display:flex;align-items:center;justify-content:center;color:#0B0B0D;font-weight:800;font-size:13px;box-shadow:0 2px 8px rgba(0,0,0,.5)}
.mala-pin.joined{background:#2FBF71}
.leaflet-popup-content-wrapper,.leaflet-popup-tip{background:#151518;color:#fff}
.leaflet-popup-content{margin:12px 14px;min-width:150px}
.mala-pop b{display:block;font-size:15px;margin-bottom:2px}
.mala-pop span{display:block;font-size:12px;color:#A9A9B0;margin-top:2px}
.mala-pop button{margin-top:10px;width:100%;min-height:38px;border:0;border-radius:19px;background:#FF9933;color:#0B0B0D;font-weight:800;font-size:14px;cursor:pointer}
.leaflet-bar a,.mala-locate{background:#151518!important;color:#fff!important;border-color:#2a2a30!important}
.leaflet-control-attribution{background:rgba(11,11,13,.7)!important;color:#A9A9B0!important}
.leaflet-control-attribution a{color:#FF9933!important}
.mala-locate{display:flex;align-items:center;justify-content:center;width:34px;height:34px;font-size:20px;cursor:pointer;text-decoration:none}
`;

/**
 * The code that draws the map, as plain old JavaScript text. One copy serves both places: the
 * website runs it directly, and the phone puts it inside its web view. (Written in plain
 * JavaScript so no build step can change it before it reaches the web view.)
 * It gets: L (Leaflet), element, data (a MapData) and act(what, id) for the popup button.
 */
export const DRAW_SOURCE = `
var map = L.map(element, { zoomControl: true, attributionControl: true });
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  referrerPolicy: 'origin',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
}).addTo(map);
var bounds = L.latLngBounds([[data.position.lat, data.position.lng]]);
data.areas.forEach(function (area) {
  var style = area.joined
    ? { color: '#2FBF71', weight: 2, fillColor: '#2FBF71', fillOpacity: 0.18 }
    : { color: '#FF9933', weight: 2, fillColor: '#FF9933', fillOpacity: 0.14 };
  var popup = function () {
    var box = document.createElement('div');
    box.className = 'mala-pop';
    var title = document.createElement('b');
    title.textContent = area.name;
    var users = document.createElement('span');
    users.textContent = area.members + (area.members === 1 ? ' user' : ' users');
    box.appendChild(title);
    box.appendChild(users);
    if (area.leaves) {
      var left = document.createElement('span');
      left.textContent = area.leaves;
      box.appendChild(left);
    }
    var button = document.createElement('button');
    button.textContent = area.joined ? 'Open community' : 'Join';
    button.onclick = function () { act(area.joined ? 'open' : 'join', area.id); };
    box.appendChild(button);
    return box;
  };
  area.outline.forEach(function (polygon) {
    var layer = L.polygon(polygon, style).addTo(map).bindPopup(popup);
    bounds.extend(layer.getBounds());
  });
  var pin = L.marker([area.lat, area.lng], {
    icon: L.divIcon({
      className: '',
      html: '<div class="mala-pin' + (area.joined ? ' joined' : '') + '">' + (area.members > 99 ? '99+' : area.members) + '</div>',
      iconSize: [34, 34],
      iconAnchor: [17, 17]
    }),
    title: area.name,
    keyboard: true
  }).addTo(map);
  pin.bindPopup(popup);
  bounds.extend([area.lat, area.lng]);
});
L.marker([data.position.lat, data.position.lng], {
  icon: L.divIcon({ className: '', html: '<div class="mala-user"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
  title: 'You are here',
  interactive: false,
  keyboard: false
}).addTo(map);
var Locate = L.Control.extend({
  onAdd: function () {
    var button = L.DomUtil.create('a', 'mala-locate leaflet-bar');
    button.title = 'Go to my location';
    button.setAttribute('role', 'button');
    button.setAttribute('aria-label', 'Go to my location');
    button.textContent = '\\u25CE';
    L.DomEvent.disableClickPropagation(button);
    button.onclick = function () { map.flyTo([data.position.lat, data.position.lng], 14); };
    return button;
  }
});
new Locate({ position: 'topright' }).addTo(map);
map.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 });
return map;
`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Leaflet = any;

/** Draws the map into an element (website). Returns the map, so the caller can remove it. */
export function drawMap(L: Leaflet, element: HTMLElement, data: MapData, act: (what: 'join' | 'open', id: string) => void) {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return new Function('L', 'element', 'data', 'act', DRAW_SOURCE)(L, element, data, act) as { remove(): void };
}
