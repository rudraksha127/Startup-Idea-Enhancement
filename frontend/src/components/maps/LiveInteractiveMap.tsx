"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Crosshair, ExternalLink, Eye, Globe, Layers, Minus, Phone, Plus, RotateCcw, Search, Star, X } from "lucide-react";

export interface MapBusinessPin {
  id: string;
  name: string;
  category: string;
  rating: number | null;
  reviewCount?: number | null;
  address: string;
  phone?: string | null;
  website?: string | null;
  source?: string;
  alreadyLead?: boolean;
  leadId?: string | null;
  opportunityScore: number;
  pinColor?: string;
  location?: { lat: number; lng: number } | null;
}

interface LiveInteractiveMapProps {
  businesses: MapBusinessPin[];
  selectedBusiness: MapBusinessPin | null;
  city: string;
  mapMode: "map" | "satellite";
  onMapModeChange: (mode: "map" | "satellite") => void;
  searchInArea: boolean;
  onToggleSearchInArea: () => void;
  onSelectBusiness: (bizId: string) => void;
  onClearSelection?: () => void;
  onDrawAreaClick: () => void;
  onSearchHere?: () => void;
  onAddLead?: (biz: MapBusinessPin) => void;
  onViewDetails?: (biz: MapBusinessPin) => void;
  addingLeadId?: string | null;
  preferOsm?: boolean;
  theme?: "dark" | "light";
  className?: string;
}

