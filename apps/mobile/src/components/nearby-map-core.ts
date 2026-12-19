import type { Area, Position } from '@/lib/hyperlocal';
import { cellToBoundary, cellToLatLng, latLngToCell } from 'h3-js';

import { areaOutline, leavesText } from '@/lib/hyperlocal';

/** What the map needs about one area. Plain data, so it can also be sent into the phone's web view. */
export type MapArea = {
  id: string;
  name: string;
  city: string;
  /** The centre of each 3 km hexagon in the area: every one gets a dot. */
  centres: [number, number][];
  members: number;
  joined: boolean;
  leaves: string;
  /** The area you are standing in. */
  here: boolean;
  outline: [number, number][][][];
  /** The border of each 3 km hexagon, so every hexagon can be seen even inside a merged area. */
  hexes: [number, number][][];
};

export type MapData = { position: Position; areas: MapArea[] };

/** The centre of every hexagon in an area. */
function centresOf(area: Pick<Area, 'cells' | 'lat' | 'lng'>): [number, number][] {
  try {
    const list = area.cells.map((cell) => cellToLatLng(cell) as [number, number]);
    return list.length ? list : [[area.lat, area.lng]];
  } catch {
    return [[area.lat, area.lng]];
  }
}

function hexesOf(area: Pick<Area, 'cells'>): [number, number][][] {
  try {
    return area.cells.map((cell) => cellToBoundary(cell) as [number, number][]);
  } catch {
    return [];
  }
}

export function toMapData(position: Position, areas: Area[]): MapData {
  const own = latLngToCell(position.lat, position.lng, 6);
  return {
    position,
    areas: areas.map((a) => ({
      id: a.locality_id,
      name: a.name,
      city: a.city,
      centres: centresOf(a),
      members: a.members,
      joined: a.joined,
      leaves: a.joined ? leavesText(a.leaves_at) : '',
      here: a.cells.includes(own),
      outline: areaOutline(a),
      hexes: hexesOf(a),
    })),
  };
}

/** The map's own look. Dark tiles are plain OpenStreetMap tiles turned dark with a filter. */
export const MAP_CSS = `
.leaflet-container{background:#0B0B0D;font-family:-apple-system,system-ui,Roboto,sans-serif}
.leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(1.15) contrast(.95) saturate(.7)}
.mala-user{width:20px;height:20px;border-radius:50%;background:#3B82F6;border:3px solid #fff;box-shadow:0 0 0 7px rgba(59,130,246,.3),0 2px 8px rgba(0,0,0,.6)}
.mala-you{white-space:nowrap;background:#3B82F6;color:#fff;font-weight:800;font-size:11px;padding:2px 8px;border-radius:10px;transform:translate(-50%,0);margin-top:16px;position:absolute;left:50%}
.mala-dot{width:16px;height:16px;margin:2px;border-radius:50%;background:#FF9933;border:2px solid #0B0B0D;box-shadow:0 1px 4px rgba(0,0,0,.6)}
.mala-dot.joined{background:#2FBF71}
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
data.areas.forEach(function (area) {
  var colour = area.joined ? '#2FBF71' : '#FF9933';
  // The area you stand in gets a thick, brighter outline so it is clear which one is yours.
  var style = area.here
    ? { color: '#FFFFFF', weight: 5, fillColor: colour, fillOpacity: 0.28 }
    : { color: colour, weight: 4, fillColor: colour, fillOpacity: 0.16 };
  // Each hexagon has its own clear border, even inside a merged area.
  var hexStyle = { color: colour, weight: 2, opacity: 0.9, fill: false, interactive: false };
  area.hexes.forEach(function (hex) { L.polygon(hex, hexStyle).addTo(map); });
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
  // Only the dots can be pressed: the hexagon outlines are just drawn.
  area.outline.forEach(function (polygon) {
    L.polygon(polygon, Object.assign({ interactive: false }, style)).addTo(map);
  });
  // Every hexagon has a dot at its centre. Empty ones are small; ones with people show the number.
  area.centres.forEach(function (centre) {
    var pin = L.marker(centre, {
      icon: area.members > 0
        ? L.divIcon({
            className: '',
            html: '<div data-area="' + area.id + '" class="mala-pin' + (area.joined ? ' joined' : '') + '">' + (area.members > 99 ? '99+' : area.members) + '</div>',
            iconSize: [34, 34],
            iconAnchor: [17, 17]
          })
        : L.divIcon({
            className: '',
            html: '<div data-area="' + area.id + '" class="mala-dot' + (area.joined ? ' joined' : '') + '"></div>',
            iconSize: [20, 20],
            iconAnchor: [10, 10]
          }),
      title: area.name,
      keyboard: true
    }).addTo(map);
    pin.bindPopup(popup);
  });
});
L.marker([data.position.lat, data.position.lng], {
  icon: L.divIcon({ className: '', html: '<div class="mala-user"></div><div class="mala-you">You are here</div>', iconSize: [20, 20], iconAnchor: [10, 10] }),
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
    button.onclick = function () { map.flyTo([data.position.lat, data.position.lng], 12); };
    return button;
  }
});
new Locate({ position: 'topright' }).addTo(map);
// Start on you, wide enough to see your whole area and its neighbours. Zoom out to see the rest.
// The box may not have its final size yet when the map is made, so the map is told whenever the size
// changes, and is centred on you again the first time the box has a real size.
var centre = [data.position.lat, data.position.lng];
var placed = false;
var gone = false;
var place = function () {
  if (gone) return;
  map.invalidateSize();
  if (!placed && element.clientHeight > 0 && element.clientWidth > 0) {
    map.setView(centre, 12, { animate: false });
    placed = true;
  }
};
map.setView(centre, 12, { animate: false });
place();
window.setTimeout(place, 50);
window.setTimeout(place, 400);
var watcher = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
if (watcher) watcher.observe(element);
// When the map is taken away, stop watching, so nothing runs on a map that no longer exists.
var removeMap = map.remove.bind(map);
map.remove = function () {
  gone = true;
  if (watcher) watcher.disconnect();
  return removeMap();
};
return map;
`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Leaflet = any;

/** Draws the map into an element (website). Returns the map, so the caller can remove it. */
export function drawMap(L: Leaflet, element: HTMLElement, data: MapData, act: (what: 'join' | 'open', id: string) => void) {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return new Function('L', 'element', 'data', 'act', DRAW_SOURCE)(L, element, data, act) as { remove(): void };
}
