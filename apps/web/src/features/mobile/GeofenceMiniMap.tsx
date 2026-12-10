import { useEffect } from 'react';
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

  return (
    <div className={`relative isolate z-0 w-full overflow-hidden rounded border border-border bg-surface-muted ${heightClassName}`}>
      <MapContainer
        center={[centerLat, centerLng]}
        zoom={17}
        scrollWheelZoom={false}
        dragging={interactive}
        zoomControl={interactive}
        attributionControl={false}
        className="w-full h-full"
      >
        <RecenterMap centerLat={centerLat} centerLng={centerLng} />
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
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
    </div>
  );
}
