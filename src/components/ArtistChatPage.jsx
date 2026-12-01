import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  Send,
  MapPin,
  Sparkles,
  ShoppingCart,
  Zap,
  CheckCircle2,
  MessageCircle,
  RefreshCw
} from 'lucide-react';

const QUICK_PROMPTS = [
  'Is framing included with this piece?',
  'Can I visit your studio to view it?',
  'Do you offer custom dimensions?',
  'How will it be packed & delivered?'
];

export default function ArtistChatPage({
  artwork,
  currentUser,
  messages = [],
  onUpdateMessages,
  onBack,
  onAddToCart,
  onBuyNow,
  apiBaseUrl = '/api'
}) {
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const scrollEndRef = useRef(null);

  const formatPrice = (price) => `₹${Number(price).toLocaleString('en-IN')}`;

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  if (!artwork) {
    return (
      <div className="max-w-xl mx-auto bg-slate-900/90 border border-slate-800 rounded-3xl p-10 text-center space-y-4">
        <p className="text-sm text-slate-400">Select an artwork to start an inquiry chat with the artist.</p>
        <button
          type="button"
          onClick={onBack}
          className="bg-amber-400 hover:bg-amber-300 text-slate-950 px-5 py-2.5 rounded-xl text-xs font-extrabold transition"
        >
          Back to Art Gallery
        </button>
      </div>
    );
  }

  const artId = artwork.id || artwork._id;

  const sendMessage = async (textToSend) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isSending) return;

    setErrorMsg('');
    const userMsg = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
    };

    const nextMessages = [...messages, userMsg];
    onUpdateMessages(artId, nextMessages);
    setInputText('');
    setIsSending(true);

    try {
      const apiMessages = nextMessages.map((m) => ({
        role: m.role,
        text: m.text
      }));

      const res = await fetch(`${apiBaseUrl}/artist-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artwork: {
            title: artwork.title,
            artist: artwork.artist,
            category: artwork.category,
            price: artwork.price,
            medium: artwork.medium,
            dimensions: artwork.dimensions,
            location: artwork.location,
            description: artwork.description
          },
          buyerName: currentUser?.name || 'Collector',
          messages: apiMessages
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.reply) {
        setErrorMsg(data?.message || `Could not reach ${artwork.artist} right now (HTTP ${res.status}).`);
        setIsSending(false);
        return;
      }

      const artistReply = {
        id: `msg-a-${Date.now()}`,
        role: 'model',
        text: data.reply,
        time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
      };

      onUpdateMessages(artId, [...nextMessages, artistReply]);
    } catch (err) {
      setErrorMsg(err?.message || 'Network error while messaging the artist.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage(inputText);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-400 hover:text-amber-400 transition mb-1.5"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Art Gallery
          </button>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-100 tracking-tight flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-amber-400" />
            Artwork Inquiry Chat
          </h1>
        </div>
      </div>

      {/* Compact Two-Column Layout: Artwork Summary + Short Chat Box */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: Compact Artwork Context Card */}
        <div className="lg:col-span-4 bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
          <div className="relative h-44 bg-slate-950">
            <img
              src={artwork.imageUrl}
              alt={artwork.title}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-transparent" />
            <span className="absolute bottom-3 left-3 backdrop-blur-md bg-slate-950/80 border border-white/10 text-amber-400 text-[10px] font-bold px-2.5 py-1 rounded-lg">
              {artwork.category}
            </span>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-100 leading-snug">{artwork.title}</h2>
                <p className="text-xs text-slate-400">By {artwork.artist}</p>
              </div>
              <span className="text-base font-black text-amber-400 tabular-nums shrink-0">
                {formatPrice(artwork.price)}
              </span>
            </div>

            <div className="bg-slate-950/80 border border-slate-800/80 rounded-2xl p-3 space-y-1.5 text-[11px] text-slate-400">
              <div className="flex justify-between">
                <span className="text-slate-500">Medium</span>
                <span className="text-slate-200 font-medium text-right">{artwork.medium}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Dimensions</span>
                <span className="text-slate-200 font-medium tabular-nums">{artwork.dimensions}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">Studio</span>
                <span className="text-slate-200 font-medium flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-amber-400" /> {artwork.location}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onAddToCart && onAddToCart(artwork)}
                className="bg-slate-950 hover:bg-slate-800 text-slate-200 py-2 rounded-xl text-xs font-bold border border-slate-700 transition flex items-center justify-center gap-1.5"
              >
                <ShoppingCart className="w-3.5 h-3.5 text-amber-400" /> Add to Cart
              </button>
              <button
                type="button"
                onClick={() => onBuyNow && onBuyNow(artwork)}
                className="bg-amber-400 hover:bg-amber-300 text-slate-950 py-2 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 shadow-md shadow-amber-400/20"
              >
                <Zap className="w-3.5 h-3.5" /> Buy Now
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT: Artist AI Chat Panel */}
        <div className="lg:col-span-8 bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl flex flex-col h-[540px]">
          {/* Artist Chat Top Bar */}
          <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-amber-300 text-slate-950 font-black text-sm flex items-center justify-center shadow-md shadow-amber-500/20">
                {artwork.artist.charAt(0)}
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold text-slate-100">{artwork.artist}</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                <p className="text-[11px] text-slate-400">
                  {artwork.location} · Studio Assistant
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-full">
              <Sparkles className="w-3 h-3" /> AI Artist Chat
            </span>
          </div>

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm leading-relaxed space-y-1 ${
                      isUser
                        ? 'bg-amber-400 text-slate-950 font-medium rounded-br-sm shadow-md shadow-amber-400/15'
                        : 'bg-slate-950 border border-slate-800 text-slate-200 rounded-bl-sm'
                    }`}
                  >
                    <p>{msg.text}</p>
                    <div
                      className={`text-[10px] ${
                        isUser ? 'text-slate-950/70 text-right' : 'text-slate-500'
                      }`}
                    >
                      {msg.time}
                    </div>
                  </div>
                </div>
              );
            })}

            {isSending && (
              <div className="flex justify-start">
                <div className="bg-slate-950 border border-slate-800 text-slate-400 rounded-2xl rounded-bl-sm px-4 py-2.5 text-xs flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
                  <span>{artwork.artist} is typing...</span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs px-3.5 py-2.5 rounded-xl">
                {errorMsg}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* Quick Question Chips */}
          <div className="px-4 py-2 border-t border-slate-800/70 bg-slate-950/40 flex gap-2 overflow-x-auto scrollbar-none">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isSending}
                onClick={() => sendMessage(q)}
                className="shrink-0 text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-amber-300 border border-slate-800 hover:border-amber-400/40 px-3 py-1.5 rounded-xl transition disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Message Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="p-3.5 border-t border-slate-800 bg-slate-950/80 flex items-center gap-2.5"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={`Ask ${artwork.artist} about "${artwork.title}"...`}
              disabled={isSending}
              className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400 transition disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isSending || !inputText.trim()}
              className="bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 px-4 py-2.5 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 shadow-md shadow-amber-400/20 shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
