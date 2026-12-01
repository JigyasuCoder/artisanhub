import React, { useState } from 'react';
import {
  Bookmark,
  Heart,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  ArrowLeft,
  Eye,
  ShoppingCart,
  Zap,
  FolderHeart,
  Sparkles
} from 'lucide-react';

const formatPrice = (price) => `₹${Number(price || 0).toLocaleString('en-IN')}`;

function CollageThumbnail({ items = [], isArtist = false, fallbackIcon = 'bookmark' }) {
  const slots = [0, 1, 2, 3].map((idx) => items[idx] || null);
  const bgCell = isArtist ? 'bg-[#efe8dc]' : 'bg-slate-950';
  const emptyBg = isArtist ? 'bg-[#faf6f0]' : 'bg-slate-950/90';

  if (items.length === 0) {
    return (
      <div className={`w-full h-44 ${emptyBg} flex flex-col items-center justify-center gap-2`}>
        {fallbackIcon === 'heart' ? (
          <Heart className={`w-8 h-8 ${isArtist ? 'text-rose-500/60' : 'text-rose-400/60'}`} />
        ) : (
          <Bookmark className={`w-8 h-8 ${isArtist ? 'text-emerald-700/50' : 'text-amber-400/50'}`} />
        )}
        <span className={`text-[11px] font-medium ${isArtist ? 'text-stone-500' : 'text-slate-500'}`}>
          No pieces yet
        </span>
      </div>
    );
  }

  if (items.length === 1) {
    return (
      <div className={`w-full h-44 overflow-hidden ${bgCell}`}>
        <img
          src={items[0].imageUrl || '/art-fallback.svg'}
          alt={items[0].title}
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = '/art-fallback.svg';
          }}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
        />
      </div>
    );
  }

  return (
    <div className={`w-full h-44 grid grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden ${bgCell}`}>
      {slots.map((art, idx) => (
        <div key={idx} className={`w-full h-full overflow-hidden ${emptyBg}`}>
          {art ? (
            <img
              src={art.imageUrl || '/art-fallback.svg'}
              alt={art.title}
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = '/art-fallback.svg';
              }}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center opacity-30">
              <Sparkles className={`w-4 h-4 ${isArtist ? 'text-stone-400' : 'text-slate-600'}`} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function SaveToCollectionModal({
  artwork,
  collections = [],
  isLiked = false,
  onToggleLike,
  onToggleArtworkInCollection,
  onCreateCollection,
  onClose,
  products = [],
  isArtist = false,
  theme
}) {
  const [newName, setNewName] = useState('');

  if (!artwork) return null;
  const artId = String(artwork.id || artwork._id || '');

  const getCollectionCover = (col) => {
    const firstId = (col.artworkIds || [])[0];
    if (!firstId) return null;
    const found = products.find((p) => String(p.id || p._id) === String(firstId));
    return found?.imageUrl || '/art-fallback.svg';
  };

  const handleCreate = (e) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateCollection(trimmed, artId);
    setNewName('');
  };

  return (
    <div className={`fixed inset-0 z-50 backdrop-blur-md flex items-center justify-center p-4 ${theme.modalBackdrop}`}>
      <div className={`border rounded-3xl p-5 sm:p-6 w-full max-w-md space-y-4 shadow-2xl ${theme.modalShell}`}>
        {/* Modal Header */}
        <div className={`flex items-center justify-between border-b pb-3.5 ${theme.divider}`}>
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={artwork.imageUrl || '/art-fallback.svg'}
              alt={artwork.title}
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = '/art-fallback.svg';
              }}
              className="w-11 h-11 rounded-xl object-cover shrink-0 bg-slate-900"
            />
            <div className="min-w-0">
              <h3 className={`text-sm sm:text-base font-bold truncate ${theme.heading}`}>
                Save to Collection
              </h3>
              <p className={`text-[11px] truncate ${theme.mutedText}`}>
                {artwork.title} · {formatPrice(artwork.price)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-lg transition ${theme.closeBtn}`}
            aria-label="Close collection picker"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Like / Wishlist Toggle */}
        <button
          type="button"
          onClick={() => onToggleLike && onToggleLike(artId, { silentCollectionHint: true })}
          className={`w-full flex items-center justify-between p-3 rounded-2xl border transition ${
            isLiked
              ? isArtist
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
              : `${theme.innerBox} ${theme.bodyText}`
          }`}
        >
          <span className="flex items-center gap-2.5 text-xs font-bold">
            <Heart className={`w-4 h-4 ${isLiked ? 'fill-rose-500 text-rose-500' : theme.mutedText}`} />
            All Liked Artworks (Wishlist)
          </span>
          <span
            className={`w-6 h-6 rounded-lg flex items-center justify-center border ${
              isLiked
                ? 'bg-rose-500 border-rose-400 text-white'
                : isArtist
                  ? 'border-stone-300 text-transparent'
                  : 'border-slate-700 text-transparent'
            }`}
          >
            <Check className="w-3.5 h-3.5" />
          </span>
        </button>

        {/* Collections List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className={`text-[11px] font-bold uppercase tracking-wider ${theme.mutedText}`}>
              Your Collections ({collections.length})
            </span>
          </div>

          {collections.length === 0 ? (
            <div className={`border rounded-2xl p-4 text-center text-xs ${theme.innerBox} ${theme.mutedText}`}>
              No custom collections yet. Create one below to organize your saved artworks!
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {collections.map((col) => {
                const isMember = (col.artworkIds || []).includes(artId);
                const cover = getCollectionCover(col);
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => onToggleArtworkInCollection(col.id, artId)}
                    className={`w-full flex items-center justify-between gap-3 p-2.5 rounded-2xl border transition text-left ${
                      isMember
                        ? isArtist
                          ? 'bg-emerald-50 border-emerald-500/50'
                          : 'bg-amber-400/10 border-amber-400/50'
                        : `${theme.innerBox} ${theme.cardHover}`
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl overflow-hidden shrink-0 flex items-center justify-center border ${isArtist ? 'bg-white border-stone-200' : 'bg-slate-900 border-slate-800'}`}>
                        {cover ? (
                          <img src={cover} alt={col.name} className="w-full h-full object-cover" />
                        ) : (
                          <Bookmark className={`w-4 h-4 ${theme.mutedText}`} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className={`text-xs font-bold truncate ${theme.heading}`}>{col.name}</div>
                        <div className={`text-[10px] ${theme.mutedText}`}>
                          {(col.artworkIds || []).length} piece{(col.artworkIds || []).length === 1 ? '' : 's'}
                        </div>
                      </div>
                    </div>

                    <div
                      className={`w-6 h-6 rounded-lg flex items-center justify-center border shrink-0 transition ${
                        isMember
                          ? isArtist
                            ? 'bg-emerald-700 border-emerald-600 text-white'
                            : 'bg-amber-400 border-amber-300 text-slate-950'
                          : isArtist
                            ? 'border-stone-300 text-transparent'
                            : 'border-slate-700 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Create New Collection Inline */}
        <form onSubmit={handleCreate} className={`pt-3 border-t space-y-2 ${theme.divider}`}>
          <label className={`text-[11px] font-bold uppercase tracking-wider block ${theme.mutedText}`}>
            New Collection
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={60}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Living Room Wall, Gifts..."
              className={`flex-1 border rounded-xl px-3 py-2 text-xs focus:outline-none transition ${theme.input}`}
            />
            <button
              type="submit"
              disabled={!newName.trim()}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold disabled:opacity-40 transition flex items-center gap-1 shrink-0 ${theme.accentBtn}`}
            >
              <Plus className="w-3.5 h-3.5" /> Create & Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function CollectionsView({
  products = [],
  likedArtworks = {},
  collections = [],
  activeCollectionId,
  setActiveCollectionId,
  onCreateCollection,
  onRenameCollection,
  onDeleteCollection,
  onRemoveArtworkFromCollection,
  onToggleLike,
  onOpenCollectionPicker,
  onQuickView,
  onAddToCart,
  onBuyNow,
  onExploreGallery,
  isArtist = false,
  theme
}) {
  const [newCollectionName, setNewCollectionName] = useState('');
  const [editingColId, setEditingColId] = useState('');
  const [renameDraft, setRenameDraft] = useState('');

  const productById = new Map(products.map((p) => [String(p.id || p._id), p]));

  const likedIds = Object.keys(likedArtworks).filter((id) => likedArtworks[id] && productById.has(String(id)));
  const likedItems = likedIds.map((id) => productById.get(String(id))).filter(Boolean);

  const getCollectionItems = (col) =>
    (col.artworkIds || []).map((id) => productById.get(String(id))).filter(Boolean);

  const handleCreateSubmit = (e) => {
    e.preventDefault();
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    onCreateCollection(trimmed);
    setNewCollectionName('');
  };

  // Detail View for a selected collection ("all-liked" or specific collection id)
  if (activeCollectionId) {
    const isLikedBoard = activeCollectionId === 'all-liked';
    const currentCollection = isLikedBoard
      ? { id: 'all-liked', name: 'All Liked Artworks' }
      : collections.find((c) => c.id === activeCollectionId);

    const items = isLikedBoard
      ? likedItems
      : currentCollection
        ? getCollectionItems(currentCollection)
        : [];

    if (!isLikedBoard && !currentCollection) {
      setActiveCollectionId(null);
      return null;
    }

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setActiveCollectionId(null)}
              className={`inline-flex items-center gap-1.5 text-xs font-semibold transition ${theme.accentText} hover:underline`}
            >
              <ArrowLeft className="w-3.5 h-3.5" /> All Collections
            </button>
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className={`text-2xl sm:text-3xl font-extrabold tracking-tight ${theme.heading}`}>
                {currentCollection.name}
              </h2>
              <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${theme.accentTag}`}>
                {items.length} piece{items.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className={`text-xs ${theme.mutedText}`}>
              {isLikedBoard
                ? 'Artworks you appreciated. Save any liked piece into a custom collection below.'
                : 'Curated pieces saved in this collection.'}
            </p>
          </div>

          {!isLikedBoard && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onDeleteCollection(currentCollection.id);
                  setActiveCollectionId(null);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${
                  isArtist
                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300'
                    : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/30'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Collection
              </button>
            </div>
          )}
        </div>

        {items.length === 0 ? (
          <div className={`border rounded-3xl p-10 text-center space-y-4 max-w-lg mx-auto shadow-xl ${theme.card}`}>
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto border ${theme.accentTag}`}>
              {isLikedBoard ? <Heart className="w-5 h-5" /> : <Bookmark className="w-5 h-5" />}
            </div>
            <div className="space-y-1">
              <h3 className={`text-base font-bold ${theme.heading}`}>
                {isLikedBoard ? 'No Liked Artworks Yet' : 'This Collection Is Empty'}
              </h3>
              <p className={`text-xs ${theme.mutedText}`}>
                {isLikedBoard
                  ? 'Tap the heart button on artworks in the Art Gallery to build your wishlist.'
                  : 'Browse the Art Gallery or your Liked Artworks and click the Bookmark icon to save pieces here.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onExploreGallery}
              className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${theme.accentBtn}`}
            >
              Browse Art Gallery
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((art) => {
              const artId = String(art.id || art._id);
              const memberCols = collections.filter((c) => (c.artworkIds || []).includes(artId));
              return (
                <div
                  key={artId}
                  className={`group border rounded-3xl overflow-hidden flex flex-col justify-between shadow-xl transition ${theme.card} ${theme.cardHover}`}
                >
                  <div>
                    <div
                      onClick={() => onQuickView && onQuickView(art)}
                      className="relative h-56 overflow-hidden bg-slate-950 cursor-pointer"
                    >
                      <img
                        src={art.imageUrl || '/art-fallback.svg'}
                        alt={art.title}
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = '/art-fallback.svg';
                        }}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent" />
                      <div className="absolute top-3 right-3 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenCollectionPicker(art);
                          }}
                          className={`backdrop-blur-md p-2 rounded-xl border transition shadow-lg ${
                            memberCols.length > 0
                              ? isArtist
                                ? 'bg-emerald-700/85 text-white border-emerald-400/50'
                                : 'bg-amber-400/90 text-slate-950 border-amber-300'
                              : 'bg-slate-950/75 text-slate-200 border-white/15 hover:text-white'
                          }`}
                          title="Save to collection"
                        >
                          <Bookmark className={`w-3.5 h-3.5 ${memberCols.length > 0 ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isLikedBoard) {
                              onToggleLike(artId, { silentCollectionHint: true });
                            } else {
                              onRemoveArtworkFromCollection(currentCollection.id, artId);
                            }
                          }}
                          className="backdrop-blur-md bg-slate-950/75 hover:bg-rose-600/85 text-slate-200 hover:text-white p-2 rounded-xl border border-white/15 transition shadow-lg"
                          title={isLikedBoard ? 'Unlike artwork' : 'Remove from collection'}
                        >
                          {isLikedBoard ? (
                            <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
                          ) : (
                            <X className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-[11px] text-slate-100">
                        <span className="backdrop-blur-md bg-slate-950/75 border border-white/15 px-2.5 py-0.5 rounded-lg font-medium">
                          {art.category}
                        </span>
                        {memberCols.length > 0 && (
                          <span className="backdrop-blur-md bg-slate-950/75 border border-white/15 px-2.5 py-0.5 rounded-lg font-semibold">
                            In {memberCols.length} collection{memberCols.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3
                            onClick={() => onQuickView && onQuickView(art)}
                            className={`font-bold text-base cursor-pointer ${theme.heading}`}
                          >
                            {art.title}
                          </h3>
                          <p className={`text-xs ${theme.mutedText}`}>By {art.artist}</p>
                        </div>
                        <span className={`text-base font-black tabular-nums shrink-0 ${theme.accentText}`}>
                          {formatPrice(art.price)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="p-5 pt-0 space-y-2">
                    <button
                      type="button"
                      onClick={() => onOpenCollectionPicker(art)}
                      className={`w-full py-2 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${theme.secondaryBtn}`}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${theme.accentText}`} />
                      {memberCols.length > 0 ? 'Manage Collections' : 'Save to a Collection'}
                    </button>

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => onQuickView && onQuickView(art)}
                        className={`py-2 rounded-xl text-[11px] font-semibold border transition flex items-center justify-center gap-1 ${theme.secondaryBtn}`}
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToCart && onAddToCart(art)}
                        className={`py-2 rounded-xl text-[11px] font-bold border transition flex items-center justify-center gap-1 ${theme.secondaryBtn}`}
                      >
                        <ShoppingCart className={`w-3.5 h-3.5 ${theme.accentText}`} /> Cart
                      </button>
                      <button
                        type="button"
                        onClick={() => onBuyNow && onBuyNow(art)}
                        className={`py-2 rounded-xl text-[11px] font-extrabold transition flex items-center justify-center gap-1 ${theme.accentBtn}`}
                      >
                        <Zap className="w-3.5 h-3.5" /> Buy
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Collections Overview Grid (Instagram Saved style)
  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
        <div>
          <h2 className={`text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5 ${theme.heading}`}>
            <FolderHeart className={`w-7 h-7 ${theme.accentText}`} /> Wishlist & Collections
          </h2>
          <p className={`text-xs sm:text-sm mt-1 ${theme.mutedText}`}>
            Organize your liked and bookmarked artworks into custom moodboards and collections
          </p>
        </div>

        {/* Create New Collection Form */}
        <form onSubmit={handleCreateSubmit} className="flex w-full md:w-auto gap-2">
          <input
            type="text"
            maxLength={60}
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            placeholder="New collection name..."
            className={`flex-1 md:w-56 border rounded-xl px-3.5 py-2 text-xs focus:outline-none transition ${theme.input}`}
          />
          <button
            type="submit"
            disabled={!newCollectionName.trim()}
            className={`px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-45 transition flex items-center gap-1.5 shrink-0 ${theme.accentBtn}`}
          >
            <Plus className="w-4 h-4" /> New Collection
          </button>
        </form>
      </div>

      {/* Collections Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {/* Default "All Liked" Card */}
        <div
          onClick={() => setActiveCollectionId('all-liked')}
          className={`group border rounded-3xl overflow-hidden cursor-pointer shadow-xl transition-all hover:-translate-y-1 ${theme.card} ${theme.cardHover}`}
        >
          <CollageThumbnail items={likedItems} isArtist={isArtist} fallbackIcon="heart" />
          <div className="p-4 flex items-center justify-between">
            <div>
              <h3 className={`font-bold text-sm sm:text-base flex items-center gap-2 ${theme.heading}`}>
                <Heart className="w-4 h-4 fill-rose-500 text-rose-500" /> All Liked Artworks
              </h3>
              <p className={`text-xs mt-0.5 ${theme.mutedText}`}>
                {likedItems.length} liked piece{likedItems.length === 1 ? '' : 's'} · Tap to organize into collections
              </p>
            </div>
          </div>
        </div>

        {/* Custom Collections Cards */}
        {collections.map((col) => {
          const colItems = getCollectionItems(col);
          const isEditing = editingColId === col.id;
          return (
            <div
              key={col.id}
              onClick={() => {
                if (!isEditing) setActiveCollectionId(col.id);
              }}
              className={`group border rounded-3xl overflow-hidden cursor-pointer shadow-xl transition-all hover:-translate-y-1 ${theme.card} ${theme.cardHover}`}
            >
              <CollageThumbnail items={colItems} isArtist={isArtist} fallbackIcon="bookmark" />
              <div className="p-4 flex items-center justify-between gap-2">
                {isEditing ? (
                  <form
                    onClick={(e) => e.stopPropagation()}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = renameDraft.trim();
                      if (trimmed) {
                        onRenameCollection(col.id, trimmed);
                      }
                      setEditingColId('');
                    }}
                    className="flex items-center gap-1.5 flex-1"
                  >
                    <input
                      type="text"
                      maxLength={60}
                      autoFocus
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      className={`flex-1 border rounded-lg px-2.5 py-1 text-xs font-semibold focus:outline-none ${theme.input}`}
                    />
                    <button
                      type="submit"
                      className={`p-1.5 rounded-lg ${theme.accentBtn}`}
                      title="Save name"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingColId('')}
                      className={`p-1.5 rounded-lg border ${theme.secondaryBtn}`}
                      title="Cancel"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0">
                      <h3 className={`font-bold text-sm sm:text-base truncate ${theme.heading}`}>
                        {col.name}
                      </h3>
                      <p className={`text-xs mt-0.5 ${theme.mutedText}`}>
                        {colItems.length} saved piece{colItems.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1 shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setRenameDraft(col.name);
                          setEditingColId(col.id);
                        }}
                        className={`p-1.5 rounded-lg border transition ${theme.secondaryBtn}`}
                        title="Rename collection"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCollection(col.id)}
                        className={`p-1.5 rounded-lg border transition ${
                          isArtist
                            ? 'bg-[#faf6f0] hover:bg-rose-50 text-stone-600 hover:text-rose-700 border-stone-300'
                            : 'bg-slate-800 hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 border-slate-700'
                        }`}
                        title="Delete collection"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
