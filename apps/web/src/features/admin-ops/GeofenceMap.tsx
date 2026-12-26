import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { Crosshair, Maximize2, Minus, Plus } from 'lucide-react';
import { InfoTooltip } from '@/components/ui';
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

function isValidCoord(lat: number | undefined | null, lng: number | undefined | null): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function safeRadiusMeters(radius: number | undefined | null): number {
  if (typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 0) {
    return 100;
  }
  return Math.min(radius, 50_000);
}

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
    className: 'yn-hris-map-pin',
    html: `<div class="w-6 h-6 rounded-full ${colorClass} border-2 shadow-md flex items-center justify-center transition-transform"><div class="w-2 h-2 rounded-full bg-white"></div></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -14],
  });
}

function MapInteractionBridge({
  selectedId,
  focusCenter,
  focusZoom,
  isPickingLocation,
  onMapClick,
}: {
  selectedId: string | null;
  focusCenter: [number, number];
  focusZoom: number;
  isPickingLocation: boolean;
  onMapClick: (lat: number, lng: number) => void;
}) {
  const map = useMap();
  const prevSelectedIdRef = useRef<string | null | undefined>(undefined);

  // Remove "Leaflet |" watermark prefix while keeping OpenStreetMap attribution credit.
  useEffect(() => {
    map.attributionControl?.setPrefix(false);
  }, [map]);

  // Only fly when the selected Satker actually changes (prevents hijacking user pan/zoom
  // when clicking the map to fine-tune coordinates or adjusting the radius slider).
  useEffect(() => {
    if (prevSelectedIdRef.current === selectedId) return;
    const isInitial = prevSelectedIdRef.current === undefined;
    prevSelectedIdRef.current = selectedId;
    if (isInitial) {
      map.setView(focusCenter, focusZoom, { animate: false });
    } else {
      map.flyTo(focusCenter, focusZoom, { duration: 0.45 });
    }
  }, [map, selectedId, focusCenter, focusZoom]);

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
      if (!isPickingLocation) return;
      onMapClick(
        Number(e.latlng.lat.toFixed(6)),
        Number(e.latlng.lng.toFixed(6)),
      );
    },
  });

  return null;
}

function MapControls({
  focusCenter,
  focusZoom,
  allPoints,
  hasActiveTarget,
}: {
  focusCenter: [number, number];
  focusZoom: number;
  allPoints: Array<[number, number]>;
  hasActiveTarget: boolean;
}) {
  const map = useMap();
  const controlsRef = useRef<HTMLDivElement | null>(null);

  // Stop click, double-click, mousedown, and scroll events from reaching the Leaflet map
  // so clicking action buttons never drops/moves the geofence pin underneath them.
  useEffect(() => {
    const el = controlsRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);

  const handleFocusActive = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    map.stop();
    map.flyTo(focusCenter, Math.max(focusZoom, 16), { duration: 0.4 });
  };

  const handleFitAll = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    map.stop();
    if (allPoints.length === 0) {
      map.flyTo(DEFAULT_INDONESIA_CENTER, 5, { duration: 0.45 });
      return;
    }
    if (allPoints.length === 1) {
      map.flyTo(allPoints[0]!, 15, { duration: 0.45 });
      return;
    }
    const bounds = L.latLngBounds(allPoints);
    map.flyToBounds(bounds, { padding: [48, 48], maxZoom: 15, duration: 0.5 });
  };

  const handleZoomIn = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    map.zoomIn();
  };

  const handleZoomOut = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    map.zoomOut();
  };

  return (
    <div ref={controlsRef} className="absolute bottom-3 left-3 z-[400] flex flex-col gap-1.5">
      <div className="flex flex-col bg-surface-card border border-border rounded shadow-sm overflow-hidden">
        {hasActiveTarget && (
          <button
            type="button"
            title="Fokus ke titik aktif"
            aria-label="Fokus ke titik aktif"
            onClick={handleFocusActive}
            className="p-2 text-on-surface hover:bg-surface-muted border-b border-border transition-colors"
          >
            <Crosshair className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          title="Lihat semua Satker"
          aria-label="Lihat semua Satker"
          onClick={handleFitAll}
          className="p-2 text-on-surface hover:bg-surface-muted transition-colors"
        >
          <Maximize2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-col bg-surface-card border border-border rounded shadow-sm overflow-hidden">
        <button
          type="button"
          title="Perbesar peta"
          aria-label="Perbesar peta"
          onClick={handleZoomIn}
          className="p-2 text-on-surface hover:bg-surface-muted border-b border-border transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          title="Perkecil peta"
          aria-label="Perkecil peta"
          onClick={handleZoomOut}
          className="p-2 text-on-surface hover:bg-surface-muted transition-colors"
        >
          <Minus className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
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

  const validLocations = useMemo(
    () => locations.filter((l) => isValidCoord(l.latitude, l.longitude)),
    [locations],
  );

  const selectedLoc = useMemo(
    () => validLocations.find((l) => l.id === selectedId) ?? null,
    [validLocations, selectedId],
  );

  const hasValidDraft = Boolean(draftCenter && isValidCoord(draftCenter.lat, draftCenter.lng));

  const focusLat = hasValidDraft
    ? draftCenter!.lat
    : selectedLoc
      ? selectedLoc.latitude
      : validLocations.length > 0
        ? validLocations[0]!.latitude
        : DEFAULT_INDONESIA_CENTER[0];

  const focusLng = hasValidDraft
    ? draftCenter!.lng
    : selectedLoc
      ? selectedLoc.longitude
      : validLocations.length > 0
        ? validLocations[0]!.longitude
        : DEFAULT_INDONESIA_CENTER[1];

  const focusZoom = hasValidDraft || selectedLoc ? 16 : validLocations.length > 0 ? 12 : 5;
  const focusCenter = useMemo<[number, number]>(
    () => [focusLat, focusLng],
    [focusLat, focusLng],
  );

  const allPoints = useMemo<Array<[number, number]>>(() => {
    const pts: Array<[number, number]> = validLocations.map((l) => [l.latitude, l.longitude]);
    if (!selectedId && hasValidDraft) {
      pts.push([draftCenter!.lat, draftCenter!.lng]);
    }
    return pts;
  }, [validLocations, selectedId, hasValidDraft, draftCenter]);

  const [mountKey, setMountKey] = useState<string | null>(null);
  const [tileError, setTileError] = useState(false);
  useEffect(() => {
    setMountKey(`map-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    return () => setMountKey(null);
  }, []);

  return (
    <div className="relative isolate z-0 w-full h-full min-h-[460px] overflow-hidden">
      {mountKey ? (
        <MapContainer
          key={mountKey}
          center={focusCenter}
          zoom={focusZoom}
          minZoom={4}
          maxZoom={19}
          worldCopyJump={false}
          zoomControl={false}
          attributionControl={false}
          className={`w-full h-full min-h-[460px] ${isPickingLocation ? 'cursor-crosshair' : ''}`}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
            maxNativeZoom={19}
            eventHandlers={{
              tileerror: () => setTileError(true),
              tileload: () => setTileError(false),
            }}
          />
          <MapInteractionBridge
            selectedId={selectedId}
            focusCenter={focusCenter}
            focusZoom={focusZoom}
            isPickingLocation={isPickingLocation}
            onMapClick={onMapClick}
          />
          <MapControls
            focusCenter={focusCenter}
            focusZoom={focusZoom}
            allPoints={allPoints}
            hasActiveTarget={Boolean(selectedLoc || hasValidDraft)}
          />

          {validLocations.map((loc) => {
            const isSelected = loc.id === selectedId;
            const lat = isSelected && hasValidDraft ? draftCenter!.lat : loc.latitude;
            const lng = isSelected && hasValidDraft ? draftCenter!.lng : loc.longitude;
            const radius = safeRadiusMeters(isSelected ? draftRadius : loc.radius_meters);
            const icon = isSelected ? selectedIcon : loc.is_active ? defaultIcon : inactiveIcon;

            return (
              <div key={loc.id}>
                <Circle
                  center={[lat, lng]}
                  radius={radius}
                  interactive={false}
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
                  draggable={isSelected && isPickingLocation}
                  eventHandlers={{
                    click: () => onSelectLocation(loc),
                    dragend: (e) => {
                      const pos = (e.target as L.Marker).getLatLng();
                      onMapClick(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
                    },
                  }}
                >
                  <Popup>
                    <div className="min-w-[170px] flex flex-col gap-1">
                      <span className="font-semibold text-xs text-slate-900">{loc.name}</span>
                      <span className="text-[11px] text-slate-600">{loc.region?.name ?? '-'}</span>
                      <span className="font-mono text-[11px] text-slate-700">
                        Radius: {radius}m
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {lat.toFixed(6)}, {lng.toFixed(6)}
                      </span>
                    </div>
                  </Popup>
                </Marker>
              </div>
            );
          })}

          {!selectedId && hasValidDraft && (
            <>
              <Circle
                center={[draftCenter!.lat, draftCenter!.lng]}
                radius={safeRadiusMeters(draftRadius)}
                interactive={false}
                pathOptions={{
                  color: '#B87A14',
                  fillColor: '#B87A14',
                  fillOpacity: 0.16,
                  weight: 2,
                }}
              />
              <Marker
                position={[draftCenter!.lat, draftCenter!.lng]}
                icon={draftIcon}
                draggable={isPickingLocation}
                eventHandlers={{
                  dragend: (e) => {
                    const pos = (e.target as L.Marker).getLatLng();
                    onMapClick(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
                  },
                }}
              >
                <Popup>
                  <div className="min-w-[150px] flex flex-col gap-0.5">
                    <span className="font-semibold text-xs text-slate-900">Titik Satker Baru</span>
                    <span className="font-mono text-[11px] text-slate-700">
                      Radius: {safeRadiusMeters(draftRadius)}m
                    </span>
                  </div>
                </Popup>
              </Marker>
            </>
          )}
        </MapContainer>
      ) : (
        <div className="w-full h-full min-h-[460px] bg-surface-muted animate-pulse" />
      )}

      {/* Top-left offline warning (stacked below coordinate pill from parent) */}
      {tileError && (
        <div className="pointer-events-none absolute top-12 left-3 right-3 z-[400] flex flex-col items-start">
          <div
            role="status"
            className="inline-flex px-3 py-1.5 rounded bg-warning-bg/95 border border-warning/30 text-on-warning-bg font-label text-label-sm shadow-sm"
          >
            Peta dasar tidak dapat dimuat (offline atau gangguan jaringan)
          </div>
        </div>
      )}

      {/* Bottom-right Legend + InfoTooltip hint — clear of top-left coordinates and bottom-left controls */}
      <div
        className="pointer-events-auto absolute bottom-3 right-3 z-[400] flex flex-wrap items-center justify-end gap-x-3 gap-y-1 max-w-[calc(100%-4.5rem)] px-3 py-1.5 rounded-full bg-surface-card/95 border border-border shadow-sm text-[11px] font-label text-on-surface-muted"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-accent border border-white shadow-sm shrink-0" />
          Terpilih
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-primary border border-white shadow-sm shrink-0" />
          Aktif
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-warning border border-white shadow-sm shrink-0" />
          Baru
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-outline border border-white shadow-sm opacity-75 shrink-0" />
          Nonaktif
        </span>
        {isPickingLocation && (
          <InfoTooltip
            text="Klik peta atau geser pin aktif untuk menetapkan titik koordinat geofence."
            label="Cara menentukan titik geofence"
            align="right"
            className="pl-1 border-l border-border"
          />
        )}
      </div>
    </div>
  );
}
