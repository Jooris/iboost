import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useRef } from 'react';
import type { LatLng } from '../api/types';
import type { MapMarker } from './map';


interface Props {
  markers?: MapMarker[];
  /** Draws a line through the points, in order. */
  route?: LatLng[];
  /** Makes the map a picker: a click reports the point. */
  onPick?: (point: LatLng) => void;
  /** Called with the id of a marker that is clicked. */
  onMarkerClick?: (id: string) => void;
  /** False for a fixed preview: no panning, zooming or zoom buttons. */
  interactive?: boolean;
  className?: string;
}

const BELGIUM: L.LatLngTuple = [50.85, 4.35];

const icon = (kind: MapMarker['kind'], text?: string, selected?: boolean) => {
  const size = selected ? 36 : 28;
  return L.divIcon({
    className: `map-pin map-pin-${kind ?? 'pin'}${selected ? ' map-pin-selected' : ''}`,
    html: text ? `<span>${text}</span>` : '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
};

/** OpenStreetMap with markers, an optional route and an optional point picker. */
export function MapView({ markers = [], route, onPick, onMarkerClick, interactive = true, className }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const pick = useRef(onPick);
  const markerClick = useRef(onMarkerClick);
  useEffect(() => {
    pick.current = onPick;
    markerClick.current = onMarkerClick;
  }, [onPick, onMarkerClick]);

  useEffect(() => {
    if (!element.current) return;
    const fixed = interactive ? {} : { dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, zoomControl: false };
    const m = L.map(element.current, { center: BELGIUM, zoom: 8, ...fixed });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) => pick.current?.({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }));
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
    // Read once: a map is made interactive or fixed when it is created.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const key = JSON.stringify([markers, route]);
  // Fit the view only when the points change, not when a marker is selected.
  const pointsKey = JSON.stringify([markers.map((x) => x.position), route]);
  useEffect(() => {
    const group = layer.current;
    if (!group) return;
    group.clearLayers();
    for (const marker of markers) {
      const pin = L.marker([marker.position.lat, marker.position.lng], {
        icon: icon(marker.kind, marker.label, marker.selected),
        title: marker.title,
        zIndexOffset: marker.selected ? 1000 : 0,
      });
      const id = marker.id;
      if (id) pin.on('click', () => markerClick.current?.(id));
      group.addLayer(pin);
    }
    if (route && route.length > 1) group.addLayer(L.polyline(route.map((p): L.LatLngTuple => [p.lat, p.lng]), { color: '#8a9a12', weight: 4, opacity: 0.8 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const points = [...markers.map((x) => x.position), ...(route ?? [])];
    if (points.length === 1) m.setView([points[0].lat, points[0].lng], Math.max(m.getZoom(), 15));
    else if (points.length > 1) m.fitBounds(L.latLngBounds(points.map((p): L.LatLngTuple => [p.lat, p.lng])), { padding: [30, 30] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey]);

  return <div ref={element} className={`map ${onPick ? 'map-picker' : ''} ${className ?? ''}`} />;
}
