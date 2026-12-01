import React, { useState } from 'react';
import {
  Search,
  Filter,
  X,
  ArrowUpDown,
  DollarSign,
  User,
  LocateFixed,
  RefreshCw,
  Compass,
  MapPin
} from 'lucide-react';

export default function SearchFilterBar({
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory,
  selectedArtist,
  setSelectedArtist,
  artistsList = [],
  categoriesList = [],
  priceRange,
  setPriceRange,
  maxAvailablePrice = 100000,
  sortBy,
  setSortBy,
  onResetFilters,
  totalResults = 0,
  isArtist = false,
  radiusKm = 15,
  setRadiusKm,
  isRadiusEnabled = false,
  setIsRadiusEnabled,
  customerLocation = null,
  locationStatus = 'idle',
  locationError = '',
  isGeocodingLocation = false,
  onRequestLiveLocation,
  onSearchNeighborhood,
  onOpenMapForPin,
  onClearCustomerLocation
}) {
  const [areaInput, setAreaInput] = useState('');

  const hasCustomerLocation = Boolean(customerLocation);
  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedCategory !== 'All' ||
    selectedArtist !== 'All' ||
    priceRange < maxAvailablePrice ||
    sortBy !== 'default' ||
    isRadiusEnabled;

  const formatPrice = (p) => `₹${Number(p).toLocaleString('en-IN')}`;

  const cardSurface = isArtist
    ? 'bg-white border-stone-200 shadow-stone-900/5'
    : 'bg-slate-900/90 border-slate-800';
  const inputSurface = isArtist
    ? 'bg-[#faf6f0] border-stone-300 text-stone-900 placeholder:text-stone-400 focus:border-emerald-700'
    : 'bg-slate-950 border-slate-800 text-slate-200 placeholder:text-slate-500 focus:border-amber-400';
  const selectSurface = isArtist
    ? 'bg-[#faf6f0] border-stone-300 text-stone-800 focus:border-emerald-700'
    : 'bg-slate-950 border-slate-800 text-slate-300 focus:border-amber-400';
  const accentText = isArtist ? 'text-emerald-700' : 'text-amber-400';
  const iconMuted = isArtist ? 'text-stone-400' : 'text-slate-500';
  const isLocating = locationStatus === 'locating';

  const handleAreaSearchSubmit = (e) => {
    e.preventDefault();
    if (!areaInput.trim() || !onSearchNeighborhood) return;
    onSearchNeighborhood(areaInput.trim());
  };

  return (
    <div className={`${cardSurface} border rounded-3xl p-5 sm:p-6 space-y-5 shadow-xl transition-colors duration-300`}>
      {/* Primary Row: Search & Artist Dropdown & Sort */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
        {/* Keyword Search */}
        <div className="sm:col-span-5 relative">
          <Search className={`w-4 h-4 absolute left-3.5 top-3.5 ${iconMuted}`} />
          <input
            type="text"
            placeholder="Search title, medium, or style..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`w-full ${inputSurface} border rounded-xl pl-10 pr-9 py-2.5 text-xs sm:text-sm focus:outline-none transition`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className={`absolute right-3 top-3 ${isArtist ? 'text-stone-400 hover:text-stone-700' : 'text-slate-500 hover:text-slate-300'} text-xs`}
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter by Artist */}
        <div className="sm:col-span-4 relative">
          <div className={`absolute left-3.5 top-3 ${iconMuted} pointer-events-none`}>
            <User className="w-3.5 h-3.5" />
          </div>
          <select
            value={selectedArtist}
            onChange={(e) => setSelectedArtist(e.target.value)}
            className={`w-full ${selectSurface} border rounded-xl pl-9 pr-4 py-2.5 text-xs sm:text-sm focus:outline-none transition appearance-none cursor-pointer`}
          >
            <option value="All">All Neighborhood Artists</option>
            {artistsList.map((artist) => (
              <option key={artist} value={artist}>
                {artist}
              </option>
            ))}
          </select>
        </div>

        {/* Sort Dropdown */}
        <div className="sm:col-span-3 relative">
          <div className={`absolute left-3.5 top-3 ${iconMuted} pointer-events-none`}>
            <ArrowUpDown className="w-3.5 h-3.5" />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className={`w-full ${selectSurface} border rounded-xl pl-9 pr-4 py-2.5 text-xs sm:text-sm focus:outline-none transition appearance-none cursor-pointer`}
          >
            <option value="default">Sort: Recommended</option>
            {hasCustomerLocation && (
              <option value="distance-asc">Distance: Nearest First</option>
            )}
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="likes-desc">Most Appreciated</option>
          </select>
        </div>
      </div>

      {/* Categories Row */}
      <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
        <span className={`text-xs ${isArtist ? 'text-stone-500' : 'text-slate-500'} font-semibold uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1`}>
          <Filter className={`w-3 h-3 ${accentText}`} /> Categories:
        </span>
        {categoriesList.map((cat) => {
          const isActive = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                isActive
                  ? isArtist
                    ? 'bg-emerald-700 text-white shadow-md shadow-emerald-700/20 font-bold'
                    : 'bg-amber-400 text-slate-950 shadow-md shadow-amber-400/20 font-bold'
                  : isArtist
                    ? 'bg-[#faf6f0] text-stone-700 hover:text-stone-950 border border-stone-300 hover:border-emerald-700/50'
                    : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800/80 hover:border-slate-700'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Customer Location Picker + Radius Slider Row */}
      <div className={`pt-3.5 border-t ${isArtist ? 'border-stone-200' : 'border-slate-800/80'} space-y-3 text-xs`}>
        <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
          {/* Live GPS + Manual Neighborhood Search + Pin on Map */}
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <button
              type="button"
              disabled={isLocating}
              onClick={() => onRequestLiveLocation && onRequestLiveLocation()}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                customerLocation?.mode === 'gps'
                  ? isArtist
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                    : 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm'
                  : isArtist
                    ? 'bg-[#faf6f0] hover:bg-stone-100 text-stone-800 border-stone-300 hover:border-emerald-700/50'
                    : 'bg-slate-950 hover:bg-slate-800 text-slate-200 border-slate-700 hover:border-amber-400/40'
              } disabled:opacity-60`}
            >
              {isLocating ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Locating...</span>
                </>
              ) : customerLocation?.mode === 'gps' ? (
                <>
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span>Live GPS Active</span>
                  <RefreshCw className="w-3 h-3 opacity-75 ml-0.5" />
                </>
              ) : (
                <>
                  <LocateFixed className={`w-3.5 h-3.5 ${accentText}`} />
                  <span>Use Live Location</span>
                </>
              )}
            </button>

            <form onSubmit={handleAreaSearchSubmit} className="flex items-center gap-1.5 flex-1 min-w-[220px] max-w-sm">
              <div className="relative flex-1">
                <MapPin className={`w-3.5 h-3.5 absolute left-3 top-2.5 ${iconMuted}`} />
                <input
                  type="text"
                  value={areaInput}
                  onChange={(e) => setAreaInput(e.target.value)}
                  placeholder="Or enter area (e.g. Koramangala, Bengaluru)"
                  className={`w-full ${inputSurface} border rounded-xl pl-8 pr-3 py-2 text-xs focus:outline-none transition`}
                />
              </div>
              <button
                type="submit"
                disabled={isGeocodingLocation || !areaInput.trim()}
                className={`px-3 py-2 rounded-xl text-xs font-bold border whitespace-nowrap shrink-0 transition disabled:opacity-50 ${
                  isArtist
                    ? 'bg-[#faf6f0] hover:bg-stone-100 text-stone-800 border-stone-300'
                    : 'bg-slate-950 hover:bg-slate-800 text-slate-200 border-slate-700'
                }`}
              >
                {isGeocodingLocation ? 'Finding...' : 'Find Area'}
              </button>
            </form>

            {onOpenMapForPin && (
              <button
                type="button"
                onClick={onOpenMapForPin}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 transition ${
                  customerLocation?.mode === 'pin'
                    ? isArtist
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-amber-400 text-slate-950 border-amber-300'
                    : isArtist
                      ? 'bg-[#faf6f0] hover:bg-stone-100 text-stone-700 border-stone-300'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800'
                }`}
              >
                {customerLocation?.mode === 'pin' ? 'Move Pin on Map' : 'Pin on Map'}
              </button>
            )}
          </div>

          {/* Separate Distance Radius Slider */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 w-full xl:w-auto justify-between xl:justify-end">
            <span className={`flex items-center gap-1 font-medium whitespace-nowrap ${isArtist ? 'text-stone-600' : 'text-slate-400'}`}>
              <Compass className={`w-3.5 h-3.5 ${accentText}`} /> Distance:
            </span>

            <button
              type="button"
              onClick={() => setIsRadiusEnabled && setIsRadiusEnabled(false)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap shrink-0 transition ${
                !isRadiusEnabled
                  ? isArtist
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-amber-400 text-slate-950 border-amber-400'
                  : isArtist
                    ? 'bg-[#faf6f0] text-stone-700 border-stone-300 hover:border-stone-400'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
              }`}
            >
              All
            </button>

            <input
              type="range"
              min="1"
              max="50"
              step="1"
              disabled={!hasCustomerLocation}
              value={radiusKm}
              onChange={(e) => {
                const nextVal = Number(e.target.value);
                if (setRadiusKm) setRadiusKm(nextVal);
                if (setIsRadiusEnabled && hasCustomerLocation && !isRadiusEnabled) {
                  setIsRadiusEnabled(true);
                }
              }}
              aria-label="Search radius in kilometers"
              className={`${isArtist ? 'accent-emerald-700' : 'accent-amber-400'} flex-1 sm:w-40 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed`}
            />

            <span className={`${accentText} font-bold tabular-nums whitespace-nowrap min-w-[74px] text-right`}>
              {!hasCustomerLocation ? 'Set location' : isRadiusEnabled ? `≤ ${radiusKm} km` : 'All km'}
            </span>
          </div>
        </div>

        {/* Active Customer Location Status / Error Line */}
        {(locationError || customerLocation) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            {locationError ? (
              <span className={`font-medium ${isArtist ? 'text-rose-700' : 'text-rose-400'}`}>
                {locationError}
              </span>
            ) : (
              <span className={isArtist ? 'text-stone-600' : 'text-slate-400'}>
                Distance measured from <strong className={isArtist ? 'text-stone-900' : 'text-slate-200'}>{customerLocation.label}</strong> to each artist’s rough neighborhood
              </span>
            )}

            {customerLocation && onClearCustomerLocation && (
              <button
                type="button"
                onClick={() => {
                  setAreaInput('');
                  onClearCustomerLocation();
                }}
                className={`font-semibold flex items-center gap-1 whitespace-nowrap ${
                  isArtist ? 'text-stone-600 hover:text-stone-900' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <X className="w-3 h-3" /> Clear Location
              </button>
            )}
          </div>
        )}
      </div>

      {/* Price Range Slider & Result Feedback */}
      <div className={`pt-3 border-t ${isArtist ? 'border-stone-200 text-stone-600' : 'border-slate-800/80 text-slate-400'} flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs`}>
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <span className={`flex items-center gap-1 ${isArtist ? 'text-stone-600' : 'text-slate-400'} font-medium whitespace-nowrap`}>
            <DollarSign className={`w-3.5 h-3.5 ${accentText}`} /> Max Budget:
          </span>
          <input
            type="range"
            min="2000"
            max={maxAvailablePrice}
            step="1000"
            value={priceRange}
            onChange={(e) => setPriceRange(Number(e.target.value))}
            className={`${isArtist ? 'accent-emerald-700' : 'accent-amber-400'} flex-1 sm:w-48 cursor-pointer`}
          />
          <span className={`${accentText} font-bold tabular-nums`}>
            {formatPrice(priceRange)}
          </span>
        </div>

        <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
          <span className={`text-[11px] ${isArtist ? 'text-stone-500' : 'text-slate-500'}`}>
            Showing <strong className={isArtist ? 'text-stone-900' : 'text-slate-200'}>{totalResults}</strong> handcrafted piece(s)
          </span>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setAreaInput('');
                if (onResetFilters) onResetFilters();
              }}
              className={`${isArtist ? 'text-emerald-700 hover:text-emerald-800' : 'text-amber-400 hover:text-amber-300'} font-semibold text-[11px] flex items-center gap-1 transition`}
            >
              <X className="w-3 h-3" /> Clear Filters
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
