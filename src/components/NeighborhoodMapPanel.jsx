import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Map as MapIcon, ChevronDown, ChevronUp, LocateFixed, X } from 'lucide-react';

const DEFAULT_CENTER = [12.9716, 77.5946]; // Bengaluru default viewport center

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
  const layersRef = useRef({
    customerMarker: null,
    radiusCircle: null,
    artistLayerGroup: null
  });
  const onSelectMapPointRef = useRef(onSelectMapPoint);
  const onQuickViewRef = useRef(onQuickView);

  useEffect(() => {
    onSelectMapPointRef.current = onSelectMapPoint;
  }, [onSelectMapPoint]);

  useEffect(() => {
    onQuickViewRef.current = onQuickView;
  }, [onQuickView]);

  const mappedArtworks = artworks.filter(
    (art) =>
      typeof art.roughLat === 'number' &&
      Number.isFinite(art.roughLat) &&
      typeof art.roughLng === 'number' &&
      Number.isFinite(art.roughLng)
  );

  // Group artworks sharing the same rough neighborhood centroid so markers never stack unreadably
  const studioGroupsCount = new Set(
    mappedArtworks.map((a) => `${a.roughLat.toFixed(4)},${a.roughLng.toFixed(4)}`)
  ).size;

  // Initialize Leaflet map instance when panel expands; clean up on collapse or unmount
  useEffect(() => {
    if (!isOpen || !mapContainerRef.current) {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        layersRef.current = {
          customerMarker: null,
          radiusCircle: null,
          artistLayerGroup: null
        };
      }
      return;
    }

    const map = L.map(mapContainerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 12,
      zoomControl: true,
      scrollWheelZoom: false
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    const artistLayerGroup = L.layerGroup().addTo(map);

    map.on('click', (e) => {
      if (onSelectMapPointRef.current && e?.latlng) {
        onSelectMapPointRef.current({
          lat: e.latlng.lat,
          lng: e.latlng.lng
        });
      }
    });

    mapInstanceRef.current = map;
    layersRef.current = {
      customerMarker: null,
      radiusCircle: null,
      artistLayerGroup
    };

    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 80);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      layersRef.current = {
        customerMarker: null,
        radiusCircle: null,
        artistLayerGroup: null
      };
    };
  }, [isOpen]);

  // Synchronize customer pin, radius circle, and artist studio markers whenever filters or theme change
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!isOpen || !map) return;

    const { artistLayerGroup } = layersRef.current;
    if (layersRef.current.customerMarker) {
      layersRef.current.customerMarker.remove();
      layersRef.current.customerMarker = null;
    }
    if (layersRef.current.radiusCircle) {
      layersRef.current.radiusCircle.remove();
      layersRef.current.radiusCircle = null;
    }
    if (artistLayerGroup) {
      artistLayerGroup.clearLayers();
    }

    const accentHex = isArtist ? '#047857' : '#f59e0b';
    const accentFillHex = isArtist ? '#10b981' : '#fbbf24';

    const validArtworks = artworks.filter(
      (art) =>
        typeof art.roughLat === 'number' &&
        Number.isFinite(art.roughLat) &&
        typeof art.roughLng === 'number' &&
        Number.isFinite(art.roughLng)
    );

    // Group matching artworks by rounded centroid
    const groups = new Map();
    for (const art of validArtworks) {
      const key = `${art.roughLat.toFixed(4)},${art.roughLng.toFixed(4)}`;
      if (!groups.has(key)) {
        groups.set(key, {
          lat: art.roughLat,
          lng: art.roughLng,
          location: art.location || 'Neighborhood Studio',
          items: []
        });
      }
      groups.get(key).items.push(art);
    }

    const boundsPoints = [];

    groups.forEach((group) => {
      boundsPoints.push([group.lat, group.lng]);
      const count = group.items.length;

      const studioIcon = L.divIcon({
        className: '',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
        popupAnchor: [0, -14],
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:${accentHex};color:${
          isArtist ? '#ffffff' : '#020617'
        };border:2px solid #ffffff;box-shadow:0 4px 12px rgba(2,6,23,0.45);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11px;font-variant-numeric:tabular-nums;">${count}</div>`
      });

      const marker = L.marker([group.lat, group.lng], { icon: studioIcon });

      // Build popup content with safe DOM nodes (never innerHTML with untrusted text)
      const popupEl = document.createElement('div');
      popupEl.style.fontFamily = 'inherit';
      popupEl.style.color = '#0f172a';
      popupEl.style.maxWidth = '240px';

      const header = document.createElement('div');
      header.style.fontSize = '11px';
      header.style.fontWeight = '700';
      header.style.color = '#475569';
      header.style.marginBottom = '6px';
      const firstDist = group.items[0]?.distanceKm;
      header.textContent =
        typeof firstDist === 'number' && Number.isFinite(firstDist)
          ? `${group.location} · ~${firstDist.toFixed(1)} km away`
          : group.location;
      popupEl.appendChild(header);

      const list = document.createElement('div');
      list.style.display = 'flex';
      list.style.flexDirection = 'column';
      list.style.gap = '6px';

      group.items.slice(0, 4).forEach((art) => {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.alignItems = 'center';
        row.style.justifyContent = 'space-between';
        row.style.gap = '8px';
        row.style.paddingTop = '6px';
        row.style.borderTop = '1px solid #e2e8f0';

        const meta = document.createElement('div');
        meta.style.minWidth = '0';
        const titleEl = document.createElement('div');
        titleEl.style.fontSize = '12px';
        titleEl.style.fontWeight = '700';
        titleEl.style.whiteSpace = 'nowrap';
        titleEl.style.overflow = 'hidden';
        titleEl.style.textOverflow = 'ellipsis';
        titleEl.textContent = art.title || 'Untitled Artwork';

        const subEl = document.createElement('div');
        subEl.style.fontSize = '11px';
        subEl.style.color = '#475569';
        subEl.style.fontVariantNumeric = 'tabular-nums';
        subEl.textContent = `${art.artist || 'Artist'} · ₹${Number(art.price || 0).toLocaleString('en-IN')}`;

        meta.appendChild(titleEl);
        meta.appendChild(subEl);

        const viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.textContent = 'View';
        viewBtn.style.fontSize = '11px';
        viewBtn.style.fontWeight = '700';
        viewBtn.style.padding = '4px 8px';
        viewBtn.style.borderRadius = '8px';
        viewBtn.style.border = 'none';
        viewBtn.style.cursor = 'pointer';
        viewBtn.style.background = isArtist ? '#047857' : '#0f172a';
        viewBtn.style.color = isArtist ? '#ffffff' : '#fbbf24';
        viewBtn.style.flexShrink = '0';
        viewBtn.addEventListener('click', () => {
          if (onQuickViewRef.current) {
            onQuickViewRef.current(art);
          }
        });

        row.appendChild(meta);
        row.appendChild(viewBtn);
        list.appendChild(row);
      });

      if (group.items.length > 4) {
        const more = document.createElement('div');
        more.style.fontSize = '10px';
        more.style.color = '#64748b';
        more.style.paddingTop = '4px';
        more.textContent = `+${group.items.length - 4} more in this neighborhood`;
        list.appendChild(more);
      }

      popupEl.appendChild(list);
      marker.bindPopup(popupEl, { className: 'artisan-osm-popup' });
      marker.addTo(artistLayerGroup);
    });

    if (customerLocation) {
      boundsPoints.push([customerLocation.lat, customerLocation.lng]);

      const customerIcon = L.divIcon({
        className: '',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        popupAnchor: [0, -12],
        html: `<div style="width:22px;height:22px;border-radius:9999px;background:#0284c7;border:3px solid #ffffff;box-shadow:0 0 0 4px rgba(14,165,233,0.35),0 4px 10px rgba(2,6,23,0.4);"></div>`
      });

      const customerMarker = L.marker([customerLocation.lat, customerLocation.lng], {
        icon: customerIcon,
        draggable: true,
        title: 'Drag to move your search center'
      }).addTo(map);

      const custPopup = document.createElement('div');
      custPopup.style.fontSize = '12px';
      custPopup.style.fontWeight = '700';
      custPopup.style.color = '#0f172a';
      custPopup.textContent = `Your Search Location (${customerLocation.label || 'Pin'})`;
      customerMarker.bindPopup(custPopup, { className: 'artisan-osm-popup' });

      customerMarker.on('dragend', () => {
        const pos = customerMarker.getLatLng();
        if (onSelectMapPointRef.current && pos) {
          onSelectMapPointRef.current({ lat: pos.lat, lng: pos.lng });
        }
      });

      layersRef.current.customerMarker = customerMarker;

      if (isRadiusEnabled) {
        const circle = L.circle([customerLocation.lat, customerLocation.lng], {
          radius: radiusKm * 1000,
          color: accentHex,
          weight: 2,
          opacity: 0.85,
          fillColor: accentFillHex,
          fillOpacity: 0.14,
          interactive: false
        }).addTo(map);
        layersRef.current.radiusCircle = circle;
        map.fitBounds(circle.getBounds(), { padding: [26, 26], maxZoom: 14 });
      } else {
        map.setView([customerLocation.lat, customerLocation.lng], Math.max(map.getZoom(), 11));
      }
    } else if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [32, 32], maxZoom: 13 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13);
    }
  }, [isOpen, artworks, customerLocation, isRadiusEnabled, radiusKm, isArtist]);

  const cardSurface = isArtist
    ? 'bg-white border-stone-200 shadow-stone-900/5'
    : 'bg-slate-900/90 border-slate-800';
  const headingText = isArtist ? 'text-stone-900' : 'text-slate-100';
  const mutedText = isArtist ? 'text-stone-500' : 'text-slate-400';
  const accentText = isArtist ? 'text-emerald-700' : 'text-amber-400';
  const toggleBtn = isArtist
    ? 'bg-[#faf6f0] hover:bg-stone-100 text-stone-800 border-stone-300'
    : 'bg-slate-950 hover:bg-slate-800 text-slate-200 border-slate-700';

  return (
    <div className={`${cardSurface} border rounded-3xl overflow-hidden shadow-xl transition-colors duration-300`}>
      {/* Compact Collapsible Header Strip */}
      <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
              isArtist
                ? 'bg-emerald-700/10 border-emerald-700/20 text-emerald-700'
                : 'bg-amber-400/10 border-amber-400/25 text-amber-400'
            }`}
          >
            <MapIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className={`text-sm font-bold ${headingText}`}>OpenStreetMap Neighborhood Discovery</h3>
            <p className={`text-xs ${mutedText} truncate`}>
              <span>{mappedArtworks.length} piece(s) across {studioGroupsCount} studio area(s)</span>
              <span aria-hidden="true"> · </span>
              <span>
                {customerLocation
                  ? isRadiusEnabled
                    ? `Within ${radiusKm} km of ${customerLocation.label}`
                    : `Centered at ${customerLocation.label} (all distances)`
                  : 'Expand to click a map pin or inspect studio neighborhoods'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          {customerLocation && onClearLocation && (
            <button
              type="button"
              onClick={onClearLocation}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1 whitespace-nowrap shrink-0 transition ${toggleBtn}`}
              title="Clear selected customer location"
            >
              <X className="w-3.5 h-3.5" /> Clear Pin
            </button>
          )}
          <button
            type="button"
            onClick={onToggleOpen}
            aria-expanded={isOpen}
            className={`px-4 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${toggleBtn}`}
          >
            <span>{isOpen ? 'Hide Map' : 'Show Map'}</span>
            {isOpen ? (
              <ChevronUp className={`w-3.5 h-3.5 ${accentText}`} />
            ) : (
              <ChevronDown className={`w-3.5 h-3.5 ${accentText}`} />
            )}
          </button>
        </div>
      </div>

      {/* Expandable Interactive Leaflet Canvas */}
      {isOpen && (
        <div className={`border-t ${isArtist ? 'border-stone-200' : 'border-slate-800'}`}>
          <div
            ref={mapContainerRef}
            className={`w-full h-[340px] sm:h-[380px] z-0 ${!isArtist ? 'artisan-osm-dark' : ''}`}
          />
          <div
            className={`px-5 py-2.5 border-t ${
              isArtist ? 'border-stone-200 bg-[#faf6f0] text-stone-600' : 'border-slate-800 bg-slate-950/70 text-slate-400'
            } flex flex-wrap items-center justify-between gap-2 text-[11px]`}
          >
            <span className="flex items-center gap-1.5">
              <LocateFixed className={`w-3.5 h-3.5 ${accentText}`} />
              Click anywhere on the map or drag the blue pin to set your location · Numbered markers show rough artist neighborhoods
            </span>
            <span className="tabular-nums font-medium">
              OpenStreetMap + Leaflet · No API key required
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
