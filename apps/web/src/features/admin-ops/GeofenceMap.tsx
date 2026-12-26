import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { Minus, Plus } from 'lucide-react';
import type { WorkLocationWithRegion } from './types';

export interface GeofenceMapProps {
  locations: WorkLocationWithRegion[];
  selectedId: string | null;
  draftCenter: { lat: number; lng: number } | null;
  draftRadius: number;
  isPickingLocation?: boolean;
  onSelectLocation: (loc: WorkLocationWithRegion) => void;
  onMapClick: (lat: number, lng: number) => void;
}

const DEFAULT_INDONESIA_CENTER: [number, number] = [-2.5489, 118.0149];

function createPinIcon(variant: 'selected' | 'default' | 'inactive' | 'draft'): L.DivIcon {
  const colorClass =
    variant === 'selected'
      ? 'bg-accent border-white scale-110'
      : variant === 'draft'
        ? 'bg-warning border-white scale-110'
        : variant === 'inactive'
          ? 'bg-outline border-white opacity-75'
          : 'bg-primary border-white';

  return L.divIcon({
    className: 'absensipro-map-pin',
    html: `<div class="w-6 h-6 rounded-full ${colorClass} border-2 shadow-md flex items-center justify-center"><div class="w-2 h-2 rounded-full bg-white"></div></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -14],
  });
}

function MapInteractionBridge({
  center,
  zoom,
  onMapClick,
}: {
  center: [number, number];
  zoom: number;
  onMapClick: (lat: number, lng: number) => void;
}) {
  const map = useMap();

  useEffect(() => {
    map.flyTo(center, zoom, { duration: 0.5 });
  }, [map, center, zoom]);

  useEffect(() => {
    const container = map.getContainer();
    if (typeof ResizeObserver === 'undefined' || !container) return;
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);

  useMapEvents({
    click(e) {
      onMapClick(
        Number(e.latlng.lat.toFixed(6)),
        Number(e.latlng.lng.toFixed(6)),
      );
    },
  });

  return null;
}

function CustomZoomControls() {
  const map = useMap();

  return (
    <div className="absolute bottom-5 left-5 z-[400] flex flex-col bg-surface-card border border-border rounded shadow-sm overflow-hidden">
      <button
        type="button"
        aria-label="Perbesar peta"
        onClick={() => map.zoomIn()}
        className="p-2.5 text-on-surface hover:bg-surface-muted border-b border-border transition-colors"
      >
        <Plus className="w-4 h-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Perkecil peta"
        onClick={() => map.zoomOut()}
        className="p-2.5 text-on-surface hover:bg-surface-muted transition-colors"
      >
        <Minus className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function GeofenceMap({
  locations,
  selectedId,
  draftCenter,
  draftRadius,
  isPickingLocation = true,
  onSelectLocation,
  onMapClick,
}: GeofenceMapProps) {
  const selectedIcon = useMemo(() => createPinIcon('selected'), []);
  const defaultIcon = useMemo(() => createPinIcon('default'), []);
  const inactiveIcon = useMemo(() => createPinIcon('inactive'), []);
  const draftIcon = useMemo(() => createPinIcon('draft'), []);

  const selectedLoc = useMemo(
    () => locations.find((l) => l.id === selectedId) ?? null,
    [locations, selectedId],
  );

  const mapView = useMemo<{ center: [number, number]; zoom: number }>(() => {
    if (draftCenter && Number.isFinite(draftCenter.lat) && Number.isFinite(draftCenter.lng)) {
      return { center: [draftCenter.lat, draftCenter.lng], zoom: 16 };
    }
    if (selectedLoc) {
      return { center: [selectedLoc.latitude, selectedLoc.longitude], zoom: 16 };
    }
    if (locations.length > 0) {
      const first = locations[0]!;
      return { center: [first.latitude, first.longitude], zoom: 12 };
    }
    return { center: DEFAULT_INDONESIA_CENTER, zoom: 5 };
  }, [draftCenter, selectedLoc, locations]);

  const [mountKey, setMountKey] = useState<string | null>(null);
  const [tileError, setTileError] = useState(false);
  useEffect(() => {
    setMountKey(`map-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    return () => setMountKey(null);
  }, []);

  return (
    <div className="relative isolate z-0 w-full h-full min-h-[460px]">
      {mountKey ? (
        <MapContainer
          key={mountKey}
          center={mapView.center}
          zoom={mapView.zoom}
          zoomControl={false}
          className={`w-full h-full min-h-[460px] ${isPickingLocation ? 'cursor-crosshair' : ''}`}
        >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          eventHandlers={{
            tileerror: () => setTileError(true),
            tileload: () => setTileError(false),
          }}
        />
        <MapInteractionBridge center={mapView.center} zoom={mapView.zoom} onMapClick={onMapClick} />
        <CustomZoomControls />

        {locations.map((loc) => {
          const isSelected = loc.id === selectedId;
          const lat = isSelected && draftCenter ? draftCenter.lat : loc.latitude;
          const lng = isSelected && draftCenter ? draftCenter.lng : loc.longitude;
          const radius = isSelected ? draftRadius : loc.radius_meters;
          const icon = isSelected ? selectedIcon : loc.is_active ? defaultIcon : inactiveIcon;

          return (
            <div key={loc.id}>
              <Circle
                center={[lat, lng]}
                radius={radius}
                pathOptions={{
                  color: isSelected ? '#0022B8' : loc.is_active ? '#0022B8' : '#5B677A',
                  fillColor: isSelected ? '#0022B8' : loc.is_active ? '#0022B8' : '#5B677A',
                  fillOpacity: isSelected ? 0.16 : 0.08,
                  weight: isSelected ? 2 : 1.5,
                }}
              />
              <Marker
                position={[lat, lng]}
                icon={icon}
                eventHandlers={{
                  click: () => onSelectLocation(loc),
                }}
              >
                <Popup>
                  <div className="min-w-[160px] flex flex-col gap-1">
                    <span className="font-semibold text-xs text-slate-900">{loc.name}</span>
                    <span className="text-[11px] text-slate-600">{loc.region?.name ?? '-'}</span>
                    <span className="font-mono text-[11px] text-slate-700">
                      Radius: {radius}m
                    </span>
                  </div>
                </Popup>
              </Marker>
            </div>
          );
        })}

        {!selectedId && draftCenter && Number.isFinite(draftCenter.lat) && Number.isFinite(draftCenter.lng) && (
          <>
            <Circle
              center={[draftCenter.lat, draftCenter.lng]}
              radius={draftRadius}
              pathOptions={{
                color: '#B87A14',
                fillColor: '#B87A14',
                fillOpacity: 0.16,
                weight: 2,
              }}
            />
            <Marker position={[draftCenter.lat, draftCenter.lng]} icon={draftIcon} />
          </>
        )}
      </MapContainer>
      ) : (
        <div className="w-full h-full min-h-[460px] bg-surface-muted animate-pulse" />
      )}

      {isPickingLocation && (
        <div className="pointer-events-none absolute top-4 left-4 z-[400] hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-card/95 border border-border shadow-sm">
          <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
          <span className="font-label text-label-sm text-on-surface">
            Klik pada peta untuk menetapkan koordinat titik geofence
          </span>
        </div>
      )}

      {tileError && (
        <div
          role="status"
          className="pointer-events-none absolute bottom-5 right-5 z-[400] px-3 py-1.5 rounded bg-warning-bg/95 border border-warning/30 text-on-warning-bg font-label text-label-sm shadow-sm"
        >
          Peta dasar tidak dapat dimuat (offline atau gangguan jaringan)
        </div>
      )}
    </div>
  );
}