const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  indore: { lat: 22.7196, lng: 75.8577 },
  "new delhi": { lat: 28.6139, lng: 77.209 },
  delhi: { lat: 28.6139, lng: 77.209 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  pune: { lat: 18.5204, lng: 73.8567 },
  bhopal: { lat: 23.2599, lng: 77.4126 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  ahmedabad: { lat: 23.0225, lng: 72.5714 },
};

const CATEGORY_PIN_COLOR: Record<string, string> = {
  "Gyms & Fitness": "#10B981",
  Gym: "#10B981",
  "Food & Hospitality": "#F97316",
  Restaurant: "#EF4444",
  Cafe: "#F97316",
  Healthcare: "#3B82F6",
  Clinic: "#3B82F6",
  Hotel: "#3B82F6",
  "Beauty & Personal Care": "#EC4899",
  Salon: "#EC4899",
  "Jewellery & Luxury": "#EAB308",
  "Retail & Electronics": "#6366F1",
  "Real Estate": "#0EA5E9",
  Education: "#8B5CF6",
  "Industrial & B2B": "#64748B",
};

function latLngToWorldPx(lat: number, lng: number, zoom: number) {
  const scale = 256 * Math.pow(2, zoom);
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clamped = Math.min(Math.max(sinLat, -0.9999), 0.9999);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function resolveDefaultCenter(city: string, businesses: MapBusinessPin[], selectedBusiness: MapBusinessPin | null) {
  if (selectedBusiness?.location?.lat && selectedBusiness?.location?.lng) {
    return selectedBusiness.location;
  }
  const withCoords = businesses.filter((b) => b.location?.lat && b.location?.lng);
  if (withCoords.length > 0) {
    const sumLat = withCoords.reduce((acc, b) => acc + (b.location?.lat ?? 0), 0);
    const sumLng = withCoords.reduce((acc, b) => acc + (b.location?.lng ?? 0), 0);
    return { lat: sumLat / withCoords.length, lng: sumLng / withCoords.length };
  }
  const lower = city.toLowerCase();
  const matchedKey = Object.keys(CITY_CENTERS).find((k) => lower.includes(k));
  return matchedKey ? CITY_CENTERS[matchedKey] : CITY_CENTERS.indore;
}

interface MarkerCluster {
  key: string;
  x: number;
  y: number;
  lat: number;
  lng: number;
  items: MapBusinessPin[];
}

export function LiveInteractiveMap({
  businesses,
  selectedBusiness,
  city,
  mapMode,
  onMapModeChange,
  searchInArea,
  onToggleSearchInArea,
  onSelectBusiness,
  onClearSelection,
  onDrawAreaClick,
  onSearchHere,
  onAddLead,
  onViewDetails,
  addingLeadId,
  preferOsm = false,
  theme = "light",
  className = "",
}: LiveInteractiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const googleMapContainerRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const googleMapInstanceRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const googleMarkersRef = useRef<any[]>([]);

  const browserKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY || "";
  const hasGoogleBrowserKey = Boolean(!preferOsm && browserKey && browserKey.length > 10 && !browserKey.includes("placeholder"));

  const [googleReady, setGoogleReady] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const [zoom, setZoom] = useState(13);
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);
  const [center, setCenter] = useState(() => resolveDefaultCenter(city, businesses, selectedBusiness));
  const [viewportSize, setViewportSize] = useState({ width: 640, height: 690 });
  const dragStateRef = useRef<{ active: boolean; startX: number; startY: number; origCenter: { lat: number; lng: number } }>({
    active: false,
    startX: 0,
    startY: 0,
    origCenter: center,
  });

  const visibleBusinesses = useMemo(() => {
    if (showSelectedOnly && selectedBusiness) return [selectedBusiness];
    return businesses;
  }, [businesses, showSelectedOnly, selectedBusiness]);

  useEffect(() => {
    setCenter(resolveDefaultCenter(city, businesses, selectedBusiness));
  }, [city, selectedBusiness?.id, businesses.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!hasGoogleBrowserKey || googleFailed || typeof window === "undefined") return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const win = window as any;
    win.gm_authFailure = () => {
      setGoogleFailed(true);
      setGoogleReady(false);
    };
    if (win.google?.maps) {
      setGoogleReady(true);
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>('script[data-agencyos-gmaps="true"]');
    if (existing) {
      existing.addEventListener("load", () => setGoogleReady(true));
      return;
    }
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(browserKey)}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.dataset.agencyosGmaps = "true";
    script.onload = () => setGoogleReady(true);
    script.onerror = () => {
      setGoogleFailed(true);
      setGoogleReady(false);
    };
    document.head.appendChild(script);
  }, [hasGoogleBrowserKey, googleFailed, browserKey]);

  useEffect(() => {
    if (!googleReady || googleFailed || !googleMapContainerRef.current || typeof window === "undefined") return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gmaps = (window as any).google?.maps;
    if (!gmaps) return;

    if (!googleMapInstanceRef.current) {
      googleMapInstanceRef.current = new gmaps.Map(googleMapContainerRef.current, {
        center,
        zoom,
        mapTypeId: mapMode === "satellite" ? "hybrid" : "roadmap",
        disableDefaultUI: true,
        gestureHandling: "greedy",
      });
    } else {
      googleMapInstanceRef.current.panTo(center);
      googleMapInstanceRef.current.setZoom(zoom);
      googleMapInstanceRef.current.setMapTypeId(mapMode === "satellite" ? "hybrid" : "roadmap");
    }

    const errCheckTimer = setTimeout(() => {
      if (googleMapContainerRef.current?.querySelector(".gm-err-container")) {
        setGoogleFailed(true);
        setGoogleReady(false);
      }
    }, 1200);

    googleMarkersRef.current.forEach((m) => m.setMap(null));
    googleMarkersRef.current = visibleBusinesses
      .filter((b) => b.location?.lat && b.location?.lng)
      .map((biz) => {
        const marker = new gmaps.Marker({
          position: biz.location,
          map: googleMapInstanceRef.current,
          title: `${biz.name} (${biz.category})`,
        });
        marker.addListener("click", () => onSelectBusiness(biz.id));
        return marker;
      });

    return () => clearTimeout(errCheckTimer);
  }, [googleReady, googleFailed, center, zoom, mapMode, visibleBusinesses, onSelectBusiness]);

  const { centerWorld, tiles } = useMemo(() => {
    const cw = latLngToWorldPx(center.lat, center.lng, zoom);
    const halfW = viewportSize.width / 2;
    const halfH = viewportSize.height / 2;
    const minTileX = Math.floor((cw.x - halfW) / 256);
    const maxTileX = Math.floor((cw.x + halfW) / 256);
    const minTileY = Math.floor((cw.y - halfH) / 256);
    const maxTileY = Math.floor((cw.y + halfH) / 256);
    const numTiles = Math.pow(2, zoom);

    const tileList: Array<{ key: string; left: number; top: number; url: string }> = [];
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (ty < 0 || ty >= numTiles) continue;
        const wrappedX = ((tx % numTiles) + numTiles) % numTiles;
        const left = tx * 256 - (cw.x - halfW);
        const top = ty * 256 - (cw.y - halfH);
        const url =
          mapMode === "satellite"
            ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${wrappedX}`
            : `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`;
        tileList.push({ key: `${zoom}-${tx}-${ty}`, left, top, url });
      }
    }
    return { centerWorld: cw, tiles: tileList };
  }, [center.lat, center.lng, zoom, viewportSize.width, viewportSize.height, mapMode]);

  // Grid-based clustering for responsive rendering of 50-100+ pins; never hides the selected pin.
  const clusters = useMemo(() => {
    const cellSize = zoom >= 15 ? 18 : zoom >= 13 ? 34 : 52;
    const buckets = new Map<string, MarkerCluster>();

    for (const biz of visibleBusinesses) {
      if (!biz.location?.lat || !biz.location?.lng) continue;
      const pt = latLngToWorldPx(biz.location.lat, biz.location.lng, zoom);
      const left = viewportSize.width / 2 + (pt.x - centerWorld.x);
      const top = viewportSize.height / 2 + (pt.y - centerWorld.y);
      if (left < -40 || left > viewportSize.width + 40 || top < -40 || top > viewportSize.height + 40) continue;

      const isSelected = selectedBusiness?.id === biz.id;
      const key = isSelected || visibleBusinesses.length <= 15 ? `pin-${biz.id}` : `${Math.floor(left / cellSize)}:${Math.floor(top / cellSize)}`;
      const cur = buckets.get(key);
      if (!cur) {
        buckets.set(key, { key, x: left, y: top, lat: biz.location.lat, lng: biz.location.lng, items: [biz] });
      } else {
        cur.items.push(biz);
        cur.x = (cur.x * (cur.items.length - 1) + left) / cur.items.length;
        cur.y = (cur.y * (cur.items.length - 1) + top) / cur.items.length;
        cur.lat = (cur.lat * (cur.items.length - 1) + biz.location.lat) / cur.items.length;
        cur.lng = (cur.lng * (cur.items.length - 1) + biz.location.lng) / cur.items.length;
      }
    }
    return Array.from(buckets.values());
  }, [visibleBusinesses, selectedBusiness?.id, zoom, viewportSize.width, viewportSize.height, centerWorld.x, centerWorld.y]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (googleReady) return;
    dragStateRef.current = { active: true, startX: e.clientX, startY: e.clientY, origCenter: center };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (googleReady || !dragStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    const scale = 256 * Math.pow(2, zoom);
    const origWorld = latLngToWorldPx(dragStateRef.current.origCenter.lat, dragStateRef.current.origCenter.lng, zoom);
    const newX = origWorld.x - dx;
    const newY = origWorld.y - dy;
    const lng = (newX / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * newY) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    setCenter({ lat: Math.max(-85, Math.min(85, lat)), lng: ((lng + 540) % 360) - 180 });
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  const resetMap = () => {
    setShowSelectedOnly(false);
    setZoom(13);
    setCenter(resolveDefaultCenter(city, businesses, null));
    onClearSelection?.();
  };

  const isDark = theme === "dark";
  const pillSurface = isDark
    ? "bg-[#11171A]/90 text-gray-100 border-[#263238] hover:bg-[#192226]"
    : "bg-white/95 text-gray-800 border-gray-200/90 hover:bg-white";

  return (
    <div
      ref={containerRef}
      className={`relative flex flex-col overflow-hidden rounded-xl border ${
        isDark ? "bg-[#0D1418] border-[#223038]" : "bg-white border-[#E7E7E2]"
      } shadow-xs h-[690px] ${className}`}
    >
      {/* Top Left Mode & Reset Controls */}
      <div className="absolute top-3 left-3 z-30 flex items-center gap-1.5">
        <div className={`flex items-center gap-1 p-0.5 rounded-lg border shadow-md backdrop-blur ${isDark ? "bg-[#11171A]/90 border-[#263238]" : "bg-white/95 border-gray-200/90"}`}>
          <button
            type="button"
            onClick={() => onMapModeChange("map")}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              mapMode === "map"
                ? isDark
                  ? "bg-[#0da66c] text-white"
                  : "bg-[#171918] text-white shadow-xs"
                : isDark
                  ? "text-gray-300 hover:text-white"
                  : "text-gray-600 hover:text-black"
            }`}
          >
            Map
          </button>
          <button
            type="button"
            onClick={() => onMapModeChange("satellite")}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              mapMode === "satellite"
                ? isDark
                  ? "bg-[#0da66c] text-white"
                  : "bg-[#171918] text-white shadow-xs"
                : isDark
                  ? "text-gray-300 hover:text-white"
                  : "text-gray-600 hover:text-black"
            }`}
          >
            Satellite
          </button>
        </div>

        <button
          type="button"
          onClick={resetMap}
          className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border shadow-md backdrop-blur inline-flex items-center gap-1 ${pillSurface}`}
          title="Reset map view"
        >
          <RotateCcw size={12} /> Reset
        </button>
      </div>

      {/* Top Right Map Toolbar */}
      <div className="absolute top-3 right-3 z-30 flex flex-wrap items-center justify-end gap-2">
        {onSearchHere && (
          <button
            type="button"
            onClick={onSearchHere}
            className={`h-7 px-3 rounded-lg text-xs font-semibold border shadow-md backdrop-blur inline-flex items-center gap-1.5 ${pillSurface}`}
          >
            <Search size={12} /> Search Here
          </button>
        )}

        <button
          type="button"
          onClick={onToggleSearchInArea}
          className={`h-7 px-3 rounded-lg text-xs font-medium border shadow-md backdrop-blur inline-flex items-center gap-1.5 ${pillSurface}`}
        >
          <input type="checkbox" checked={searchInArea} readOnly className="w-3.5 h-3.5 rounded text-emerald-600 focus:ring-0 cursor-pointer" />
          <span>Search in this area</span>
        </button>

        {selectedBusiness && (
          <button
            type="button"
            onClick={() => setShowSelectedOnly((v) => !v)}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border shadow-md backdrop-blur inline-flex items-center gap-1 ${
              showSelectedOnly ? "bg-[#0da66c] text-white border-[#0da66c]" : pillSurface
            }`}
          >
            {showSelectedOnly ? "Show all" : "Selected only"}
          </button>
        )}

        <button
          type="button"
          onClick={onDrawAreaClick}
          className={`h-7 px-3 rounded-lg text-xs font-medium border shadow-md backdrop-blur inline-flex items-center gap-1.5 ${pillSurface}`}
        >
          <Layers size={13} />
          <span>Draw Area</span>
        </button>
      </div>

      {/* Google Maps Native Canvas */}
      {hasGoogleBrowserKey && !googleFailed && <div ref={googleMapContainerRef} className="absolute inset-0 w-full h-full z-10" />}

      {/* Dynamic Live Slippy Map Tiles (OSM / Esri Satellite) */}
      {(!googleReady || googleFailed) && (
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className={`flex-1 relative overflow-hidden cursor-grab active:cursor-grabbing select-none ${
            isDark ? "bg-[#0B131B]" : "bg-[#E5E3DF]"
          }`}
          data-testid="live-slippy-map"
        >
          <div
            className="absolute inset-0 pointer-events-none"
            style={
              isDark && mapMode === "map"
                ? { filter: "invert(92%) hue-rotate(180deg) brightness(86%) contrast(92%) saturate(75%)" }
                : undefined
            }
          >
            {tiles.map((t) => (
              <img
                key={t.key}
                src={t.url}
                alt=""
                draggable={false}
                style={{
                  position: "absolute",
                  left: `${t.left}px`,
                  top: `${t.top}px`,
                  width: "256px",
                  height: "256px",
                  pointerEvents: "none",
                }}
              />
            ))}
          </div>

          {/* Clustered & Individual Business Pins */}
          {clusters.map((cluster) => {
            if (cluster.items.length > 1) {
              return (
                <button
                  key={cluster.key}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCenter({ lat: cluster.lat, lng: cluster.lng });
                    setZoom((z) => Math.min(17, z + 2));
                  }}
                  style={{ left: `${cluster.x}px`, top: `${cluster.y}px` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#0da66c] text-white text-xs font-bold border-2 border-white shadow-xl flex items-center justify-center hover:scale-110 transition-transform"
                  title={`${cluster.items.length} businesses in this area — click to zoom`}
                >
                  {cluster.items.length}
                </button>
              );
            }

            const biz = cluster.items[0];
            const isSelected = selectedBusiness?.id === biz.id;
            const color = biz.pinColor || CATEGORY_PIN_COLOR[biz.category] || "#10B981";

            return (
              <button
                key={biz.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectBusiness(biz.id);
                }}
                style={{ left: `${cluster.x}px`, top: `${cluster.y}px` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 group focus:outline-none ${
                  isSelected ? "scale-115 z-30" : "hover:scale-110"
                }`}
                title={`${biz.name}${biz.rating ? ` (${biz.rating.toFixed(1)}★)` : ""}`}
              >
                {isDark ? (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shadow-lg transition-all whitespace-nowrap max-w-[150px] truncate ${
                      isSelected
                        ? "bg-[#0da66c] text-white border-white ring-2 ring-emerald-400/50"
                        : "bg-[#0F171A]/95 text-white border-white/25 hover:border-white"
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                    {biz.rating !== null ? (
                      <span className="inline-flex items-center gap-0.5 text-amber-300 shrink-0">
                        ★ {biz.rating.toFixed(1)}
                      </span>
                    ) : (
                      <span className="text-emerald-300 shrink-0">{biz.opportunityScore}</span>
                    )}
                    <span className="truncate">{biz.name}</span>
                  </span>
                ) : (
                  <span className="flex flex-col items-center">
                    <span
                      className="flex items-center justify-center w-6 h-6 rounded-full border-2 border-white shadow-lg transition-transform"
                      style={{ backgroundColor: color }}
                    >
                      <span className="w-2 h-2 rounded-full bg-white" />
                    </span>
                    {isSelected && (
                      <span className="mt-1 whitespace-nowrap px-2 py-0.5 rounded bg-[#171918] text-white text-[10px] font-bold shadow-md">
                        {biz.name}
                      </span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Business Floating Info Popup */}
      {selectedBusiness && (onAddLead || onViewDetails) && (
        <div
          className={`absolute bottom-12 left-3 z-30 w-80 max-w-[calc(100%-4rem)] rounded-xl border p-3.5 shadow-2xl backdrop-blur ${
            isDark ? "bg-[#11181C]/95 border-[#27363E] text-white" : "bg-white/95 border-gray-200 text-[#101413]"
          }`}
          role="region"
          aria-label="Selected business popup"
        >
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold truncate">{selectedBusiness.name}</p>
              <p className={`text-[11px] truncate ${isDark ? "text-gray-400" : "text-gray-500"}`}>
                {selectedBusiness.category}
                {selectedBusiness.source ? ` · ${selectedBusiness.source}` : ""}
              </p>
            </div>
            {selectedBusiness.rating !== null && (
              <span className="text-[11px] font-semibold inline-flex items-center gap-0.5 text-amber-400 shrink-0">
                <Star size={11} className="fill-amber-400" /> {selectedBusiness.rating.toFixed(1)}
                {selectedBusiness.reviewCount ? ` (${selectedBusiness.reviewCount})` : ""}
              </span>
            )}
            {onClearSelection && (
              <button
                type="button"
                onClick={onClearSelection}
                aria-label="Close popup"
                className={`p-0.5 rounded ${isDark ? "text-gray-400 hover:text-white" : "text-gray-400 hover:text-gray-700"}`}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {selectedBusiness.address && (
            <p className={`text-[11px] mt-1.5 line-clamp-2 ${isDark ? "text-gray-300" : "text-gray-600"}`}>{selectedBusiness.address}</p>
          )}
          <div className={`flex flex-wrap gap-3 mt-1.5 text-[11px] ${isDark ? "text-gray-300" : "text-gray-600"}`}>
            <span className="inline-flex items-center gap-1">
              <Phone size={11} /> {selectedBusiness.phone ?? "Unavailable"}
            </span>
            <span className="inline-flex items-center gap-1 truncate max-w-[140px]">
              <Globe size={11} /> {selectedBusiness.website ? selectedBusiness.website.replace(/^https?:\/\/(www\.)?/, "") : "No website"}
            </span>
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            {onViewDetails && (
              <button
                type="button"
                onClick={() => onViewDetails(selectedBusiness)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                  isDark ? "bg-white/10 hover:bg-white/20 text-white" : "bg-gray-100 hover:bg-gray-200 text-[#101413]"
                }`}
              >
                <Eye size={12} /> View profile
              </button>
            )}
            {selectedBusiness.alreadyLead ? (
              <a
                href={selectedBusiness.leadId ? `/leads/${selectedBusiness.leadId}` : "/leads"}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1"
              >
                <CheckCircle2 size={12} /> In CRM <ExternalLink size={10} />
              </a>
            ) : (
              onAddLead && (
                <button
                  type="button"
                  onClick={() => onAddLead(selectedBusiness)}
                  disabled={addingLeadId === selectedBusiness.id}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#0da66c] hover:bg-[#0b8f5d] text-white inline-flex items-center gap-1 disabled:opacity-60"
                >
                  <Plus size={12} /> {addingLeadId === selectedBusiness.id ? "Saving..." : "Add to CRM"}
                </button>
              )
            )}
          </div>
        </div>
      )}

      {/* Zoom Controls */}
      <div
        className={`absolute bottom-11 right-3 z-30 flex flex-col border rounded-lg shadow-md overflow-hidden ${
          isDark ? "bg-[#11171A]/95 border-[#263238]" : "bg-white/95 border-gray-200"
        }`}
      >
        <button
          type="button"
          onClick={() => setCenter(resolveDefaultCenter(city, businesses, selectedBusiness))}
          className={`w-8 h-8 flex items-center justify-center border-b ${
            isDark ? "text-gray-300 hover:bg-white/10 border-[#263238]" : "text-gray-600 hover:bg-gray-100 border-gray-100"
          }`}
          title="Recenter Map"
        >
          <Crosshair size={14} />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(18, z + 1))}
          className={`w-8 h-8 flex items-center justify-center border-b ${
            isDark ? "text-gray-200 hover:bg-white/10 border-[#263238]" : "text-gray-700 hover:bg-gray-100 border-gray-100"
          }`}
          title="Zoom In"
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(4, z - 1))}
          className={`w-8 h-8 flex items-center justify-center ${
            isDark ? "text-gray-200 hover:bg-white/10" : "text-gray-700 hover:bg-gray-100"
          }`}
          title="Zoom Out"
        >
          <Minus size={14} />
        </button>
      </div>

      {/* Category Legend & Attribution Footer */}
      <div
        className={`h-9 border-t px-3 flex items-center justify-between text-[10px] z-30 shrink-0 ${
          isDark ? "bg-[#0F1519] border-[#223038] text-gray-400" : "bg-white border-gray-100 text-gray-500"
        }`}
      >
        <div className="flex items-center gap-2.5 overflow-x-auto scrollbar-none">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#10B981]" /> Gyms
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#F97316]" /> Food/Cafe
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#3B82F6]" /> Healthcare
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#EC4899]" /> Beauty
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#EAB308]" /> Jewellery
          </span>
        </div>

        <span className="inline-flex items-center gap-1 font-medium shrink-0">
          <Globe size={11} className="text-emerald-500" />
          {googleReady && !googleFailed
            ? "Live Google Maps SDK"
            : mapMode === "satellite"
              ? "Live Satellite Tiles © Esri"
              : "Live Map Tiles © OpenStreetMap"}
        </span>
      </div>
    </div>
  );
}
