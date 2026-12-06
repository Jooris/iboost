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
  className?: string;
}

const BELGIUM: L.LatLngTuple = [50.85, 4.35];

const icon = (kind: MapMarker['kind'], text?: string) =>
  L.divIcon({ className: `map-pin map-pin-${kind ?? 'pin'}`, html: text ? `<span>${text}</span>` : '', iconSize: [28, 28], iconAnchor: [14, 14] });

/** OpenStreetMap with markers, an optional route and an optional point picker. */
export function MapView({ markers = [], route, onPick, className }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);

  useEffect(() => {
    if (!element.current) return;
    const m = L.map(element.current, { center: BELGIUM, zoom: 8 });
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
  }, []);

  const key = JSON.stringify([markers, route]);
  useEffect(() => {
    const m = map.current;
    const group = layer.current;
    if (!m || !group) return;
    group.clearLayers();
    for (const marker of markers) {
      const pin = L.marker([marker.position.lat, marker.position.lng], { icon: icon(marker.kind, marker.label) });
      group.addLayer(pin);
    }
    if (route && route.length > 1) group.addLayer(L.polyline(route.map((p): L.LatLngTuple => [p.lat, p.lng]), { color: '#15803d', weight: 4, opacity: 0.8 }));
    const points = [...markers.map((x) => x.position), ...(route ?? [])];
    if (points.length === 1) m.setView([points[0].lat, points[0].lng], Math.max(m.getZoom(), 15));
    else if (points.length > 1) m.fitBounds(L.latLngBounds(points.map((p): L.LatLngTuple => [p.lat, p.lng])), { padding: [30, 30] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return <div ref={element} className={`map ${onPick ? 'map-picker' : ''} ${className ?? ''}`} />;
}
