import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import { MapPin, ChevronDown, ChevronUp, Compass, LocateFixed, X } from 'lucide-react';

const DEFAULT_CENTER = [12.9716, 77.5946]; // Bengaluru

export default function NeighborhoodMapPanel({
  artworks = [],
  customerLocation = null,
  isRadiusEnabled = false,
  radiusKm = 15,
  isOpen = false,
  onToggleOpen,
  onSelectMapPoint,
  onClearLocation,
  onQuickView,
  isArtist = false
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const layerGroupRef = useRef(null);
  const onSelectRef = useRef(onSelectMapPoint);
  const onQuickViewRef = useRef(onQuickView);

  useEffect(() => {
    onSelectRef.current = onSelectMapPoint;
    onQuickViewRef.current = onQuickView;
  }, [onSelectMapPoint, onQuickView]);

  const geoArtworks = useMemo(
    () =>
      artworks.filter(
        (art) =>
          typeof art?.roughLat === 'number' &&
          Number.isFinite(art.roughLat) &&
          typeof art?.roughLng === 'number' &&
          Number.isFinite(art.roughLng)
      ),
    [artworks]
  );

  // Initialize Leaflet map only when panel is open
  useEffect(() => {
    if (!isOpen || !mapContainerRef.current) {
      return undefined;
    }

    const initialCenter = customerLocation
      ? [customerLocation.lat, customerLocation.lng]
      : geoArtworks.length > 0
        ? [geoArtworks[0].roughLat, geoArtworks[0].roughLng]
        : DEFAULT_CENTER;

    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: 12,
      zoomControl: true,
      scrollWheelZoom: false
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = layerGroup;

    map.on('click', (e) => {
      if (onSelectRef.current && e?.latlng) {
        onSelectRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    });

    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 80);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
    // Only recreate map when panel opens/closes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Sync markers, radius circle, and bounds whenever data/theme changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layerGroup = layerGroupRef.current;
    if (!isOpen || !map || !layerGroup) return;

    layerGroup.clearLayers();

    const accentHex = isArtist ? '#047857' : '#fbbf24';
    const pinStroke = isArtist ? '#ffffff' : '#020617';
    const boundsPoints = [];

    // Group artworks by rough neighborhood coordinates so overlapping pins stay clickable
    const clusters = new Map();
    for (const art of geoArtworks) {
      const key = `${art.roughLat.toFixed(4)},${art.roughLng.toFixed(4)}`;
      const existing = clusters.get(key);
      if (existing) {
        existing.items.push(art);
      } else {
        clusters.set(key, {
          lat: art.roughLat,
          lng: art.roughLng,
          items: [art]
        });
      }
    }

    for (const cluster of clusters.values()) {
      const count = cluster.items.length;
      const iconHtml = `
        <div style="
          display:flex;align-items:center;justify-content:center;
          width:${count > 1 ? '32px' : '26px'};height:${count > 1 ? '32px' : '26px'};
          border-radius:9999px;
          background:${accentHex};
          color:${isArtist ? '#ffffff' : '#020617'};
          border:2.5px solid ${pinStroke};
          box-shadow:0 6px 16px rgba(2,6,23,0.4);
          font-weight:800;font-size:11px;font-family:system-ui,sans-serif;
        ">${count > 1 ? count : '&#9679;'}</div>
      `;

      const artIcon = L.divIcon({
        className: 'artisan-custom-pin',
        html: iconHtml,
        iconSize: count > 1 ? [32, 32] : [26, 26],
        iconAnchor: count > 1 ? [16, 16] : [13, 13]
      });

      const marker = L.marker([cluster.lat, cluster.lng], { icon: artIcon }).addTo(layerGroup);
      boundsPoints.push([cluster.lat, cluster.lng]);

      // Build XSS-safe DOM popup content
      const popupRoot = document.createElement('div');
      popupRoot.style.fontFamily = 'system-ui, -apple-system, sans-serif';
      popupRoot.style.color = '#0f172a';
      popupRoot.style.maxHeight = '220px';
      popupRoot.style.overflowY = 'auto';

      const header = document.createElement('div');
      header.style.fontSize = '11px';
      header.style.fontWeight = '700';
      header.style.color = '#475569';
      header.style.marginBottom = '6px';
      header.textContent = `${cluster.items[0].location || 'Neighborhood Studio'} (${count})`;
      popupRoot.appendChild(header);

      cluster.items.forEach((art, idx) => {
        const row = document.createElement('div');
        row.style.paddingTop = idx === 0 ? '0' : '8px';
        row.style.marginTop = idx === 0 ? '0' : '8px';
        if (idx > 0) {
          row.style.borderTop = '1px solid #e2e8f0';
        }

        const titleEl = document.createElement('div');
        titleEl.style.fontSize = '12px';
        titleEl.style.fontWeight = '700';
        titleEl.style.color = '#0f172a';
        titleEl.textContent = art.title || 'Untitled Artwork';
        row.appendChild(titleEl);

        const metaEl = document.createElement('div');
        metaEl.style.fontSize = '11px';
        metaEl.style.color = '#475569';
        metaEl.style.marginTop = '2px';
        const distPart =
          typeof art.distanceKm === 'number' && Number.isFinite(art.distanceKm)
            ? ` · ~${art.distanceKm.toFixed(1)} km`
            : '';
        metaEl.textContent = `${art.artist || 'Local Artisan'} · ₹${Number(art.price || 0).toLocaleString('en-IN')}${distPart}`;
        row.appendChild(metaEl);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Quick View';
        btn.style.marginTop = '6px';
        btn.style.padding = '4px 10px';
        btn.style.borderRadius = '8px';
        btn.style.border = 'none';
        btn.style.cursor = 'pointer';
        btn.style.fontSize = '11px';
        btn.style.fontWeight = '700';
        btn.style.background = isArtist ? '#047857' : '#0f172a';
        btn.style.color = isArtist ? '#ffffff' : '#fbbf24';
        btn.addEventListener('click', () => {
          if (onQuickViewRef.current) onQuickViewRef.current(art);
        });
        row.appendChild(btn);

        popupRoot.appendChild(row);
      });

      marker.bindPopup(popupRoot, { className: 'artisan-osm-popup' });
    }

    // Customer location marker + optional radius circle
    if (
      customerLocation &&
      typeof customerLocation.lat === 'number' &&
      typeof customerLocation.lng === 'number'
    ) {
      const customerLatLng = [customerLocation.lat, customerLocation.lng];
      boundsPoints.push(customerLatLng);

      if (isRadiusEnabled) {
        L.circle(customerLatLng, {
          radius: radiusKm * 1000,
          color: isArtist ? '#047857' : '#38bdf8',
          weight: 2,
          opacity: 0.85,
          fillColor: isArtist ? '#10b981' : '#38bdf8',
          fillOpacity: 0.12
        }).addTo(layerGroup);
      }

      const customerIcon = L.divIcon({
        className: 'artisan-customer-pin',
        html: `
          <div style="
            width:22px;height:22px;border-radius:9999px;
            background:#0284c7;border:3px solid #ffffff;
            box-shadow:0 0 0 4px rgba(56,189,248,0.35), 0 4px 12px rgba(2,6,23,0.45);
          "></div>
        `,
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      });

      const customerMarker = L.marker(customerLatLng, {
        icon: customerIcon,
        draggable: true
      }).addTo(layerGroup);

      customerMarker.on('dragend', () => {
        const pos = customerMarker.getLatLng();
        if (onSelectRef.current) {
          onSelectRef.current({ lat: pos.lat, lng: pos.lng });
        }
      });

      const customerPopup = document.createElement('div');
      customerPopup.style.fontFamily = 'system-ui, sans-serif';
      customerPopup.style.fontSize = '12px';
      customerPopup.style.fontWeight = '700';
      customerPopup.style.color = '#0f172a';
      customerPopup.textContent = `Your Pin: ${customerLocation.label || 'Selected Location'} (drag or click map to move)`;
      customerMarker.bindPopup(customerPopup, { className: 'artisan-osm-popup' });
    }

    if (customerLocation && isRadiusEnabled) {
      const circleBounds = L.latLng(customerLocation.lat, customerLocation.lng).toBounds(
        radiusKm * 2000
      );
      map.fitBounds(circleBounds, { padding: [24, 24], maxZoom: 14 });
    } else if (boundsPoints.length > 1) {
      map.fitBounds(boundsPoints, { padding: [36, 36], maxZoom: 14 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13);
    }
  }, [isOpen, geoArtworks, customerLocation, isRadiusEnabled, radiusKm, isArtist]);

  const cardSurface = isArtist
    ? 'bg-white border-stone-200 text-stone-900 shadow-stone-900/5'
    : 'bg-slate-900/90 border-slate-800 text-slate-100';
  const mutedText = isArtist ? 'text-stone-600' : 'text-slate-400';
  const accentText = isArtist ? 'text-emerald-700' : 'text-amber-400';
  const secondaryBtn = isArtist
    ? 'bg-[#faf6f0] hover:bg-stone-100 text-stone-800 border-stone-300'
    : 'bg-slate-950 hover:bg-slate-800 text-slate-200 border-slate-700';

  return (
    <div className={`${cardSurface} border rounded-3xl shadow-xl overflow-hidden transition-colors duration-300`}>
      <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onToggleOpen}
          className="flex items-center gap-2.5 text-left group"
        >
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center border ${
              isArtist
                ? 'bg-emerald-700/10 text-emerald-700 border-emerald-700/25'
                : 'bg-amber-400/10 text-amber-400 border-amber-400/30'
            }`}
          >
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs sm:text-sm font-bold flex items-center gap-2">
              <span>Neighborhood Discovery Map</span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  isArtist
                    ? 'bg-emerald-700/10 text-emerald-800 border-emerald-700/25'
                    : 'bg-amber-400/10 text-amber-300 border-amber-400/25'
                }`}
              >
                {geoArtworks.length} Studio{geoArtworks.length === 1 ? '' : 's'} Pinned
              </span>
            </div>
            <p className={`text-[11px] ${mutedText}`}>
              {isOpen
                ? 'Click anywhere on the map (or drag your blue pin) to measure distance from a neighborhood'
                : 'Expand interactive OpenStreetMap view to explore rough artist neighborhoods & drop a search pin'}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2">
          {customerLocation && onClearLocation && (
            <button
              type="button"
              onClick={onClearLocation}
              className={`${secondaryBtn} border px-2.5 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1 transition`}
            >
              <X className="w-3 h-3" /> Clear Pin
            </button>
          )}
          <button
            type="button"
            onClick={onToggleOpen}
            className={`${secondaryBtn} border px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition`}
          >
            <Compass className={`w-3.5 h-3.5 ${accentText}`} />
            <span>{isOpen ? 'Hide Map' : 'Open Map'}</span>
            {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className={`border-t ${isArtist ? 'border-stone-200' : 'border-slate-800'}`}>
          <div
            ref={mapContainerRef}
            className={`w-full h-72 sm:h-80 z-10 ${!isArtist ? 'artisan-osm-dark' : ''}`}
          />
          <div
            className={`px-5 py-2.5 text-[11px] flex flex-wrap items-center justify-between gap-2 border-t ${
              isArtist
                ? 'bg-[#faf6f0] border-stone-200 text-stone-600'
                : 'bg-slate-950/70 border-slate-800 text-slate-400'
            }`}
          >
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span
                  className={`inline-block w-2.5 h-2.5 rounded-full ${
                    isArtist ? 'bg-emerald-700' : 'bg-amber-400'
                  }`}
                />
                Rough Artist Neighborhood (~275m privacy zone)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-sky-500 ring-2 ring-sky-400/40" />
                Your Location Pin
              </span>
            </div>
            {customerLocation && (
              <span className="flex items-center gap-1 font-medium">
                <LocateFixed className={`w-3 h-3 ${accentText}`} />
                {customerLocation.label}
                {isRadiusEnabled ? ` · ${radiusKm} km radius` : ' · All distances'}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
