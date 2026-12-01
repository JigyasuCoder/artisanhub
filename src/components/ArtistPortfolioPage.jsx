import React from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Heart,
  Layers,
  MapPin,
  Palette,
  Phone,
  Sparkles
} from 'lucide-react';
import ArtGalleryGrid from './ArtGalleryGrid';

export default function ArtistPortfolioPage({
  artist,
  artworks = [],
  isLoading = false,
  error = '',
  onBack,
  likedArtworks = {},
  savedArtworkIds = new Set(),
  cartItems = [],
  onToggleLike,
  onSaveToCollection,
  onQuickView,
  onInquire,
  onAddToCart,
  onBuyNow,
  isArtist = false
}) {
  const cardCls = isArtist
    ? 'bg-white border-stone-200 shadow-stone-900/5'
    : 'bg-slate-900/85 border-slate-800 shadow-2xl';
  const innerCls = isArtist
    ? 'bg-[#faf6f0] border-stone-200'
    : 'bg-slate-950/80 border-slate-800';
  const headingCls = isArtist ? 'text-stone-900' : 'text-slate-100';
  const bodyCls = isArtist ? 'text-stone-700' : 'text-slate-300';
  const mutedCls = isArtist ? 'text-stone-500' : 'text-slate-400';
  const accentTextCls = isArtist ? 'text-emerald-700' : 'text-amber-400';
  const specBadgeCls = isArtist
    ? 'bg-emerald-700/10 text-emerald-800 border-emerald-700/25'
    : 'bg-amber-400/15 text-amber-300 border-amber-400/30';
  const verifiedBadgeCls = isArtist
    ? 'bg-emerald-700/10 text-emerald-800 border-emerald-700/25'
    : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
  const secondaryBtnCls = isArtist
    ? 'bg-[#faf6f0] hover:bg-stone-200/70 text-stone-800 border-stone-300'
    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700';
  const primaryBtnCls = isArtist
    ? 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-lg shadow-emerald-700/20'
    : 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-lg shadow-amber-400/20';

  if (isLoading && !artist) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={onBack}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition ${secondaryBtnCls}`}
        >
          <ArrowLeft className="w-4 h-4" /> Back to Art Gallery
        </button>

        <div className={`border rounded-3xl p-8 animate-pulse space-y-4 ${cardCls}`}>
          <div className="flex items-center gap-5">
            <div className={`w-20 h-20 rounded-2xl ${isArtist ? 'bg-stone-200' : 'bg-slate-800'}`} />
            <div className="space-y-2.5 flex-1">
              <div className={`h-6 w-48 rounded-lg ${isArtist ? 'bg-stone-200' : 'bg-slate-800'}`} />
              <div className={`h-4 w-64 rounded-lg ${isArtist ? 'bg-stone-200' : 'bg-slate-800'}`} />
            </div>
          </div>
          <div className={`h-16 w-full rounded-2xl ${isArtist ? 'bg-stone-100' : 'bg-slate-800/70'}`} />
        </div>
      </div>
    );
  }

  if (error && !artist) {
    return (
      <div className="space-y-6 max-w-2xl mx-auto py-8">
        <button
          type="button"
          onClick={onBack}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition ${secondaryBtnCls}`}
        >
          <ArrowLeft className="w-4 h-4" /> Back to Art Gallery
        </button>

        <div className={`border rounded-3xl p-8 text-center space-y-4 ${cardCls}`}>
          <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border ${specBadgeCls}`}>
            <Palette className="w-6 h-6" />
          </div>
          <h2 className={`text-xl font-bold ${headingCls}`}>Artist Portfolio Unavailable</h2>
          <p className={`text-xs sm:text-sm ${mutedCls}`}>{error}</p>
          <button
            type="button"
            onClick={onBack}
            className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${primaryBtnCls}`}
          >
            Return to Art Gallery
          </button>
        </div>
      </div>
    );
  }

  const displayName = artist?.name || 'Local Artisan';
  const specialization = artist?.specialization || 'Fine Arts';
  const location = artist?.location || 'Bengaluru Local';
  const bio =
    artist?.bio ||
    `Independent neighborhood creator specializing in ${specialization} and bespoke commissions.`;
  const totalLikes = artworks.reduce((sum, art) => sum + Number(art.likes || 0), 0);
  const categories = Array.from(new Set(artworks.map((a) => a.category).filter(Boolean)));
  const hasProfileImg =
    typeof artist?.profileImage === 'string' &&
    /^(https?:\/\/|\/|data:image\/)/i.test(artist.profileImage.trim());

  return (
    <div className="space-y-8">
      {/* Top Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition ${secondaryBtnCls}`}
        >
          <ArrowLeft className="w-4 h-4" /> Back to Art Gallery
        </button>

        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-semibold ${specBadgeCls}`}>
          <Sparkles className="w-3.5 h-3.5" /> Artist Studio Portfolio
        </span>
      </div>

      {/* Artist Profile Banner */}
      <section className={`border rounded-3xl p-6 sm:p-8 shadow-xl relative overflow-hidden ${cardCls}`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
            {hasProfileImg ? (
              <img
                src={artist.profileImage}
                alt={displayName}
                className={`w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover border shadow-lg shrink-0 ${
                  isArtist ? 'border-stone-200' : 'border-slate-700'
                }`}
              />
            ) : (
              <div
                className={`w-20 h-20 sm:w-24 sm:h-24 rounded-2xl flex items-center justify-center font-black text-3xl shadow-lg shrink-0 ${
                  isArtist
                    ? 'bg-gradient-to-tr from-emerald-700 to-teal-600 text-white'
                    : 'bg-gradient-to-tr from-amber-500 to-amber-300 text-slate-950'
                }`}
              >
                {displayName.charAt(0).toUpperCase()}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className={`text-2xl sm:text-3xl font-extrabold tracking-tight ${headingCls}`}>
                  {displayName}
                </h1>
                {artist?.isVerified !== false && (
                  <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${verifiedBadgeCls}`}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Verified Artisan
                  </span>
                )}
              </div>

              {/* Specialization Field */}
              <div className="flex flex-wrap items-center gap-2.5">
                <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-xl border ${specBadgeCls}`}>
                  <Award className="w-3.5 h-3.5 shrink-0" />
                  <span>Specialization: {specialization}</span>
                </span>
                <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${mutedCls}`}>
                  <MapPin className={`w-3.5 h-3.5 ${accentTextCls}`} />
                  {location}
                </span>
              </div>
            </div>
          </div>

          {/* CTA */}
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onInquire && onInquire({ artist: displayName, id: artist?.id })}
              className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold flex items-center gap-2 transition ${primaryBtnCls}`}
            >
              <Phone className="w-4 h-4" /> Contact / Commission Artist
            </button>
          </div>
        </div>

        {/* Bio & Portfolio Stats */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mt-6 pt-6 border-t border-inherit">
          <div className={`lg:col-span-8 border rounded-2xl p-4 sm:p-5 ${innerCls}`}>
            <span className={`text-[10px] font-bold uppercase tracking-wider block mb-1.5 ${mutedCls}`}>
              About the Artisan & Craft Practice
            </span>
            <p className={`text-xs sm:text-sm leading-relaxed ${bodyCls}`}>{bio}</p>
          </div>

          <div className="lg:col-span-4 grid grid-cols-3 lg:grid-cols-3 gap-3">
            <div className={`border rounded-2xl p-3.5 flex flex-col justify-center ${innerCls}`}>
              <span className={`text-[10px] font-bold uppercase ${mutedCls} flex items-center gap-1`}>
                <Palette className={`w-3 h-3 ${accentTextCls}`} /> Works
              </span>
              <span className={`text-xl font-black tabular-nums mt-1 ${headingCls}`}>
                {artworks.length}
              </span>
            </div>
            <div className={`border rounded-2xl p-3.5 flex flex-col justify-center ${innerCls}`}>
              <span className={`text-[10px] font-bold uppercase ${mutedCls} flex items-center gap-1`}>
                <Heart className="w-3 h-3 text-rose-500" /> Likes
              </span>
              <span className={`text-xl font-black tabular-nums mt-1 ${headingCls}`}>
                {totalLikes}
              </span>
            </div>
            <div className={`border rounded-2xl p-3.5 flex flex-col justify-center ${innerCls}`}>
              <span className={`text-[10px] font-bold uppercase ${mutedCls} flex items-center gap-1`}>
                <Layers className={`w-3 h-3 ${accentTextCls}`} /> Styles
              </span>
              <span className={`text-xl font-black tabular-nums mt-1 ${headingCls}`}>
                {categories.length || 1}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Artist's Artworks Grid */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className={`text-xl sm:text-2xl font-extrabold tracking-tight ${headingCls}`}>
              Portfolio Collection by {displayName}
            </h2>
            <p className={`text-xs sm:text-sm mt-0.5 ${mutedCls}`}>
              Original works in <span className={`font-semibold ${accentTextCls}`}>{specialization}</span> available for direct acquisition
            </p>
          </div>
          <span className={`text-xs font-semibold tabular-nums ${mutedCls}`}>
            {artworks.length} {artworks.length === 1 ? 'artwork' : 'artworks'}
          </span>
        </div>

        {artworks.length === 0 ? (
          <div className={`border rounded-3xl p-10 text-center space-y-3 ${cardCls}`}>
            <p className={`text-sm font-semibold ${headingCls}`}>
              No artworks listed in this portfolio yet.
            </p>
            <p className={`text-xs ${mutedCls}`}>
              Check back soon or send a custom commission inquiry to {displayName}.
            </p>
          </div>
        ) : (
          <ArtGalleryGrid
            artworks={artworks}
            likedArtworks={likedArtworks}
            savedArtworkIds={savedArtworkIds}
            cartItems={cartItems}
            onToggleLike={onToggleLike}
            onSaveToCollection={onSaveToCollection}
            onQuickView={onQuickView}
            onInquire={onInquire}
            onAddToCart={onAddToCart}
            onBuyNow={onBuyNow}
            isArtist={isArtist}
          />
        )}
      </section>
    </div>
  );
}
