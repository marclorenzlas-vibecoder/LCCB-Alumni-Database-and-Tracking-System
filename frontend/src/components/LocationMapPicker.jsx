import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Default center: Bacolod City (LCCB)
const DEFAULT_CENTER = [10.6765, 122.9509];

const createPinIcon = () =>
  L.divIcon({
    className: 'custom-location-pin',
    html: `
      <div style="position: relative; width: 34px; height: 44px; filter: drop-shadow(0 4px 6px rgba(0,0,0,0.35));">
        <svg viewBox="0 0 34 44" width="34" height="44" xmlns="http://www.w3.org/2000/svg">
          <path d="M17 0C7.6 0 0 7.6 0 17c0 11.9 15.1 25.8 15.8 26.4a1.8 1.8 0 0 0 2.4 0C18.9 42.8 34 28.9 34 17 34 7.6 26.4 0 17 0z" fill="#ea4335"/>
          <circle cx="17" cy="16.5" r="6.5" fill="#ffffff"/>
        </svg>
      </div>
    `,
    iconSize: [34, 44],
    iconAnchor: [17, 44],
  });

const formatCleanAddress = (data) => {
  if (!data) return '';
  const addr = data.address || {};
  const parts = [
    addr.road || addr.neighbourhood || addr.suburb || addr.village,
    addr.city || addr.town || addr.municipality || addr.county,
    addr.state || addr.region,
    addr.country,
  ].filter(Boolean);
  const deduped = [];
  for (const part of parts) {
    if (!deduped.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      deduped.push(part);
    }
  }
  return deduped.join(', ') || data.display_name || '';
};

