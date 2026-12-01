import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquare,
  Send,
  Search,
  MapPin,
  ArrowLeft,
  Eye,
  RefreshCw,
  Palette,
  Inbox
} from 'lucide-react';

const STARTER_QUESTIONS = [
  'Is framing included with this artwork?',
  'Can I visit your studio to view it in person?',
  'How will this piece be packed and delivered?'
];

export default function InquiriesView({
  inquiries = [],
  selectedInquiryId = null,
  onSelectInquiry,
  onSendMessage,
  onOpenArtwork,
  onExploreGallery,
  onRefresh,
  currentUser,
  isArtist = false,
  isLoading = false,
  mobileShowChat = false,
  onBackToList
}) {
  const [threadSearch, setThreadSearch] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'unread'
  const [draftText, setDraftText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const messagesEndRef = useRef(null);

  const formatPrice = (price) => `₹${Number(price || 0).toLocaleString('en-IN')}`;

  const formatShortTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getUnreadCount = (thread) => {
    if (!thread) return 0;
    if (thread.viewerIsArtist && !thread.viewerIsBuyer) {
      return Number(thread.unreadForArtist || 0);
    }
    if (thread.viewerIsBuyer && !thread.viewerIsArtist) {
      return Number(thread.unreadForBuyer || 0);
    }
    return isArtist ? Number(thread.unreadForArtist || 0) : Number(thread.unreadForBuyer || 0);
  };

  const selectedThread =
    inquiries.find((t) => (t.id || t._id) === selectedInquiryId) || inquiries[0] || null;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedThread?.id, selectedThread?.messages?.length]);

  const filteredThreads = inquiries.filter((thread) => {
    const unread = getUnreadCount(thread);
    if (filterMode === 'unread' && unread === 0) return false;
    const q = threadSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (thread.artworkTitle || '').toLowerCase().includes(q) ||
      (thread.artworkDescription || '').toLowerCase().includes(q) ||
      (thread.artistName || '').toLowerCase().includes(q) ||
      (thread.buyerName || '').toLowerCase().includes(q) ||
      (thread.lastMessageText || '').toLowerCase().includes(q)
    );
  });

  const totalUnread = inquiries.reduce((sum, t) => sum + getUnreadCount(t), 0);

  const viewerRoleForThread = (thread) => {
    if (!thread) return isArtist ? 'artist' : 'buyer';
    if (thread.viewerIsArtist && !thread.viewerIsBuyer) return 'artist';
    if (thread.viewerIsBuyer && !thread.viewerIsArtist) return 'buyer';
    return isArtist ? 'artist' : 'buyer';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = draftText.trim();
    if (!trimmed || !selectedThread || isSending) return;
    setSendError('');
    setIsSending(true);
    const activeId = selectedThread.id || selectedThread._id;
    const roleForSend = viewerRoleForThread(selectedThread);
    const result = await onSendMessage(activeId, trimmed, roleForSend);
    setIsSending(false);
    if (result?.ok) {
      setDraftText('');
    } else {
      setSendError(result?.message || 'Could not send message. Please try again.');
    }
  };

  const handleManualRefresh = async () => {
    if (!onRefresh || isRefreshing) return;
    setIsRefreshing(true);
    await onRefresh();
    setIsRefreshing(false);
  };

  const styles = isArtist
    ? {
        heading: 'text-stone-900',
        muted: 'text-stone-500',
        body: 'text-stone-700',
        shell: 'bg-white border-stone-200 shadow-xl shadow-stone-900/5',
        sidebar: 'bg-[#fbf8f3] border-stone-200',
        input: 'bg-white border-stone-300 text-stone-900 placeholder:text-stone-400 focus:border-emerald-700',
        filterShell: 'bg-[#efe8dc] border-stone-300',
        filterActive: 'bg-emerald-700 text-white shadow-sm',
        filterIdle: 'text-stone-600 hover:text-stone-900',
        threadActive: 'bg-white border-emerald-700/50 shadow-sm',
        threadIdle: 'bg-transparent border-transparent hover:bg-white/80 hover:border-stone-200',
        unreadBadge: 'bg-emerald-700 text-white',
        headerPane: 'bg-[#fbf8f3] border-stone-200',
        innerBox: 'bg-[#faf6f0] border-stone-200',
        accentText: 'text-emerald-700',
        accentBtn: 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-md shadow-emerald-700/20',
        secondaryBtn: 'bg-white hover:bg-stone-100 text-stone-800 border-stone-300',
        myBubble: 'bg-emerald-700 text-white shadow-sm',
        myBubbleTime: 'text-emerald-100/80',
        otherBubble: 'bg-[#faf6f0] border border-stone-200 text-stone-800',
        otherBubbleTime: 'text-stone-500',
        divider: 'border-stone-200',
        chipBtn: 'bg-white hover:bg-emerald-50 text-stone-700 border-stone-300 hover:border-emerald-700/40'
      }
    : {
        heading: 'text-slate-100',
        muted: 'text-slate-400',
        body: 'text-slate-300',
        shell: 'bg-slate-900/90 border-slate-800 shadow-2xl',
        sidebar: 'bg-slate-950/60 border-slate-800',
        input: 'bg-slate-950 border-slate-800 text-slate-100 placeholder:text-slate-500 focus:border-amber-400',
        filterShell: 'bg-slate-900 border-slate-800',
        filterActive: 'bg-amber-400 text-slate-950 shadow-sm',
        filterIdle: 'text-slate-400 hover:text-slate-200',
        threadActive: 'bg-slate-900 border-amber-400/50 shadow-md',
        threadIdle: 'bg-transparent border-transparent hover:bg-slate-900/60 hover:border-slate-800',
        unreadBadge: 'bg-amber-400 text-slate-950',
        headerPane: 'bg-slate-950/70 border-slate-800',
        innerBox: 'bg-slate-950 border-slate-800',
        accentText: 'text-amber-400',
        accentBtn: 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-md shadow-amber-400/20',
        secondaryBtn: 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700',
        myBubble: 'bg-amber-400 text-slate-950 shadow-md shadow-amber-400/15',
        myBubbleTime: 'text-slate-950/70',
        otherBubble: 'bg-slate-950 border border-slate-800 text-slate-200',
        otherBubbleTime: 'text-slate-500',
        divider: 'border-slate-800',
        chipBtn: 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800 hover:border-amber-400/40'
      };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className={`text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5 ${styles.heading}`}>
            <MessageSquare className={`w-6 h-6 ${styles.accentText}`} />
            {isArtist ? 'Studio Inquiries' : 'Artwork Inquiries'}
          </h2>
          <p className={`text-xs sm:text-sm mt-1 ${styles.muted}`}>
            {isArtist
              ? `Direct questions from collectors about your artworks · Signed in as ${currentUser?.name || 'Artist'}`
              : `Direct conversations with local artists about original works · Signed in as ${currentUser?.name || 'Buyer'}`}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className={`text-xs font-medium tabular-nums ${styles.muted}`}>
            {inquiries.length} {inquiries.length === 1 ? 'Thread' : 'Threads'}
            {totalUnread > 0 ? ` · ${totalUnread} Unread` : ''}
          </span>
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5 ${styles.secondaryBtn}`}
            title="Check for new messages"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Empty State when user has zero conversations */}
      {!isLoading && inquiries.length === 0 ? (
        <div className={`border rounded-3xl p-10 sm:p-14 text-center space-y-4 max-w-xl mx-auto ${styles.shell}`}>
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mx-auto border ${styles.innerBox}`}>
            <Inbox className={`w-6 h-6 ${styles.accentText}`} />
          </div>
          <div className="space-y-1.5">
            <h3 className={`text-lg font-bold ${styles.heading}`}>No Artwork Inquiries Yet</h3>
            <p className={`text-xs sm:text-sm leading-relaxed max-w-md mx-auto ${styles.muted}`}>
              {isArtist
                ? `When collectors click Inquiry on artworks belonging to ${currentUser?.name || 'your studio'}, their questions will appear right here for you to answer.`
                : 'Click the Inquiry button on any artwork in the Art Gallery to start a direct chat with the artist.'}
            </p>
          </div>
          {onExploreGallery && (
            <button
              type="button"
              onClick={onExploreGallery}
              className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition inline-flex items-center gap-2 ${styles.accentBtn}`}
            >
              <Palette className="w-4 h-4" /> Browse Art Gallery
            </button>
          )}
        </div>
      ) : (
        /* Split-Pane Multi-Chat Workspace */
        <div className={`border rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 lg:h-[650px] ${styles.shell}`}>
          {/* LEFT PANE: Thread List */}
          <aside
            className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r flex flex-col min-h-[340px] lg:min-h-0 ${styles.sidebar} ${
              mobileShowChat ? 'hidden lg:flex' : 'flex'
            }`}
          >
            {/* Search & Unread Filter */}
            <div className={`p-3.5 border-b space-y-2.5 ${styles.divider}`}>
              <div className="relative">
                <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${styles.muted}`} />
                <input
                  type="text"
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                  placeholder="Search artwork, artist, or topic..."
                  className={`w-full border rounded-xl pl-8 pr-3 py-2 text-xs focus:outline-none transition ${styles.input}`}
                />
              </div>

              <div className={`flex items-center gap-1 p-1 rounded-xl border w-fit ${styles.filterShell}`}>
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition whitespace-nowrap ${
                    filterMode === 'all' ? styles.filterActive : styles.filterIdle
                  }`}
                >
                  All ({inquiries.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('unread')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition whitespace-nowrap tabular-nums ${
                    filterMode === 'unread' ? styles.filterActive : styles.filterIdle
                  }`}
                >
                  Unread ({totalUnread})
                </button>
              </div>
            </div>

            {/* Thread List Items */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
              {isLoading && inquiries.length === 0 ? (
                <div className={`p-6 text-center text-xs ${styles.muted}`}>
                  Loading your inquiries...
                </div>
              ) : filteredThreads.length === 0 ? (
                <div className={`p-6 text-center text-xs ${styles.muted}`}>
                  No matching conversations found.
                </div>
              ) : (
                filteredThreads.map((thread) => {
                  const tid = thread.id || thread._id;
                  const isSelected = (selectedThread?.id || selectedThread?._id) === tid;
                  const unread = getUnreadCount(thread);
                  const roleInThread = viewerRoleForThread(thread);
                  const counterpartLabel =
                    roleInThread === 'artist'
                      ? `Buyer: ${thread.buyerName}`
                      : `Artist: ${thread.artistName}`;

                  return (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => {
                        setSendError('');
                        if (onSelectInquiry) onSelectInquiry(tid);
                      }}
                      className={`w-full text-left p-3 rounded-2xl border transition flex items-start gap-3 ${
                        isSelected ? styles.threadActive : styles.threadIdle
                      }`}
                    >
                      <img
                        src={thread.artworkImageUrl || '/art-fallback.svg'}
                        alt={thread.artworkTitle}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = '/art-fallback.svg';
                        }}
                        className="w-14 h-14 rounded-xl object-cover bg-slate-950 shrink-0 border border-white/10"
                      />

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className={`text-xs sm:text-sm font-bold truncate ${styles.heading}`}>
                            {thread.artworkTitle}
                          </h3>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {unread > 0 && (
                              <span
                                className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full leading-none tabular-nums ${styles.unreadBadge}`}
                              >
                                {unread}
                              </span>
                            )}
                            <span className={`text-[10px] tabular-nums ${styles.muted}`}>
                              {formatShortTime(thread.lastMessageAt || thread.updatedAt)}
                            </span>
                          </div>
                        </div>

                        <p className={`text-[11px] font-medium truncate ${styles.accentText}`}>
                          {counterpartLabel}
                        </p>

                        {thread.artworkDescription && (
                          <p className={`text-[11px] line-clamp-1 ${styles.muted}`}>
                            {thread.artworkDescription}
                          </p>
                        )}

                        <p className={`text-[11px] truncate ${unread > 0 ? `font-semibold ${styles.heading}` : styles.muted}`}>
                          {thread.lastMessageText || 'No messages yet — ask your question'}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* RIGHT PANE: Selected Chat Workspace */}
          <section
            className={`lg:col-span-8 flex flex-col min-h-[520px] lg:min-h-0 ${
              mobileShowChat ? 'flex' : 'hidden lg:flex'
            }`}
          >
            {selectedThread ? (
              <>
                {/* Mobile Back Bar */}
                <div className={`lg:hidden px-4 py-2.5 border-b flex items-center justify-between ${styles.headerPane}`}>
                  <button
                    type="button"
                    onClick={onBackToList}
                    className={`inline-flex items-center gap-1.5 text-xs font-bold ${styles.accentText}`}
                  >
                    <ArrowLeft className="w-4 h-4" /> All Inquiries
                  </button>
                  <span className={`text-[11px] font-medium truncate max-w-[200px] ${styles.muted}`}>
                    {selectedThread.artworkTitle}
                  </span>
                </div>

                {/* Artwork Details Header */}
                <div className={`p-4 sm:px-6 sm:py-4 border-b space-y-2.5 ${styles.headerPane}`}>
                  <div className="flex items-start gap-3.5">
                    <img
                      src={selectedThread.artworkImageUrl || '/art-fallback.svg'}
                      alt={selectedThread.artworkTitle}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = '/art-fallback.svg';
                      }}
                      className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover bg-slate-950 shrink-0 border border-white/10"
                    />

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className={`text-sm sm:text-base font-extrabold truncate ${styles.heading}`}>
                            {selectedThread.artworkTitle}
                          </h3>
                          <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] ${styles.muted}`}>
                            <span>
                              {viewerRoleForThread(selectedThread) === 'artist'
                                ? `Buyer: ${selectedThread.buyerName}`
                                : `Artist: ${selectedThread.artistName}`}
                            </span>
                            {selectedThread.artworkCategory && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{selectedThread.artworkCategory}</span>
                              </>
                            )}
                            {selectedThread.artworkMedium && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{selectedThread.artworkMedium}</span>
                              </>
                            )}
                            {selectedThread.artworkLocation && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className={`w-3 h-3 ${styles.accentText}`} />
                                  {selectedThread.artworkLocation}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          {Number(selectedThread.artworkPrice) > 0 && (
                            <span className={`text-sm sm:text-base font-black tabular-nums ${styles.accentText}`}>
                              {formatPrice(selectedThread.artworkPrice)}
                            </span>
                          )}
                          {onOpenArtwork && (
                            <button
                              type="button"
                              onClick={() => onOpenArtwork(selectedThread)}
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition inline-flex items-center gap-1 whitespace-nowrap ${styles.secondaryBtn}`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">View Art</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {selectedThread.artworkDescription && (
                        <p className={`text-xs leading-relaxed line-clamp-2 ${styles.body}`}>
                          {selectedThread.artworkDescription}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Message History Stream */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3.5">
                  {(!selectedThread.messages || selectedThread.messages.length === 0) ? (
                    <div className={`border rounded-2xl p-6 text-center space-y-3 my-4 ${styles.innerBox}`}>
                      <p className={`text-xs sm:text-sm font-semibold ${styles.heading}`}>
                        {viewerRoleForThread(selectedThread) === 'artist'
                          ? `Waiting for ${selectedThread.buyerName} to send a question.`
                          : `Start your conversation with ${selectedThread.artistName}`}
                      </p>
                      <p className={`text-xs max-w-md mx-auto ${styles.muted}`}>
                        {viewerRoleForThread(selectedThread) === 'artist'
                          ? 'You can also send a welcoming note to share availability or studio viewing details.'
                          : 'Ask about framing, provenance, custom sizes, or viewing the artwork at the studio. Your message goes directly to the artist.'}
                      </p>
                      {viewerRoleForThread(selectedThread) === 'buyer' && (
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                          {STARTER_QUESTIONS.map((q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => setDraftText(q)}
                              className={`text-[11px] font-medium px-3 py-1.5 rounded-xl border transition ${styles.chipBtn}`}
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    selectedThread.messages.map((msg) => {
                      const myRole = viewerRoleForThread(selectedThread);
                      const isMine =
                        msg.senderRole === myRole ||
                        (String(msg.senderId) === String(currentUser?.id) && msg.senderRole === myRole);
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[82%] sm:max-w-[75%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm leading-relaxed space-y-1 ${
                              isMine
                                ? `${styles.myBubble} rounded-br-sm`
                                : `${styles.otherBubble} rounded-bl-sm`
                            }`}
                          >
                            {!isMine && (
                              <div className={`text-[10px] font-bold ${styles.accentText}`}>
                                {msg.senderName} · {msg.senderRole === 'artist' ? 'Artist' : 'Buyer'}
                              </div>
                            )}
                            <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                            <div
                              className={`text-[10px] tabular-nums ${
                                isMine ? `${styles.myBubbleTime} text-right` : styles.otherBubbleTime
                              }`}
                            >
                              {formatShortTime(msg.createdAt)}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}

                  {sendError && (
                    <div className="bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs px-3.5 py-2.5 rounded-xl">
                      {sendError}
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>

                {/* Reply Composer */}
                <form
                  onSubmit={handleSubmit}
                  className={`p-3.5 sm:px-5 border-t flex items-center gap-2.5 ${styles.headerPane}`}
                >
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder={
                      viewerRoleForThread(selectedThread) === 'artist'
                        ? `Reply to ${selectedThread.buyerName} about "${selectedThread.artworkTitle}"...`
                        : `Ask ${selectedThread.artistName} about "${selectedThread.artworkTitle}"...`
                    }
                    maxLength={2000}
                    disabled={isSending}
                    className={`flex-1 border rounded-xl px-3.5 py-2.5 text-xs sm:text-sm focus:outline-none transition disabled:opacity-60 ${styles.input}`}
                  />
                  <button
                    type="submit"
                    disabled={isSending || !draftText.trim()}
                    className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 shrink-0 disabled:opacity-50 ${styles.accentBtn}`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isSending ? 'Sending...' : 'Send'}</span>
                  </button>
                </form>
              </>
            ) : (
              <div className={`flex-1 flex items-center justify-center p-8 text-xs ${styles.muted}`}>
                Select an inquiry from the list to view messages.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
