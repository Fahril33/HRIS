import { useEffect, useState } from 'react';
import { Circle, CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet';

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

function RecenterMap({
  centerLat,
  centerLng,
}: {
  centerLat: number;
  centerLng: number;
}) {
  const map = useMap();
  useEffect(() => {
    map.setView([centerLat, centerLng]);
  }, [map, centerLat, centerLng]);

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
  heightClassName = 'h-36',
  interactive = true,
}: GeofenceMiniMapProps) {
  const centerLat = userLat ?? siteLat;
  const centerLng = userLng ?? siteLng;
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
          scrollWheelZoom={false}
          dragging={interactive}
          zoomControl={interactive}
          attributionControl={false}
          className="w-full h-full"
        >
          <RecenterMap centerLat={centerLat} centerLng={centerLng} />
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            eventHandlers={{
              tileerror: () => setTileError(true),
              tileload: () => setTileError(false),
            }}
          />
          <Circle
            center={[siteLat, siteLng]}
            radius={radiusMeters}
            pathOptions={{
              color: isWithinRadius ? '#0022B8' : '#D92638',
              fillColor: isWithinRadius ? '#0022B8' : '#D92638',
              fillOpacity: 0.12,
              weight: 2,
            }}
          />
          <CircleMarker
            center={[siteLat, siteLng]}
            radius={6}
            pathOptions={{ color: '#FFFFFF', fillColor: '#0022B8', fillOpacity: 1, weight: 2 }}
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