const LocationMapPicker = ({
  locationText = '',
  lat = null,
  lng = null,
  onSelectLocation,
  disabled = false,
  readOnly = false,
  locationInputValue = '',
  onLocationInputChange,
  locationInputPlaceholder = 'e.g., Manila, Philippines',
  locationInputClassName = '',
}) => {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const tileLayerRef = useRef(null);
  const initialGeocodedTextRef = useRef('');

  const [mapStyle, setMapStyle] = useState('street'); // 'street' | 'satellite'
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isReverseGeocoding, setIsReverseGeocoding] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [resolvedCoords, setResolvedCoords] = useState(() =>
    Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && lat !== null && lng !== null
      ? { lat: Number(lat), lng: Number(lng) }
      : null
  );

  const reverseGeocodeAndUpdate = async (nextLat, nextLng) => {
    setResolvedCoords({ lat: nextLat, lng: nextLng });
    setIsReverseGeocoding(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(nextLat)}&lon=${encodeURIComponent(nextLng)}&zoom=16&addressdetails=1`,
        { headers: { 'Accept-Language': 'en' } }
      );
      if (res.ok) {
        const data = await res.json();
        const formatted = formatCleanAddress(data) || `${nextLat.toFixed(5)}, ${nextLng.toFixed(5)}`;
        onSelectLocation?.({ address: formatted, lat: nextLat, lng: nextLng });
        return;
      }
    } catch {
      // Fallback to coordinates if reverse-geocoding is unreachable
    } finally {
      setIsReverseGeocoding(false);
    }
    onSelectLocation?.({
      address: `${nextLat.toFixed(5)}, ${nextLng.toFixed(5)}`,
      lat: nextLat,
      lng: nextLng,
    });
  };

  const placeOrMoveMarker = (nextLat, nextLng, zoom = 15) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const latLng = [nextLat, nextLng];
    if (!markerRef.current) {
      const marker = L.marker(latLng, {
        icon: createPinIcon(),
        draggable: !readOnly && !disabled,
      }).addTo(map);
      if (!readOnly && !disabled) {
        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          reverseGeocodeAndUpdate(pos.lat, pos.lng);
        });
      }
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng(latLng);
    }
    map.setView(latLng, zoom, { animate: true });
  };

  // Initialize Leaflet map
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return undefined;

    const hasCoords =
      lat !== null && lng !== null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
    const startCenter = hasCoords ? [Number(lat), Number(lng)] : DEFAULT_CENTER;
    const startZoom = hasCoords ? 15 : 12;

    const map = L.map(container, {
      center: startCenter,
      zoom: startZoom,
      zoomControl: false,
      scrollWheelZoom: !readOnly,
    });

    const streetLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
      }
    ).addTo(map);

    tileLayerRef.current = streetLayer;
    mapInstanceRef.current = map;

    if (hasCoords) {
      placeOrMoveMarker(Number(lat), Number(lng), 15);
    }

    if (!readOnly && !disabled) {
      map.on('click', (event) => {
        const { lat: clickedLat, lng: clickedLng } = event.latlng;
        placeOrMoveMarker(clickedLat, clickedLng, Math.max(map.getZoom(), 15));
        reverseGeocodeAndUpdate(clickedLat, clickedLng);
      });
    }

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => map.invalidateSize())
        : null;
    if (resizeObserver) resizeObserver.observe(container);
    setTimeout(() => map.invalidateSize(), 120);

    return () => {
      if (resizeObserver) resizeObserver.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
      tileLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, disabled]);

  // Switch between Street and Satellite tiles
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const nextLayer =
      mapStyle === 'satellite'
        ? L.layerGroup([
            L.tileLayer(
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
              {
                attribution: 'Tiles &copy; Esri',
                maxZoom: 19,
              }
            ),
            L.tileLayer(
              'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
              {
                maxZoom: 19,
              }
            ),
          ])
        : L.tileLayer(
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
            {
              attribution: 'Tiles &copy; Esri',
              maxZoom: 19,
            }
          );
    nextLayer.addTo(map);
    tileLayerRef.current = nextLayer;
  }, [mapStyle]);

  // Sync external lat/lng updates or forward-geocode existing text once if coords missing
  useEffect(() => {
    const hasCoords =
      lat !== null && lng !== null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
    if (hasCoords) {
      setResolvedCoords({ lat: Number(lat), lng: Number(lng) });
      placeOrMoveMarker(Number(lat), Number(lng), 15);
      return;
    }

    const trimmed = String(locationText || '').trim();
    if (!trimmed || initialGeocodedTextRef.current === trimmed) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      initialGeocodedTextRef.current = trimmed;
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(trimmed)}`,
          { headers: { 'Accept-Language': 'en' } }
        );
        if (!res.ok || cancelled) return;
        const items = await res.json();
        if (!cancelled && Array.isArray(items) && items.length > 0) {
          const foundLat = Number(items[0].lat);
          const foundLng = Number(items[0].lon);
          if (Number.isFinite(foundLat) && Number.isFinite(foundLng)) {
            setResolvedCoords({ lat: foundLat, lng: foundLng });
            placeOrMoveMarker(foundLat, foundLng, 14);
          }
        }
      } catch {
        // Ignore forward-geocode network failure
      }
    }, 700);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, locationText]);

  const handleSearchPlaces = async (e) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setIsSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&q=${encodeURIComponent(q)}`,
        { headers: { 'Accept-Language': 'en' } }
      );
      if (res.ok) {
        const data = await res.json();
        setSearchResults(Array.isArray(data) ? data : []);
      }
    } catch {
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleChooseSearchResult = (item) => {
    const nextLat = Number(item.lat);
    const nextLng = Number(item.lon);
    if (!Number.isFinite(nextLat) || !Number.isFinite(nextLng)) return;
    const formatted = formatCleanAddress(item) || item.display_name;
    setSearchResults([]);
    setSearchQuery('');
    setResolvedCoords({ lat: nextLat, lng: nextLng });
    placeOrMoveMarker(nextLat, nextLng, 16);
    onSelectLocation?.({ address: formatted, lat: nextLat, lng: nextLng });
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) return;
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setIsLocating(false);
        const nextLat = position.coords.latitude;
        const nextLng = position.coords.longitude;
        placeOrMoveMarker(nextLat, nextLng, 16);
        reverseGeocodeAndUpdate(nextLat, nextLng);
      },
      () => {
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Keep Leaflet sized correctly + Esc to exit + lock page scroll while fullscreen
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (map) {
      setTimeout(() => map.invalidateSize(), 60);
      setTimeout(() => map.invalidateSize(), 250);
    }
    if (!isFullscreen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setIsFullscreen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isFullscreen]);

  const showControls = !readOnly && !disabled;

  const mapPanel = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[3000] flex flex-col bg-white p-3 sm:p-4'
          : 'relative isolate z-0'
      }
    >
      <div
        className={`relative overflow-hidden rounded-xl border border-slate-300 shadow-sm ${
          isFullscreen ? 'flex-1' : ''
        }`}
        style={isFullscreen ? { minHeight: 0 } : undefined}
      >
        <div
          ref={mapContainerRef}
          style={{
            height: isFullscreen ? '100%' : readOnly ? '210px' : '340px',
            width: '100%',
          }}
          className="z-0"
        />

        {/* Map / Satellite toggle */}
        <div className="absolute left-3 top-3 z-[500] inline-flex overflow-hidden rounded-lg border border-slate-200 bg-white/95 shadow-md backdrop-blur">
          <button
            type="button"
            onClick={() => setMapStyle('street')}
            className={`px-2.5 py-1 text-xs font-semibold transition ${
              mapStyle === 'street' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Map
          </button>
          <button
            type="button"
            onClick={() => setMapStyle('satellite')}
            className={`px-2.5 py-1 text-xs font-semibold transition ${
              mapStyle === 'satellite' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Satellite
          </button>
        </div>

        {/* Fullscreen toggle */}
        <button
          type="button"
          onClick={() => setIsFullscreen((prev) => !prev)}
          className="absolute right-3 top-3 z-[500] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-md backdrop-blur transition hover:bg-slate-100"
          title={isFullscreen ? 'Exit full screen (Esc)' : 'View full screen'}
        >
          {isFullscreen ? (
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 9V4m0 5H4m5 0L3 3m12 6V4m0 5h5m-5 0l6-6M9 15v5m0-5H4m5 0l-6 6m12-6v5m0-5h5m-5 0l6 6" />
            </svg>
          ) : (
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
            </svg>
          )}
          {isFullscreen ? 'Exit' : 'Full screen'}
        </button>

        {showControls && isFullscreen && (
          <div className="absolute bottom-3 left-1/2 z-[500] -translate-x-1/2 rounded-full bg-slate-900/80 px-3.5 py-1.5 text-[11px] font-medium text-white shadow-lg">
            Click the map or drag the pin to set your location
          </div>
        )}
      </div>

      {!readOnly && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <span>
            {isReverseGeocoding
              ? 'Resolving pinned address...'
              : showControls
              ? 'Click anywhere on the map or drag the red pin to pinpoint your exact location.'
              : ''}
          </span>
          {resolvedCoords && (
            <span className="font-mono text-[10px] text-slate-500">
              {resolvedCoords.lat.toFixed(5)}, {resolvedCoords.lng.toFixed(5)}
            </span>
          )}
        </div>
      )}
    </div>
  );

  // Read-only preview: just the map
  if (readOnly) {
    return <div className="mt-3">{mapPanel}</div>;
  }

  return (
    <div className="mt-1 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      {/* LEFT: location input + place search */}
      <div className="space-y-3">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            Location
          </label>
          <input
            type="text"
            value={locationInputValue}
            onChange={(e) => onLocationInputChange?.(e.target.value)}
            placeholder={locationInputPlaceholder}
            disabled={disabled}
            className={
              locationInputClassName ||
              'w-full px-4 py-3 rounded-lg border border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200 transition-colors disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed'
            }
          />
        </div>

        {showControls && (
          <div className="relative">
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Search places
            </label>
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSearchPlaces();
                  }
                }}
                placeholder="Search a place, street, or city..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              <svg
                className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>

            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={handleSearchPlaces}
                disabled={isSearching || !searchQuery.trim()}
                className="flex-1 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {isSearching ? 'Searching...' : 'Find'}
              </button>
              <button
                type="button"
                onClick={handleUseCurrentLocation}
                disabled={isLocating}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                title="Pinpoint my current GPS location"
              >
                <svg className="h-3.5 w-3.5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0013 3.06V1h-2v2.06A8.994 8.994 0 003.06 11H1v2h2.06A8.994 8.994 0 0011 20.94V23h2v-2.06A8.994 8.994 0 0020.94 13H23v-2h-2.06z" />
                </svg>
                {isLocating ? 'Locating...' : 'My Location'}
              </button>
            </div>

            {searchResults.length > 0 && (
              <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm divide-y divide-slate-100">
                {searchResults.map((item) => (
                  <button
                    key={item.place_id}
                    type="button"
                    onClick={() => handleChooseSearchResult(item)}
                    className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left text-xs text-slate-700 transition hover:bg-blue-50"
                  >
                    <svg className="mt-0.5 h-4 w-4 shrink-0 text-red-500" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
                    </svg>
                    <span className="line-clamp-2">{item.display_name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* RIGHT: map */}
      <div>{mapPanel}</div>
    </div>
  );
};

export default LocationMapPicker;
