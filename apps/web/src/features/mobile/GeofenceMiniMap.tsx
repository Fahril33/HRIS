import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Circle, CircleMarker, MapContainer, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';

interface GeofenceMiniMapProps {
  siteLat: number;
  siteLng: number;
  siteName: string;
  radiusMeters: number;
  userLat: number | null;
  userLng: number | null;
  isWithinRadius: boolean;
  heightClassName?: string;
  interactive?: boolean;
}

function safeRadiusMeters(radius: number): number {
  if (!Number.isFinite(radius) || radius <= 0) return 100;
  return Math.min(radius, 50_000);
}

function SmartMiniMapController({
  siteLat,
  siteLng,
  userLat,
  userLng,
}: {
  siteLat: number;
  siteLng: number;
  userLat: number | null;
  userLng: number | null;
}) {
  const map = useMap();
  const hasFramedRef = useRef(false);
  const userInteractedRef = useRef(false);

  // Strip Leaflet watermark prefix if attribution is ever enabled.
  useEffect(() => {
    map.attributionControl?.setPrefix(false);
  }, [map]);

  useMapEvents({
    dragstart: () => {
      userInteractedRef.current = true;
    },
    zoomstart: () => {
      userInteractedRef.current = true;
    },
  });

  // Frame both the site and user GPS dot initially; avoid fighting the user on every GPS jitter tick.
  useEffect(() => {
    if (userInteractedRef.current) return;
    if (userLat !== null && userLng !== null && Number.isFinite(userLat) && Number.isFinite(userLng)) {
      const bounds = L.latLngBounds([
        [siteLat, siteLng],
        [userLat, userLng],
      ]);
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 17, animate: hasFramedRef.current });
      hasFramedRef.current = true;
    } else if (!hasFramedRef.current) {
      map.setView([siteLat, siteLng], 17, { animate: false });
      hasFramedRef.current = true;
    }
  }, [map, siteLat, siteLng, userLat, userLng]);

  useEffect(() => {
    const container = map.getContainer();
    if (typeof ResizeObserver === 'undefined' || !container) return;
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);

  return null;
}

export function GeofenceMiniMap({
  siteLat,
  siteLng,
  siteName,
  radiusMeters,
  userLat,
  userLng,
  isWithinRadius,
  heightClassName = 'h-56 sm:h-64 md:h-72 lg:h-80',
  interactive = true,
}: GeofenceMiniMapProps) {
  const centerLat = userLat ?? siteLat;
  const centerLng = userLng ?? siteLng;
  const safeRadius = safeRadiusMeters(radiusMeters);
  const [mountKey, setMountKey] = useState<string | null>(null);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    setMountKey(`minimap-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    return () => setMountKey(null);
  }, []);

  return (
    <div className={`relative isolate z-0 w-full overflow-hidden rounded border border-border bg-surface-muted ${heightClassName}`}>
      {mountKey ? (
        <MapContainer
          key={mountKey}
          center={[centerLat, centerLng]}
          zoom={17}
          minZoom={4}
          maxZoom={19}
          worldCopyJump={false}
          scrollWheelZoom={false}
          dragging={interactive}
          zoomControl={interactive}
          attributionControl={false}
          className="w-full h-full"
        >
          <SmartMiniMapController
            siteLat={siteLat}
            siteLng={siteLng}
            userLat={userLat}
            userLng={userLng}
          />
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
            maxNativeZoom={19}
            eventHandlers={{
              tileerror: () => setTileError(true),
              tileload: () => setTileError(false),
            }}
          />
          <Circle
            center={[siteLat, siteLng]}
            radius={safeRadius}
            interactive={false}
            pathOptions={{
              color: isWithinRadius ? '#0B63CE' : '#D92638',
              fillColor: isWithinRadius ? '#0B63CE' : '#D92638',
              fillOpacity: 0.12,
              weight: 2,
            }}
          />
          <CircleMarker
            center={[siteLat, siteLng]}
            radius={6}
            pathOptions={{ color: '#FFFFFF', fillColor: '#0B63CE', fillOpacity: 1, weight: 2 }}
          >
            <Popup>{siteName}</Popup>
          </CircleMarker>
          {userLat !== null && userLng !== null && (
            <CircleMarker
              center={[userLat, userLng]}
              radius={6}
              pathOptions={{
                color: '#FFFFFF',
                fillColor: isWithinRadius ? '#1E7E5A' : '#B87A14',
                fillOpacity: 1,
                weight: 2,
              }}
            >
              <Popup>Lokasi Anda</Popup>
            </CircleMarker>
          )}
        </MapContainer>
      ) : (
        <div className="w-full h-full bg-surface-muted animate-pulse" />
      )}

      {tileError && (
        <div
          role="status"
          className="pointer-events-none absolute bottom-1.5 right-1.5 z-[400] px-2 py-0.5 rounded bg-warning-bg/95 border border-warning/30 text-on-warning-bg font-label text-[11px] shadow-sm"
        >
          Peta dasar gagal dimuat
        </div>
      )}
    </div>
  );
}
