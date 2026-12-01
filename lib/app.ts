import express, { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { User, Artwork, CustomRequest, Auction, Inquiry } from './models.js';

dotenv.config();

// Fail fast if MongoDB is offline instead of buffering queries indefinitely
mongoose.set('bufferCommands', false);

const app = express();
app.set('trust proxy', 1);
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const MONGO_URI = (process.env.MONGO_URI || '').trim();
const SESSION_COOKIE_NAME = 'artisanhub_token';

function cleanEnvVal(val?: string): string {
  return (val || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

function getMsg91Config() {
  const widgetId = cleanEnvVal(
    process.env.MSG91_WIDGET_ID ||
      process.env.VITE_MSG91_WIDGET_ID ||
      process.env.OTP_WIDGET_ID ||
      process.env.WIDGET_ID
  );
  const tokenAuth = cleanEnvVal(
    process.env.MSG91_TOKEN_AUTH ||
      process.env.VITE_MSG91_TOKEN_AUTH ||
      process.env.MSG91_AUTH_TOKEN ||
      process.env.TOKEN_AUTH ||
      process.env.MSG91_TOKEN
  );
  const authkey = cleanEnvVal(
    process.env.MSG91_AUTHKEY ||
      process.env.MSG91_AUTH_KEY ||
      process.env.MSG91_API_KEY ||
      process.env.AUTHKEY
  );
  return { widgetId, tokenAuth, authkey };
}

const GEOCODE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days cache TTL
const NOMINATIM_MIN_INTERVAL_MS = 1100; // Respect OpenStreetMap Nominatim max 1 req/sec policy
const NOMINATIM_USER_AGENT = 'ArtisanHub/1.0 (https://artisanhub.local; hyper-local-art-marketplace)';

interface CachedGeocodeResult {
  lat: number;
  lng: number;
  roughLat: number;
  roughLng: number;
  roughLocationLabel: string;
  cachedAt: number;
}

const geocodeMemoryCache = new Map<string, CachedGeocodeResult>();
const geocodeInFlight = new Map<
  string,
  Promise<
    | {
        ok: true;
        lat: number;
        lng: number;
        roughLat: number;
        roughLng: number;
        roughLocationLabel: string;
        roughGeoUpdatedAt: Date;
      }
    | { ok: false; rateLimited?: boolean; message: string }
  >
>();

let lastNominatimCallAt = 0;
let nominatimQueue: Promise<void> = Promise.resolve();

function scheduleNominatim<T>(fn: () => Promise<T>): Promise<T> {
  const run = nominatimQueue.then(async () => {
    const waitMs = Math.max(0, NOMINATIM_MIN_INTERVAL_MS - (Date.now() - lastNominatimCallAt));
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    lastNominatimCallAt = Date.now();
    return fn();
  });
  nominatimQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

// Round coordinates to ~275m neighborhood centroid granularity to preserve artist privacy
function toRoughCoord(value: number): number {
  return Math.round(value * 400) / 400;
}

function isRoughGeoFresh(record: {
  roughLat?: number | null;
  roughLng?: number | null;
  roughGeoUpdatedAt?: Date | string | null;
}): boolean {
  if (typeof record.roughLat !== 'number' || typeof record.roughLng !== 'number') return false;
  if (!Number.isFinite(record.roughLat) || !Number.isFinite(record.roughLng)) return false;
  if (!record.roughGeoUpdatedAt) return false;
  const ts = new Date(record.roughGeoUpdatedAt).getTime();
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts < GEOCODE_CACHE_TTL_MS;
}

async function geocodeRoughLocation(rawLocation: string): Promise<
  | {
      ok: true;
      lat: number;
      lng: number;
      roughLat: number;
      roughLng: number;
      roughLocationLabel: string;
      roughGeoUpdatedAt: Date;
    }
  | { ok: false; rateLimited?: boolean; message: string }
> {
  const cleanLocation = String(rawLocation || '').trim().slice(0, 200);
  if (!cleanLocation || cleanLocation.length < 2) {
    return { ok: false, message: 'Location string is empty or too short.' };
  }

  // Avoid passing raw coordinate pairs to forward geocoding
  if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(cleanLocation)) {
    return { ok: false, message: 'Please provide a neighborhood or city name rather than raw coordinates.' };
  }

  const cacheKey = cleanLocation.toLowerCase();
  const cached = geocodeMemoryCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < GEOCODE_CACHE_TTL_MS) {
    return {
      ok: true,
      lat: cached.lat,
      lng: cached.lng,
      roughLat: cached.roughLat,
      roughLng: cached.roughLng,
      roughLocationLabel: cached.roughLocationLabel,
      roughGeoUpdatedAt: new Date(cached.cachedAt)
    };
  }

  const existingPromise = geocodeInFlight.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async () => {
    try {
      const fetchCandidate = async (queryStr: string) =>
        scheduleNominatim(async () => {
          const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
            queryStr
          )}&limit=1&addressdetails=1&viewbox=77.35,13.20,77.85,12.75&bounded=0`;
          const res = await fetch(url, {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'Accept-Language': 'en',
              'User-Agent': NOMINATIM_USER_AGENT
            }
          });
          if (res.status === 429) {
            return { rateLimited: true as const, items: [] as any[] };
          }
          if (!res.ok) {
            return { rateLimited: false as const, items: [] as any[] };
          }
          const items = (await res.json().catch(() => [])) as any[];
          return { rateLimited: false as const, items: Array.isArray(items) ? items : [] };
        });

      let result = await fetchCandidate(cleanLocation);
      if (result.rateLimited) {
        return {
          ok: false as const,
          rateLimited: true,
          message: 'OpenStreetMap geocoding is temporarily busy. Please wait a moment and try again.'
        };
      }

      // If bare neighborhood name didn't match, try stripping common suffixes like "Local"
      if (result.items.length === 0 && /\blocal\b/i.test(cleanLocation)) {
        const simplified = cleanLocation.replace(/\blocal\b/gi, '').trim();
        if (simplified.length >= 2) {
          result = await fetchCandidate(simplified);
        }
      }

      const first = result.items[0];
      const lat = Number(first?.lat);
      const lng = Number(first?.lon);

      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const now = Date.now();
        const entry: CachedGeocodeResult = {
          lat,
          lng,
          roughLat: toRoughCoord(lat),
          roughLng: toRoughCoord(lng),
          roughLocationLabel: String(first?.display_name || cleanLocation),
          cachedAt: now
        };
        geocodeMemoryCache.set(cacheKey, entry);
        return {
          ok: true as const,
          lat: entry.lat,
          lng: entry.lng,
          roughLat: entry.roughLat,
          roughLng: entry.roughLng,
          roughLocationLabel: entry.roughLocationLabel,
          roughGeoUpdatedAt: new Date(now)
        };
      }

      return {
        ok: false as const,
        message: 'Could not locate that neighborhood on OpenStreetMap. Try including the city name (e.g., "Indiranagar, Bengaluru").'
      };
    } catch (err: any) {
      return {
        ok: false as const,
        message: err?.message || 'Network error reaching OpenStreetMap Nominatim.'
      };
    }
  })();

  geocodeInFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    geocodeInFlight.delete(cacheKey);
  }
}

app.use(express.json());

interface AuthUser {
  id: string;
  name: string;
  role: string;
  specialization?: string;
}

function parseCookie(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return '';
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return '';
}

function signSessionToken(user: { id: string; name: string; role: string }): string {
  return jwt.sign(
    { id: String(user.id), name: String(user.name || ''), role: String(user.role || 'buyer') },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function setAuthCookie(res: Response, req: Request, token: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'Max-Age=604800'
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearAuthCookie(res: Response, req: Request) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0'
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function verifyMutationOrigin(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function getAuthenticatedUser(req: Request): Promise<AuthUser | null> {
  const authHeader = req.headers.authorization || '';
  let token = '';
  let fromCookie = false;

  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    token = parseCookie(req.headers.cookie, SESSION_COOKIE_NAME);
    fromCookie = Boolean(token);
  }

  if (!token) return null;
  if (fromCookie && !verifyMutationOrigin(req)) return null;

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { id?: string; name?: string; role?: string };
    if (!decoded?.id) return null;

    const uid = String(decoded.id);
    if (uid === 'usr-101' || uid === 'usr-art-1') {
      const storedDemo = demoProfileOverrides.get(uid);
      return {
        id: uid,
        name: storedDemo?.name || decoded.name || (uid === 'usr-art-1' ? 'Rohan Verma' : 'Ananya Sharma'),
        role: decoded.role || (uid === 'usr-art-1' ? 'artist' : 'buyer'),
        specialization:
          storedDemo?.specialization ||
          (uid === 'usr-art-1' ? 'Oil Painting & Palette Knife' : undefined)
      };
    }

    const ready = await ensureMongoReady();
    if (!ready) {
      const memUser = memStore.users.find((u) => String(u.id) === uid);
      return {
        id: uid,
        name: memUser?.name || decoded.name || '',
        role: memUser?.role || decoded.role || 'buyer',
        specialization: memUser?.specialization || 'Fine Arts'
      };
    }

    if (mongoose.Types.ObjectId.isValid(uid)) {
      const dbUser = await User.findById(uid).select('name role specialization');
      if (dbUser) {
        return {
          id: uid,
          name: dbUser.name || decoded.name || '',
          role: dbUser.role || decoded.role || 'buyer',
          specialization: dbUser.specialization || 'Fine Arts'
        };
      }
    }

    return {
      id: uid,
      name: decoded.name || '',
      role: decoded.role || 'buyer'
    };
  } catch {
    return null;
  }
}

const DEFAULT_ARTWORK_IMAGE =
  'https://images.unsplash.com/photo-1547891654-e66ed7ebb968?auto=format&fit=crop&w=800&q=80';
const DEFAULT_AUCTION_IMAGE =
  'https://images.unsplash.com/photo-1582555172866-f73bb12a2ab3?auto=format&fit=crop&w=800&q=80';

function normalizeArtworkImageUrl(rawUrl?: string, fallback = DEFAULT_ARTWORK_IMAGE): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return fallback;

  // Unwrap Google Images search result links (?imgurl=...) to the actual image URL
  if (/google\.[^/]+\/imgres/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const inner = parsed.searchParams.get('imgurl');
      if (inner && /^https?:\/\//i.test(inner)) {
        return inner;
      }
    } catch {
      // fall through
    }
  }

  // Replace known 404 Unsplash URLs from earlier seed templates
  if (trimmed.includes('photo-1579783902614-a3fb3927b675')) {
    return DEFAULT_ARTWORK_IMAGE;
  }
  if (trimmed.includes('photo-1561839561-b13bcfe95249')) {
    return DEFAULT_AUCTION_IMAGE;
  }

  if (/^(https?:\/\/|\/|data:image\/)/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

const SEED_ARTISTS = [
  {
    id: 'usr-art-1',
    name: 'Rohan Verma',
    role: 'artist',
    location: 'Indiranagar, Bengaluru',
    specialization: 'Oil Painting & Palette Knife',
    bio: 'Master oil painter and heritage clay sculptor in Bengaluru with 12+ years of artisanal craft experience.',
    profileImage: '',
    isVerified: true
  },
  {
    id: 'usr-art-2',
    name: 'Priya Nair',
    role: 'artist',
    location: 'Koramangala, Bengaluru',
    specialization: 'Terracotta & Heritage Sculpture',
    bio: 'Master heritage sculptor crafting eco-friendly terracotta works using kiln-fired riverbed clay.',
    profileImage: '',
    isVerified: true
  },
  {
    id: 'usr-art-3',
    name: 'Arjun Das',
    role: 'artist',
    location: 'Jayanagar, Bengaluru',
    specialization: 'Charcoal & Monochrome Sketching',
    bio: 'Urban sketcher documenting historic South Bengaluru markets with expressive charcoal and archival paper.',
    profileImage: '',
    isVerified: true
  },
  {
    id: 'usr-art-4',
    name: 'Kavya Rao',
    role: 'artist',
    location: 'Whitefield, Bengaluru',
    specialization: 'Digital Illustration & Giclée Prints',
    bio: 'Contemporary digital artist blending futuristic cityscapes with traditional Indian architectural roots.',
    profileImage: '',
    isVerified: true
  },
  {
    id: 'usr-art-5',
    name: 'Suresh Hegde',
    role: 'artist',
    location: 'HSR Layout, Bengaluru',
    specialization: 'Stoneware Ceramics & Ash Glaze',
    bio: 'Studio potter specializing in high-fired stoneware ceramics glazed with organic indigo and wood ash.',
    profileImage: '',
    isVerified: true
  },
  {
    id: 'usr-art-6',
    name: 'Ananya Deshpande',
    role: 'artist',
    location: 'Sadashivanagar, Bengaluru',
    specialization: 'Hand-Loomed Silk & Textile Art',
    bio: 'Textile artisan weaving botanical-dyed tussar silk tapestries rooted in Karnataka handloom traditions.',
    profileImage: '',
    isVerified: true
  }
];

function findSeedArtist(identifier: string) {
  const clean = String(identifier || '').trim();
  if (!clean) return null;
  return (
    SEED_ARTISTS.find(
      (a) => a.id === clean || a.name.toLowerCase() === clean.toLowerCase()
    ) || null
  );
}

function getArtistSpecializationByNameOrId(artistId?: string, artistName?: string): string {
  const byId = artistId ? findSeedArtist(artistId) : null;
  if (byId) {
    const override = demoProfileOverrides.get(byId.id);
    return override?.specialization || byId.specialization;
  }
  const byName = artistName ? findSeedArtist(artistName) : null;
  if (byName) {
    const override = demoProfileOverrides.get(byName.id);
    return override?.specialization || byName.specialization;
  }
  const memMatch = memStore.users.find(
    (u) =>
      u.role === 'artist' &&
      ((artistId && String(u.id) === String(artistId)) ||
        (artistName && u.name.trim().toLowerCase() === artistName.trim().toLowerCase()))
  );
  return memMatch?.specialization || 'Fine Arts';
}

const SEED_ARTWORKS = [
  {
    title: 'Sunset over Western Ghats',
    artist: 'Rohan Verma',
    artistId: 'usr-art-1',
    artistSpecialization: 'Oil Painting & Palette Knife',
    category: 'Oil Painting',
    price: 12500,
    medium: 'Canvas & Oil',
    dimensions: '24x36 in',
    location: 'Indiranagar, Bengaluru',
    imageUrl: DEFAULT_ARTWORK_IMAGE,
    description:
      'Hand-painted serene sunset depiction of the Western Ghats range using thick palette knife technique with high-grade European pigments.',
    likes: 42,
    featured: true
  },
  {
    title: 'Terracotta Sculpted Mask',
    artist: 'Priya Nair',
    artistId: 'usr-art-2',
    artistSpecialization: 'Terracotta & Heritage Sculpture',
    category: 'Sculpture',
    price: 4500,
    medium: 'Natural Clay & Mineral Glaze',
    dimensions: '12x8 in',
    location: 'Koramangala, Bengaluru',
    imageUrl: 'https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&w=800&q=80',
    description:
      'Traditional eco-friendly terracotta artwork handcrafted locally by master heritage sculptors using kiln-fired riverbed clay.',
    likes: 29,
    featured: false
  },
  {
    title: 'Monochromes of Old Market',
    artist: 'Arjun Das',
    artistId: 'usr-art-3',
    artistSpecialization: 'Charcoal & Monochrome Sketching',
    category: 'Sketch',
    price: 3200,
    medium: 'Charcoal on Archival Paper',
    dimensions: '18x24 in',
    location: 'Jayanagar, Bengaluru',
    imageUrl: 'https://images.unsplash.com/photo-1578926375605-eaf7559b1458?auto=format&fit=crop&w=800&q=80',
    description:
      'Detailed charcoal sketch capturing early morning bustle in historic South Bengaluru bazaar with raw chiaroscuro lighting.',
    likes: 67,
    featured: false
  },
  {
    title: 'Cyberpunk Bengaluru Skyline',
    artist: 'Kavya Rao',
    artistId: 'usr-art-4',
    artistSpecialization: 'Digital Illustration & Giclée Prints',
    category: 'Digital Art',
    price: 8500,
    medium: 'Giclée Print Edition 1/10',
    dimensions: '20x30 in',
    location: 'Whitefield, Bengaluru',
    imageUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=800&q=80',
    description:
      'Futuristic neon digital rendering of tech hubs blended with iconic heritage banyan roots, printed on museum-grade rag paper.',
    likes: 88,
    featured: true
  },
  {
    title: 'Handmade Glazed Ceramic Urn',
    artist: 'Suresh Hegde',
    artistId: 'usr-art-5',
    artistSpecialization: 'Stoneware Ceramics & Ash Glaze',
    category: 'Ceramics',
    price: 6000,
    medium: 'Stoneware Clay & Indigo Ash',
    dimensions: '14x10 in',
    location: 'HSR Layout, Bengaluru',
    imageUrl: 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?auto=format&fit=crop&w=800&q=80',
    description:
      'High-fired stoneware ceramic urn glazed with organic indigo mineral dyes and wood ash reduction firing.',
    likes: 35,
    featured: false
  },
  {
    title: 'Brocade Lotus Tapestry',
    artist: 'Ananya Deshpande',
    artistId: 'usr-art-6',
    artistSpecialization: 'Hand-Loomed Silk & Textile Art',
    category: 'Textile Art',
    price: 11000,
    medium: 'Hand-loomed Tussar Silk',
    dimensions: '30x40 in',
    location: 'Sadashivanagar, Bengaluru',
    imageUrl: 'https://images.unsplash.com/photo-1577083552431-6e5fd01aa342?auto=format&fit=crop&w=800&q=80',
    description:
      'Intricately woven floral motifs using natural botanical madder and indigo dyes on pure heritage silk weave.',
    likes: 54,
    featured: false
  }
];

const SEED_REQUESTS = [
  {
    buyerId: 'usr-aditya-rao',
    buyerName: 'Aditya Rao',
    title: 'Custom Abstract Canvas for Living Room',
    category: 'Modern Art',
    budgetMin: 8000,
    budgetMax: 15000,
    deadline: '2026-11-15',
    location: 'HSR Layout, Bengaluru',
    description:
      'Looking for a blue-gold themed modern abstract art piece (48x36 in) to complement warm indoor ambient lighting.',
    status: 'open',
    bids: [
      {
        id: 'bid-1',
        artistName: 'Rohan Verma',
        amount: 12000,
        daysEst: 8,
        proposal:
          'I can use metallic gold leaf accents over rich deep ultramarine acrylics on premium cotton canvas with a protective matte varnish.',
        status: 'Pending',
        timestamp: '1 day ago'
      }
    ]
  }
];

const SEED_AUCTIONS = [
  {
    title: 'Heritage Brass Sculpted Idol - Edition 1/5',
    artist: 'Master Craft Guild',
    category: 'Limited Edition',
    currentBid: 28000,
    startingBid: 15000,
    endTime: new Date(Date.now() + 86400000),
    imageUrl: DEFAULT_AUCTION_IMAGE,
    bidsCount: 12
  },
  {
    title: 'Gold-Foil Tanjore Painting - Royal Durbar',
    artist: 'Venkatesh S.',
    category: 'Heritage Craft',
    currentBid: 45000,
    startingBid: 25000,
    endTime: new Date(Date.now() + 172800000),
    imageUrl: 'https://images.unsplash.com/photo-1577083552431-6e5fd01aa342?auto=format&fit=crop&w=800&q=80',
    bidsCount: 19
  }
];

// In-memory store fallback when MongoDB is unavailable or unconfigured
interface MemUser {
  id: string;
  phone: string | null;
  email: string | null;
  password: string;
  role: string;
  name: string;
  location: string;
  roughLat: number | null;
  roughLng: number | null;
  roughLocationLabel: string;
  roughGeoUpdatedAt: string | null;
  bio: string;
  specialization: string;
  profileImage?: string;
  isVerified: boolean;
  likedArtworkIds?: string[];
  collections?: Array<{ id: string; name: string; artworkIds: string[]; createdAt: string }>;
}

interface StoredCollection {
  id: string;
  name: string;
  artworkIds: string[];
  createdAt: string;
}

const demoProfileOverrides = new Map<
  string,
  { name?: string; bio?: string; specialization?: string; location?: string; roughLat?: number | null; roughLng?: number | null }
>();
const demoPasswordOverrides = new Map<string, string>();
const demoCollectionsStore = new Map<string, { collections: StoredCollection[]; likedArtworkIds: string[] }>();
const consumedOtpTokens = new Map<string, number>();

function isOtpTokenConsumed(jti?: string): boolean {
  if (!jti) return false;
  const now = Date.now();
  for (const [k, exp] of consumedOtpTokens.entries()) {
    if (exp < now) consumedOtpTokens.delete(k);
  }
  return consumedOtpTokens.has(jti);
}

function consumeOtpToken(jti?: string) {
  if (jti) {
    consumedOtpTokens.set(jti, Date.now() + 20 * 60 * 1000);
  }
}

const memStore = {
  users: [] as MemUser[],
  artworks: SEED_ARTWORKS.map((art, i) => ({
    id: `art-${i + 1}`,
    _id: `art-${i + 1}`,
    ...art,
    roughLat: null as number | null,
    roughLng: null as number | null,
    roughLocationLabel: '',
    roughGeoUpdatedAt: null as string | null,
    createdAt: new Date(Date.now() - i * 60000).toISOString()
  })),
  requests: SEED_REQUESTS.map((req, i) => ({
    id: `req-${i + 1}`,
    _id: `req-${i + 1}`,
    ...req,
    createdAt: new Date(Date.now() - i * 60000).toISOString()
  })),
  auctions: SEED_AUCTIONS.map((auc, i) => ({
    id: `auc-${i + 1}`,
    _id: `auc-${i + 1}`,
    ...auc,
    endTime: auc.endTime.toISOString()
  })),
  inquiries: [] as any[]
};

const cleanDigits = (val: string) => (val || '').replace(/\D/g, '');
const normalizeEmail = (val: string) => (val || '').trim().toLowerCase();

function phoneMatches(storedPhone: string | null, inputPhone: string): boolean {
  if (!storedPhone || !inputPhone) return false;
  if (storedPhone === inputPhone) return true;
  const d1 = cleanDigits(storedPhone);
  const d2 = cleanDigits(inputPhone);
  if (!d1 || !d2) return false;
  const l1 = d1.length >= 10 ? d1.slice(-10) : d1;
  const l2 = d2.length >= 10 ? d2.slice(-10) : d2;
  return l1 === l2;
}

function resolveDatabaseName(): string {
  const raw = (process.env.MONGO_DB_NAME || '').trim();
  if (!raw || raw.includes('://') || /[/\\.\s"$*<>:|?@]/.test(raw)) {
    return 'artisanhub';
  }
  return raw.toLowerCase();
}

let activeDbName = resolveDatabaseName();

const globalForMongo = globalThis as typeof globalThis & {
  __mongoConnectPromise?: Promise<typeof mongoose> | null;
  __mongoSeeded?: boolean;
};

function extractExistingDbCase(err: any): string | null {
  const msg = String(err?.message || err?.errmsg || '');
  const match = msg.match(/already have:\s*\[([^\]]+)\]/i);
  return match?.[1]?.trim() || null;
}

async function seedIfEmpty() {
  if (globalForMongo.__mongoSeeded || mongoose.connection.readyState !== 1) return;
  try {
    const artCount = await Artwork.countDocuments();
    if (artCount === 0) {
      await Artwork.insertMany(SEED_ARTWORKS);
    }
    const reqCount = await CustomRequest.countDocuments();
    if (reqCount === 0) {
      await CustomRequest.insertMany(SEED_REQUESTS);
    }
    const aucCount = await Auction.countDocuments();
    if (aucCount === 0) {
      await Auction.insertMany(SEED_AUCTIONS);
    }
    globalForMongo.__mongoSeeded = true;
  } catch (e: any) {
    const existingDb = extractExistingDbCase(e);
    if (existingDb && existingDb !== activeDbName) {
      console.warn(`Switching MongoDB database casing from "${activeDbName}" to "${existingDb}"`);
      activeDbName = existingDb;
      globalForMongo.__mongoConnectPromise = null;
      await mongoose.disconnect().catch(() => {});
      await ensureMongoReady();
      return;
    }
    console.warn('Seed check error:', e?.message || e);
  }
}

export async function ensureMongoReady(): Promise<boolean> {
  if (!MONGO_URI) {
    return false;
  }

  if (mongoose.connection.readyState === 1) {
    return true;
  }

  // If connection dropped, closed, or is disconnecting, clear any stale cached promise
  if (mongoose.connection.readyState !== 2) {
    globalForMongo.__mongoConnectPromise = null;
    if (mongoose.connection.readyState === 3) {
      await mongoose.disconnect().catch(() => {});
    }
  }

  const connectOnce = async (): Promise<boolean> => {
    if (mongoose.connection.readyState === 1) return true;

    if (!globalForMongo.__mongoConnectPromise) {
      globalForMongo.__mongoConnectPromise = mongoose
        .connect(MONGO_URI, {
          dbName: activeDbName,
          serverSelectionTimeoutMS: 10000,
          connectTimeoutMS: 10000,
          socketTimeoutMS: 45000,
          maxPoolSize: 10
        })
        .then(async (conn) => {
          console.log(`✅ Connected to MongoDB Atlas (Database: ${mongoose.connection.name})`);
          await seedIfEmpty();
          return conn;
        })
        .catch((err) => {
          globalForMongo.__mongoConnectPromise = null;
          console.error('❌ MongoDB Atlas connection error:', err?.message || err);
          throw err;
        });
    }

    try {
      await globalForMongo.__mongoConnectPromise;
      const connected = mongoose.connection.readyState === 1;
      if (!connected) {
        globalForMongo.__mongoConnectPromise = null;
      }
      return connected;
    } catch {
      globalForMongo.__mongoConnectPromise = null;
      return false;
    }
  };

  if (await connectOnce()) {
    return true;
  }

  // Retry once on transient serverless cold-start or Atlas handshake failure
  return connectOnce();
}

mongoose.connection.on('disconnected', () => {
  globalForMongo.__mongoConnectPromise = null;
});
mongoose.connection.on('close', () => {
  globalForMongo.__mongoConnectPromise = null;
});
mongoose.connection.on('error', () => {
  globalForMongo.__mongoConnectPromise = null;
});

// Database health check route
app.get('/api/db-status', async (_req: Request, res: Response) => {
  const mongoReady = await ensureMongoReady();
  let userCount = memStore.users.length;
  let artCount = memStore.artworks.length;
  let requestCount = memStore.requests.length;

  if (mongoReady) {
    try {
      [userCount, artCount, requestCount] = await Promise.all([
        User.countDocuments(),
        Artwork.countDocuments(),
        CustomRequest.countDocuments()
      ]);
    } catch {
      // ignore transient count error
    }
  }

  res.json({
    connected: mongoReady,
    mode: mongoReady ? 'mongodb' : 'in-memory',
    database: mongoReady
      ? mongoose.connection.name && !mongoose.connection.name.includes('://')
        ? mongoose.connection.name
        : activeDbName
      : `${activeDbName} (in-memory)`,
    host: mongoReady ? mongoose.connection.host || 'MongoDB Atlas' : 'local-memory',
    userCount,
    artCount,
    requestCount,
    serverTime: new Date().toISOString()
  });
});

// ==================== OTP & AUTH ROUTES ====================

app.get('/api/otp/config', (_req: Request, res: Response) => {
  const { widgetId, tokenAuth, authkey } = getMsg91Config();
  return res.json({
    configured: Boolean(widgetId && tokenAuth),
    widgetId,
    tokenAuth,
    hasAuthKey: Boolean(authkey)
  });
});

function extractVerifiedIdentifier(data: any): string {
  const rawMsg = data?.message;
  const nestedId =
    data?.data?.mobile ||
    data?.data?.email ||
    data?.data?.identifier ||
    data?.mobile ||
    data?.email ||
    data?.identifier ||
    (typeof rawMsg === 'object' && rawMsg !== null
      ? rawMsg.mobile || rawMsg.email || rawMsg.identifier
      : '');
  const msgString =
    typeof rawMsg === 'string' && !/^(otp|access token)?\s*verified(\s+successfully)?$/i.test(rawMsg.trim())
      ? rawMsg.trim()
      : '';
  return String(nestedId || msgString || '').trim();
}

async function verifyAccessTokenWithMsg91(
  accessToken: string,
  config: { widgetId: string; tokenAuth: string; authkey: string }
): Promise<
  | { ok: true; verifiedIdentifier: string }
  | { ok: false; status: number; message: string; code: string }
> {
  const { widgetId, tokenAuth, authkey } = config;
  const attempts: Array<{ url: string; headers: Record<string, string>; body: Record<string, string> }> = authkey
    ? [
        {
          url: 'https://api.msg91.com/api/v5/widget/verifyAccessToken',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', authkey },
          body: { 'access-token': accessToken }
        },
        {
          url: 'https://control.msg91.com/api/v5/widget/verifyAccessToken',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', authkey },
          body: { authkey, 'access-token': accessToken }
        }
      ]
    : [
        {
          url: 'https://api.msg91.com/api/v5/widget/verifyAccessToken',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: { widgetId, tokenAuth, 'access-token': accessToken }
        }
      ];

  let lastStatus = 401;
  let lastData: any = {};

  for (const attempt of attempts) {
    const res = await fetch(attempt.url, {
      method: 'POST',
      headers: attempt.headers,
      body: JSON.stringify(attempt.body)
    });
    const data: any = await res.json().catch(() => ({}));
    lastStatus = res.status;
    lastData = data;
    if (res.ok && data?.type === 'success' && data?.message) {
      const verifiedIdentifier = extractVerifiedIdentifier(data);
      if (verifiedIdentifier) {
        return { ok: true, verifiedIdentifier };
      }
    }
  }

  console.warn('MSG91 verifyAccessToken failed:', lastStatus, lastData);
  const rawErr =
    (typeof lastData?.message === 'string' && lastData.message) ||
    lastData?.error ||
    `MSG91 OTP token verification failed (HTTP ${lastStatus}).`;
  return {
    ok: false,
    status: lastStatus,
    message: rawErr,
    code: String(lastData?.code || '').trim()
  };
}

app.post('/api/auth/verify-otp-code', async (req: Request, res: Response) => {
  try {
    const otp = String(req.body?.otp || '').trim();
    const reqId = String(req.body?.reqId || '').trim();
    const expectedIdentifier = String(req.body?.identifier || '').trim();

    if (!otp || !reqId) {
      return res.status(400).json({ message: 'OTP code and MSG91 request ID are required.' });
    }
    if (!expectedIdentifier) {
      return res.status(400).json({ message: 'Phone number or email identifier is required.' });
    }

    const config = getMsg91Config();
    if (!config.widgetId || !config.tokenAuth) {
      return res.status(503).json({
        message: 'MSG91_WIDGET_ID and MSG91_TOKEN_AUTH are not configured on the server.'
      });
    }

    // Verify the OTP directly from backend against MSG91 Widget API using widgetId + tokenAuth
    const verifyRes = await fetch('https://api.msg91.com/api/v5/widget/verifyOtp', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        tokenAuth: config.tokenAuth
      },
      body: JSON.stringify({
        tokenAuth: config.tokenAuth,
        widgetId: config.widgetId,
        otp,
        reqId
      })
    });

    const data: any = await verifyRes.json().catch(() => ({}));
    const isSuccess =
      verifyRes.ok &&
      (data?.type === 'success' || /otp verified successfully/i.test(String(data?.message || '')));

    if (!isSuccess) {
      const errMsg =
        (typeof data?.message === 'string' && data.message) ||
        data?.error ||
        (Array.isArray(data?.errors) ? data.errors[0]?.message || data.errors[0] : '') ||
        'Invalid or expired OTP. Please check the code and try again.';
      return res.status(401).json({ message: errMsg });
    }

    const rawJwt =
      data?.['access-token'] ||
      data?.accessToken ||
      data?.token ||
      (typeof data?.message === 'string' && data.message.trim().split('.').length === 3
        ? data.message.trim()
        : '');

    let verifiedIdentifier = '';

    // If authkey is also configured and passes, use MSG91 verifyAccessToken as an extra check
    if (rawJwt && config.authkey) {
      const tokenCheck = await verifyAccessTokenWithMsg91(rawJwt, config);
      if (tokenCheck.ok) {
        verifiedIdentifier = tokenCheck.verifiedIdentifier;
      }
    }

    // Check any identifier claims inside the JWT returned directly from api.msg91.com over TLS
    if (!verifiedIdentifier && rawJwt) {
      const decodedPayload = jwt.decode(rawJwt) as Record<string, any> | null;
      const claimId = String(
        decodedPayload?.mobile ||
          decodedPayload?.phone ||
          decodedPayload?.mobileNumber ||
          decodedPayload?.email ||
          decodedPayload?.identifier ||
          ''
      ).trim();
      if (claimId) {
        verifiedIdentifier = claimId;
      }
    }

    if (verifiedIdentifier) {
      const isEmail = expectedIdentifier.includes('@');
      const matches = isEmail
        ? normalizeEmail(verifiedIdentifier) === normalizeEmail(expectedIdentifier)
        : phoneMatches(verifiedIdentifier, expectedIdentifier);
      if (!matches) {
        return res.status(403).json({
          message: 'Verified OTP identifier does not match the submitted phone number or email.'
        });
      }
    } else {
      verifiedIdentifier = expectedIdentifier;
    }

    const otpVerificationToken = jwt.sign(
      {
        otpVerified: true,
        identifier: verifiedIdentifier,
        jti: crypto.randomUUID()
      },
      JWT_SECRET,
      { expiresIn: '15m' }
    );

    return res.json({
      verified: true,
      identifier: verifiedIdentifier,
      otpVerificationToken
    });
  } catch (err: any) {
    console.error('MSG91 verifyOtp error:', err);
    return res.status(500).json({ message: err?.message || 'Failed to verify OTP with MSG91.' });
  }
});

app.post('/api/auth/verify-otp-token', async (req: Request, res: Response) => {
  try {
    const accessToken = (req.body?.accessToken || req.body?.['access-token'] || '').trim();
    const expectedIdentifier = (req.body?.identifier || '').trim();

    if (!accessToken) {
      return res.status(400).json({ message: 'MSG91 access token is required.' });
    }

    const config = getMsg91Config();
    if (!config.authkey && (!config.widgetId || !config.tokenAuth)) {
      return res.status(503).json({
        message: 'MSG91 credentials (MSG91_AUTHKEY or MSG91_WIDGET_ID/MSG91_TOKEN_AUTH) are not configured on the server.'
      });
    }

    const result = await verifyAccessTokenWithMsg91(accessToken, config);
    if (!result.ok) {
      if (!config.authkey && /auth|201|401/i.test(`${result.message} ${result.code}`)) {
        return res.status(503).json({
          message:
            'Server is missing MSG91_AUTHKEY in Secrets. MSG91 requires your account Authkey (MSG91 Dashboard → Authkey) to verify OTP tokens on the backend.'
        });
      }

      if (config.authkey && config.tokenAuth && config.authkey === config.tokenAuth) {
        return res.status(401).json({
          message:
            'MSG91_AUTHKEY in Secrets is set to the same value as MSG91_TOKEN_AUTH. Replace MSG91_AUTHKEY with your account Authkey from MSG91 Dashboard → Authkey.'
        });
      }

      if (result.code === '207') {
        return res.status(401).json({
          message:
            'MSG91 error 207 (Invalid authentication key): verify MSG91_AUTHKEY in Secrets matches an active Authkey from MSG91 Dashboard → Authkey (not your widget tokenAuth), with Admin/Owner rule and IP Security off.'
        });
      }

      if (config.authkey && /auth|ip|whitelist|201|401|418/i.test(`${result.message} ${result.code}`)) {
        return res.status(401).json({
          message: `MSG91 verification failed (${result.message}). Verify MSG91_AUTHKEY in Secrets and disable IP Security/Whitelisting in MSG91 Dashboard → Authkey.`
        });
      }

      return res.status(401).json({ message: result.message });
    }

    const verifiedIdentifier = result.verifiedIdentifier;

    if (!expectedIdentifier) {
      return res.status(400).json({ message: 'Phone number or email identifier is required.' });
    }

    const isEmail = expectedIdentifier.includes('@');
    const matches = isEmail
      ? normalizeEmail(verifiedIdentifier) === normalizeEmail(expectedIdentifier)
      : phoneMatches(verifiedIdentifier, expectedIdentifier);
    if (!matches) {
      return res.status(403).json({
        message: 'Verified OTP identifier does not match the submitted phone number or email.'
      });
    }

    const otpVerificationToken = jwt.sign(
      {
        otpVerified: true,
        identifier: verifiedIdentifier,
        jti: crypto.randomUUID()
      },
      JWT_SECRET,
      { expiresIn: '15m' }
    );

    return res.json({
      verified: true,
      identifier: verifiedIdentifier,
      otpVerificationToken
    });
  } catch (err: any) {
    console.error('MSG91 verifyAccessToken error:', err);
    return res.status(500).json({ message: err?.message || 'Failed to verify OTP with MSG91.' });
  }
});

app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const { phone, email, password, role, name, location, bio, specialization, otpVerificationToken } = req.body;

    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'Password is required' });
    }
    if ((phone !== undefined && typeof phone !== 'string') || (email !== undefined && typeof email !== 'string')) {
      return res.status(400).json({ message: 'Invalid phone or email format' });
    }
    if (!phone && !email) {
      return res.status(400).json({ message: 'Phone or Email is required' });
    }

    const normEmail = email ? normalizeEmail(email) : null;
    const cleanPh = phone ? phone.trim() : null;
    const targetRole = typeof role === 'string' && (role === 'artist' || role === 'buyer') ? role : 'buyer';

    if (typeof otpVerificationToken !== 'string' || !otpVerificationToken) {
      return res.status(403).json({
        message: 'OTP verification is required before creating an account.'
      });
    }

    let verifiedOtpJti: string | undefined;
    try {
      const decoded = jwt.verify(otpVerificationToken, JWT_SECRET) as {
        otpVerified?: boolean;
        identifier?: string;
        jti?: string;
      };
      if (!decoded?.otpVerified || !decoded?.identifier || isOtpTokenConsumed(decoded.jti)) {
        return res.status(403).json({ message: 'Invalid or already used OTP verification proof. Please verify OTP again.' });
      }
      const matchesSubmitted = cleanPh
        ? phoneMatches(decoded.identifier, cleanPh)
        : normEmail
          ? normalizeEmail(decoded.identifier) === normEmail
          : false;
      if (!matchesSubmitted) {
        return res.status(403).json({
          message: 'Verified phone/email does not match registration details. Please re-verify OTP.'
        });
      }
      verifiedOtpJti = decoded.jti;
    } catch {
      return res.status(403).json({
        message: 'OTP verification expired or invalid. Please verify your OTP again.'
      });
    }

    const cleanLocation = (location && location.trim()) || 'Bengaluru Local';
    const geoRes = await geocodeRoughLocation(cleanLocation);
    const roughFields = geoRes.ok
      ? {
          roughLat: geoRes.roughLat,
          roughLng: geoRes.roughLng,
          roughLocationLabel: geoRes.roughLocationLabel,
          roughGeoUpdatedAt: geoRes.roughGeoUpdatedAt
        }
      : {
          roughLat: null,
          roughLng: null,
          roughLocationLabel: '',
          roughGeoUpdatedAt: null
        };

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({
          message: 'MongoDB Atlas is temporarily unavailable. Please retry in a moment.'
        });
      }
      const existing = memStore.users.find(
        (u) =>
          u.role === targetRole &&
          ((cleanPh && phoneMatches(u.phone, cleanPh)) || (normEmail && u.email === normEmail))
      );
      if (existing) {
        return res.status(400).json({
          message: `An account with this ${cleanPh ? 'phone number' : 'email'} is already registered as a ${targetRole}. Please Sign In instead.`
        });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const cleanSpec =
        typeof specialization === 'string' && specialization.trim()
          ? specialization.trim()
          : 'Fine Arts';
      const newUser: MemUser = {
        id: `usr-${Date.now()}`,
        phone: cleanPh,
        email: normEmail,
        password: hashedPassword,
        role: targetRole,
        name: (name && name.trim()) || (targetRole === 'artist' ? 'Master Artisan' : 'Art Connoisseur'),
        location: cleanLocation,
        roughLat: roughFields.roughLat,
        roughLng: roughFields.roughLng,
        roughLocationLabel: roughFields.roughLocationLabel,
        roughGeoUpdatedAt: roughFields.roughGeoUpdatedAt ? roughFields.roughGeoUpdatedAt.toISOString() : null,
        bio: bio || '',
        specialization: cleanSpec,
        profileImage: '',
        isVerified: true
      };
      memStore.users.push(newUser);
      consumeOtpToken(verifiedOtpJti);

      const token = signSessionToken(newUser);
      setAuthCookie(res, req, token);
      return res.status(201).json({
        token,
        user: {
          id: newUser.id,
          name: newUser.name,
          role: newUser.role,
          phone: newUser.phone,
          email: newUser.email,
          location: newUser.location,
          roughLat: newUser.roughLat,
          roughLng: newUser.roughLng,
          roughLocationLabel: newUser.roughLocationLabel,
          bio: newUser.bio,
          specialization: newUser.specialization,
          isVerified: newUser.isVerified
        }
      });
    }

    const existingQuery: any = { role: targetRole };
    if (cleanPh) {
      const digits = cleanDigits(cleanPh);
      const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
      if (last10.length > 0) {
        const flexibleRegex = last10.split('').join('[\\s-]*');
        existingQuery.$or = [
          { phone: cleanPh },
          { phone: { $regex: flexibleRegex + '$', $options: 'i' } }
        ];
      } else {
        existingQuery.phone = cleanPh;
      }
    } else if (normEmail) {
      existingQuery.email = normEmail;
    }

    const existingUser = await User.findOne(existingQuery);
    if (existingUser) {
      return res.status(400).json({
        message: `An account with this ${cleanPh ? 'phone number' : 'email'} is already registered as a ${targetRole}. Please Sign In instead.`
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const cleanSpec =
      typeof specialization === 'string' && specialization.trim()
        ? specialization.trim()
        : 'Fine Arts';
    const user = await User.create({
      phone: cleanPh,
      email: normEmail,
      password: hashedPassword,
      role: targetRole,
      name: (name && name.trim()) || (targetRole === 'artist' ? 'Master Artisan' : 'Art Connoisseur'),
      location: cleanLocation,
      roughLat: roughFields.roughLat,
      roughLng: roughFields.roughLng,
      roughLocationLabel: roughFields.roughLocationLabel,
      roughGeoUpdatedAt: roughFields.roughGeoUpdatedAt,
      bio: bio || '',
      specialization: cleanSpec,
      isVerified: true
    });
    consumeOtpToken(verifiedOtpJti);

    const token = signSessionToken({ id: user._id.toString(), name: user.name, role: user.role });
    setAuthCookie(res, req, token);
    return res.status(201).json({
      token,
      user: {
        id: user._id.toString(),
        name: user.name,
        role: user.role,
        phone: user.phone,
        email: user.email,
        location: user.location,
        roughLat: user.roughLat ?? null,
        roughLng: user.roughLng ?? null,
        roughLocationLabel: user.roughLocationLabel || '',
        bio: user.bio,
        specialization: user.specialization || 'Fine Arts',
        isVerified: user.isVerified
      }
    });
  } catch (err: any) {
    console.error('Registration error:', err);
    return res.status(500).json({ message: err.message || 'Registration failed' });
  }
});

app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
  try {
    const { phone, email, role, newPassword, otpVerificationToken } = req.body || {};

    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ message: 'Please provide a new password with at least 6 characters.' });
    }
    if ((phone !== undefined && typeof phone !== 'string') || (email !== undefined && typeof email !== 'string')) {
      return res.status(400).json({ message: 'Invalid phone or email format.' });
    }
    if (!phone && !email) {
      return res.status(400).json({ message: 'Registered mobile number or email is required.' });
    }
    if (typeof otpVerificationToken !== 'string' || !otpVerificationToken) {
      return res.status(403).json({ message: 'OTP verification is required before resetting your password.' });
    }

    const cleanPh = phone ? phone.trim() : null;
    const normEmail = email ? normalizeEmail(email) : null;
    const targetRole = typeof role === 'string' && (role === 'artist' || role === 'buyer') ? role : undefined;

    let verifiedOtpJti: string | undefined;
    try {
      const decoded = jwt.verify(otpVerificationToken, JWT_SECRET) as {
        otpVerified?: boolean;
        identifier?: string;
        jti?: string;
      };
      if (!decoded?.otpVerified || !decoded?.identifier || isOtpTokenConsumed(decoded.jti)) {
        return res.status(403).json({
          message: 'Invalid or already used OTP verification proof. Please verify OTP again.'
        });
      }
      const matchesSubmitted = cleanPh
        ? phoneMatches(decoded.identifier, cleanPh)
        : normEmail
          ? normalizeEmail(decoded.identifier) === normEmail
          : false;
      if (!matchesSubmitted) {
        return res.status(403).json({
          message: 'Verified phone/email does not match the account identifier. Please re-verify OTP.'
        });
      }
      verifiedOtpJti = decoded.jti;
    } catch {
      return res.status(403).json({
        message: 'OTP verification expired or invalid. Please verify your OTP again.'
      });
    }

    const isDemoBuyer =
      (!targetRole || targetRole === 'buyer') &&
      normEmail === 'ananya.buyer@artisanhub.in';
    const isDemoArtist =
      (!targetRole || targetRole === 'artist') &&
      ((cleanPh && cleanDigits(cleanPh).endsWith('9845011223')) || normEmail === 'rohan.artist@artisanhub.in');

    if (isDemoBuyer || isDemoArtist) {
      const demoId = isDemoArtist ? 'usr-art-1' : 'usr-101';
      const hashed = await bcrypt.hash(newPassword, 10);
      demoPasswordOverrides.set(demoId, hashed);
      consumeOtpToken(verifiedOtpJti);
      return res.json({
        ok: true,
        message: 'Password reset successfully! Please sign in with your new password.'
      });
    }

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({
          message: 'MongoDB Atlas is temporarily unavailable. Please retry in a moment.'
        });
      }
      const memUser = memStore.users.find(
        (u) =>
          (!targetRole || u.role === targetRole) &&
          ((cleanPh && phoneMatches(u.phone, cleanPh)) || (normEmail && u.email === normEmail))
      );
      if (!memUser) {
        return res.status(404).json({
          message: `No ${targetRole || ''} account found for this ${cleanPh ? 'mobile number' : 'email'}. Please register first.`
        });
      }
      memUser.password = await bcrypt.hash(newPassword, 10);
      memUser.isVerified = true;
      consumeOtpToken(verifiedOtpJti);
      return res.json({
        ok: true,
        message: 'Password reset successfully! Please sign in with your new password.'
      });
    }

    const query: any = {};
    if (targetRole) query.role = targetRole;
    if (cleanPh) {
      const digits = cleanDigits(cleanPh);
      const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
      if (last10.length > 0) {
        const flexibleRegex = last10.split('').join('[\\s-]*');
        query.$or = [
          { phone: cleanPh },
          { phone: { $regex: flexibleRegex + '$', $options: 'i' } }
        ];
      } else {
        query.phone = cleanPh;
      }
    } else if (normEmail) {
      query.email = normEmail;
    }

    const user = await User.findOne(query);
    if (!user) {
      return res.status(404).json({
        message: `No ${targetRole || ''} account found for this ${cleanPh ? 'mobile number' : 'email'}. Please register first.`
      });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.isVerified = true;
    await user.save();
    consumeOtpToken(verifiedOtpJti);

    return res.json({
      ok: true,
      message: 'Password reset successfully! Please sign in with your new password.'
    });
  } catch (err: any) {
    console.error('Reset password error:', err);
    return res.status(500).json({ message: err.message || 'Failed to reset password.' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const { phone, email, password, role } = req.body;

    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'Password is required' });
    }
    if ((phone !== undefined && typeof phone !== 'string') || (email !== undefined && typeof email !== 'string')) {
      return res.status(400).json({ message: 'Invalid phone or email format' });
    }
    if (!phone && !email) {
      return res.status(400).json({ message: 'Phone or Email is required' });
    }

    const normEmail = email ? normalizeEmail(email) : '';
    const cleanPh = phone ? phone.trim() : '';

    const demoBuyerTarget = normEmail === 'ananya.buyer@artisanhub.in';
    const demoArtistTarget = cleanDigits(cleanPh) === '9845011223' || normEmail === 'rohan.artist@artisanhub.in';
    const buyerResetHash = demoPasswordOverrides.get('usr-101');
    const artistResetHash = demoPasswordOverrides.get('usr-art-1');

    const isDemoBuyer =
      demoBuyerTarget &&
      (buyerResetHash
        ? await bcrypt.compare(password, buyerResetHash)
        : password === 'buyer123' || password === 'demo123');
    const isDemoArtist =
      demoArtistTarget &&
      (artistResetHash
        ? await bcrypt.compare(password, artistResetHash)
        : password === 'artist123' || password === 'demo123');

    if (isDemoBuyer || isDemoArtist) {
      const demoRole = isDemoArtist ? 'artist' : 'buyer';
      const demoId = demoRole === 'artist' ? 'usr-art-1' : 'usr-101';
      const demoOverride = demoProfileOverrides.get(demoId);
      const demoUser = {
        id: demoId,
        name: demoOverride?.name || (demoRole === 'artist' ? 'Rohan Verma' : 'Ananya Sharma'),
        role: demoRole,
        phone: demoRole === 'artist' ? '+91 98450 11223' : '',
        email: demoRole === 'artist' ? 'rohan.artist@artisanhub.in' : 'ananya.buyer@artisanhub.in',
        location: demoOverride?.location || (demoRole === 'artist' ? 'Indiranagar, Bengaluru' : 'Koramangala, Bengaluru'),
        specialization:
          demoOverride?.specialization ||
          (demoRole === 'artist' ? 'Oil Painting & Palette Knife' : 'Art Collector'),
        bio:
          demoOverride?.bio ??
          (demoRole === 'artist'
            ? 'Master oil painter and heritage clay sculptor in Bengaluru with 12+ years of artisanal craft experience.'
            : 'Passionate local art collector focusing on contemporary Indian acrylics and traditional handmade pottery.'),
        isVerified: true
      };
      const token = signSessionToken(demoUser);
      setAuthCookie(res, req, token);
      return res.json({ token, user: demoUser });
    }

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({
          message: 'MongoDB Atlas is temporarily unavailable. Please retry in a moment.'
        });
      }
      const user = memStore.users.find(
        (u) =>
          (!role || u.role === role) &&
          ((cleanPh && phoneMatches(u.phone, cleanPh)) || (normEmail && u.email === normEmail))
      );

      if (!user) {
        return res.status(404).json({
          message: `Account not found for this ${cleanPh ? 'phone' : 'email'} with role "${role || 'selected'}". Please check credentials or Create Account.`
        });
      }

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.status(401).json({ message: 'Incorrect password. Please verify and try again.' });
      }

      const token = signSessionToken(user);
      setAuthCookie(res, req, token);
      return res.json({
        token,
        user: {
          id: user.id,
          name: user.name,
          role: user.role,
          phone: user.phone,
          email: user.email,
          location: user.location,
          bio: user.bio,
          specialization: user.specialization || 'Fine Arts',
          isVerified: user.isVerified
        }
      });
    }

    const query: any = {};
    if (role) query.role = role;

    if (cleanPh) {
      const digits = cleanDigits(cleanPh);
      const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
      if (last10.length > 0) {
        const flexibleRegex = last10.split('').join('[\\s-]*');
        query.$or = [
          { phone: cleanPh },
          { phone: { $regex: flexibleRegex + '$', $options: 'i' } }
        ];
      } else {
        query.phone = cleanPh;
      }
    } else if (normEmail) {
      query.email = normEmail;
    }

    const user = await User.findOne(query);

    if (!user) {
      return res.status(404).json({
        message: `Account not found for this ${cleanPh ? 'phone' : 'email'} with role "${role || 'selected'}". Please check credentials or Create Account.`
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Incorrect password. Please verify and try again.' });
    }

    const token = signSessionToken({ id: user._id.toString(), name: user.name, role: user.role });
    setAuthCookie(res, req, token);
    return res.json({
      token,
      user: {
        id: user._id.toString(),
        name: user.name,
        role: user.role,
        phone: user.phone,
        email: user.email,
        location: user.location,
        bio: user.bio,
        specialization: user.specialization || 'Fine Arts',
        isVerified: user.isVerified
      }
    });
  } catch (err: any) {
    console.error('Login error:', err);
    return res.status(500).json({ message: err.message || 'Login failed' });
  }
});

app.get('/api/auth/me', async (req: Request, res: Response) => {
  const authUser = await getAuthenticatedUser(req);
  if (!authUser) {
    return res.status(401).json({ message: 'Not authenticated' });
  }
  return res.json({ user: authUser });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  clearAuthCookie(res, req);
  return res.json({ ok: true });
});

app.patch('/api/auth/profile', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to update your profile.' });
    }

    const nextName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const hasBio = typeof req.body?.bio === 'string';
    const nextBio = hasBio ? req.body.bio.trim() : undefined;
    const hasSpecialization =
      typeof req.body?.specialization === 'string' && req.body.specialization.trim().length > 0;
    const nextSpecialization = hasSpecialization ? req.body.specialization.trim() : undefined;
    const hasLocation = typeof req.body?.location === 'string' && req.body.location.trim().length > 0;
    const nextLocation = hasLocation ? req.body.location.trim() : undefined;

    if (req.body?.name !== undefined && !nextName) {
      return res.status(400).json({ message: 'Display name cannot be empty.' });
    }

    const updatedName = nextName || authUser.name;
    const geoRes = nextLocation ? await geocodeRoughLocation(nextLocation) : null;

    if (authUser.id === 'usr-101' || authUser.id === 'usr-art-1') {
      const prev = demoProfileOverrides.get(authUser.id) || {};
      demoProfileOverrides.set(authUser.id, {
        name: updatedName,
        bio: hasBio ? nextBio : prev.bio,
        specialization: hasSpecialization ? nextSpecialization : prev.specialization,
        location: nextLocation || prev.location,
        roughLat: geoRes?.ok ? geoRes.roughLat : prev.roughLat,
        roughLng: geoRes?.ok ? geoRes.roughLng : prev.roughLng
      });
    } else {
      const ready = await ensureMongoReady();
      if (!ready) {
        const memUser = memStore.users.find((u) => String(u.id) === authUser.id);
        if (memUser) {
          memUser.name = updatedName;
          if (hasBio && nextBio !== undefined) memUser.bio = nextBio;
          if (hasSpecialization && nextSpecialization) memUser.specialization = nextSpecialization;
          if (nextLocation) {
            memUser.location = nextLocation;
            if (geoRes?.ok) {
              memUser.roughLat = geoRes.roughLat;
              memUser.roughLng = geoRes.roughLng;
              memUser.roughLocationLabel = geoRes.roughLocationLabel;
              memUser.roughGeoUpdatedAt = geoRes.roughGeoUpdatedAt.toISOString();
            }
          }
        }
      } else if (mongoose.Types.ObjectId.isValid(authUser.id)) {
        const updateFields: Record<string, any> = { name: updatedName };
        if (hasBio && nextBio !== undefined) updateFields.bio = nextBio;
        if (hasSpecialization && nextSpecialization) updateFields.specialization = nextSpecialization;
        if (nextLocation) {
          updateFields.location = nextLocation;
          if (geoRes?.ok) {
            updateFields.roughLat = geoRes.roughLat;
            updateFields.roughLng = geoRes.roughLng;
            updateFields.roughLocationLabel = geoRes.roughLocationLabel;
            updateFields.roughGeoUpdatedAt = geoRes.roughGeoUpdatedAt;
          }
        }
        await User.findByIdAndUpdate(authUser.id, updateFields);
      }
    }

    const refreshedToken = signSessionToken({ id: authUser.id, name: updatedName, role: authUser.role });
    setAuthCookie(res, req, refreshedToken);
    return res.json({
      token: refreshedToken,
      user: {
        id: authUser.id,
        name: updatedName,
        role: authUser.role,
        ...(hasBio ? { bio: nextBio } : {}),
        ...(hasSpecialization ? { specialization: nextSpecialization } : {}),
        ...(nextLocation ? { location: nextLocation } : {}),
        ...(geoRes?.ok
          ? {
              roughLat: geoRes.roughLat,
              roughLng: geoRes.roughLng,
              roughLocationLabel: geoRes.roughLocationLabel
            }
          : {})
      }
    });
  } catch (err: any) {
    return res.status(500).json({ message: err.message || 'Failed to update profile' });
  }
});

// ==================== WISHLIST & COLLECTIONS ROUTES ====================

function sanitizeCollectionsPayload(rawCollections: unknown): StoredCollection[] {
  if (!Array.isArray(rawCollections)) return [];
  const seenIds = new Set<string>();
  const cleaned: StoredCollection[] = [];
  for (const item of rawCollections.slice(0, 50)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
    const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 60) : '';
    if (!id || !name || seenIds.has(id)) continue;
    seenIds.add(id);
    const rawArtIds = Array.isArray(obj.artworkIds) ? obj.artworkIds : [];
    const artworkIds = Array.from(
      new Set(
        rawArtIds
          .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
          .map((a) => a.trim().slice(0, 80))
      )
    ).slice(0, 300);
    const createdAtRaw = typeof obj.createdAt === 'string' ? new Date(obj.createdAt) : null;
    const createdAt =
      createdAtRaw && !Number.isNaN(createdAtRaw.getTime())
        ? createdAtRaw.toISOString()
        : new Date().toISOString();
    cleaned.push({ id, name, artworkIds, createdAt });
  }
  return cleaned;
}

function sanitizeLikedArtworkIds(rawIds: unknown): string[] {
  if (!Array.isArray(rawIds)) return [];
  return Array.from(
    new Set(
      rawIds
        .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
        .map((a) => a.trim().slice(0, 80))
    )
  ).slice(0, 500);
}

app.get('/api/collections', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to view your collections.' });
    }

    if (authUser.id === 'usr-101' || authUser.id === 'usr-art-1') {
      const stored = demoCollectionsStore.get(authUser.id);
      return res.json({
        collections: stored?.collections || [],
        likedArtworkIds: stored?.likedArtworkIds || []
      });
    }

    const ready = await ensureMongoReady();
    if (!ready) {
      const memUser = memStore.users.find((u) => String(u.id) === authUser.id);
      return res.json({
        collections: memUser?.collections || [],
        likedArtworkIds: memUser?.likedArtworkIds || []
      });
    }

    if (!mongoose.Types.ObjectId.isValid(authUser.id)) {
      return res.json({ collections: [], likedArtworkIds: [] });
    }

    const user = await User.findById(authUser.id).select('collections likedArtworkIds');
    const collections = Array.isArray(user?.collections)
      ? user.collections.map((c: any) => ({
          id: String(c.id || c._id || ''),
          name: String(c.name || ''),
          artworkIds: Array.isArray(c.artworkIds) ? c.artworkIds.map(String) : [],
          createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString()
        }))
      : [];
    const likedArtworkIds = Array.isArray(user?.likedArtworkIds)
      ? user.likedArtworkIds.map(String)
      : [];

    return res.json({ collections, likedArtworkIds });
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to load collections.' });
  }
});

app.put('/api/collections', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to save your collections.' });
    }

    const hasCollections = Array.isArray(req.body?.collections);
    const hasLikedIds = Array.isArray(req.body?.likedArtworkIds);
    if (!hasCollections && !hasLikedIds) {
      return res.status(400).json({ message: 'Provide collections or likedArtworkIds array.' });
    }

    const sanitizedCollections = hasCollections
      ? sanitizeCollectionsPayload(req.body.collections)
      : undefined;
    const sanitizedLikedIds = hasLikedIds
      ? sanitizeLikedArtworkIds(req.body.likedArtworkIds)
      : undefined;

    if (authUser.id === 'usr-101' || authUser.id === 'usr-art-1') {
      const prev = demoCollectionsStore.get(authUser.id) || { collections: [], likedArtworkIds: [] };
      const next = {
        collections: sanitizedCollections ?? prev.collections,
        likedArtworkIds: sanitizedLikedIds ?? prev.likedArtworkIds
      };
      demoCollectionsStore.set(authUser.id, next);
      return res.json(next);
    }

    const ready = await ensureMongoReady();
    if (!ready) {
      const memUser = memStore.users.find((u) => String(u.id) === authUser.id);
      if (memUser) {
        if (sanitizedCollections !== undefined) memUser.collections = sanitizedCollections;
        if (sanitizedLikedIds !== undefined) memUser.likedArtworkIds = sanitizedLikedIds;
      }
      return res.json({
        collections: sanitizedCollections ?? memUser?.collections ?? [],
        likedArtworkIds: sanitizedLikedIds ?? memUser?.likedArtworkIds ?? []
      });
    }

    if (!mongoose.Types.ObjectId.isValid(authUser.id)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }

    const updateSet: Record<string, unknown> = {};
    if (sanitizedCollections !== undefined) updateSet.collections = sanitizedCollections;
    if (sanitizedLikedIds !== undefined) updateSet.likedArtworkIds = sanitizedLikedIds;

    const updated = await User.findByIdAndUpdate(
      authUser.id,
      { $set: updateSet },
      { new: true }
    ).select('collections likedArtworkIds');

    return res.json({
      collections: Array.isArray(updated?.collections) ? updated.collections : sanitizedCollections || [],
      likedArtworkIds: Array.isArray(updated?.likedArtworkIds) ? updated.likedArtworkIds : sanitizedLikedIds || []
    });
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to save collections.' });
  }
});

// ==================== OPENSTREETMAP NOMINATIM GEOCODING ROUTE ====================

app.post('/api/geocode', async (req: Request, res: Response) => {
  try {
    const rawLocation = typeof req.body?.location === 'string' ? req.body.location.trim() : '';
    if (!rawLocation || rawLocation.length < 2) {
      return res.status(400).json({ message: 'Please enter a valid neighborhood or city name.' });
    }

    const result = await geocodeRoughLocation(rawLocation);
    if (!result.ok) {
      if (result.rateLimited) {
        return res.status(429).json({ message: result.message });
      }
      return res.status(404).json({ message: result.message });
    }

    return res.json({
      lat: result.lat,
      lng: result.lng,
      roughLat: result.roughLat,
      roughLng: result.roughLng,
      label: result.roughLocationLabel,
      roughLocationLabel: result.roughLocationLabel
    });
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to resolve neighborhood location.' });
  }
});

// ==================== ARTWORKS ROUTES ====================

app.get('/api/artworks', async (_req: Request, res: Response) => {
  try {
    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({
          message: 'MongoDB Atlas is temporarily unavailable. Please try again.'
        });
      }

      const uniqueMissing = Array.from(
        new Set(
          memStore.artworks
            .filter((art) => !isRoughGeoFresh(art) && art.location)
            .map((art) => String(art.location).trim())
            .filter(Boolean)
        )
      ).slice(0, 6);

      if (uniqueMissing.length > 0) {
        const geoMap = new Map<string, Awaited<ReturnType<typeof geocodeRoughLocation>>>();
        for (const loc of uniqueMissing) {
          geoMap.set(loc, await geocodeRoughLocation(loc));
        }
        for (const art of memStore.artworks) {
          const geo = geoMap.get(String(art.location || '').trim());
          if (geo?.ok) {
            art.roughLat = geo.roughLat;
            art.roughLng = geo.roughLng;
            art.roughLocationLabel = geo.roughLocationLabel;
            art.roughGeoUpdatedAt = geo.roughGeoUpdatedAt.toISOString();
          }
        }
      }

      const enrichedMemArtworks = memStore.artworks.map((art) => {
        const seedArtist = findSeedArtist(art.artistId || art.artist);
        return {
          ...art,
          artistId: art.artistId || seedArtist?.id || '',
          artistSpecialization:
            art.artistSpecialization || getArtistSpecializationByNameOrId(art.artistId, art.artist)
        };
      });
      return res.json(enrichedMemArtworks);
    }

    let artworks = await Artwork.find().sort({ createdAt: -1 });
    if (artworks.length === 0) {
      await Artwork.insertMany(SEED_ARTWORKS);
      artworks = await Artwork.find().sort({ createdAt: -1 });
    }

    const missingGeoArtworks = artworks.filter((art) => !isRoughGeoFresh(art) && art.location);
    if (missingGeoArtworks.length > 0) {
      const uniqueLocations = Array.from(
        new Set(missingGeoArtworks.map((art) => String(art.location).trim()).filter(Boolean))
      ).slice(0, 6);

      const geoByLocation = new Map<string, Awaited<ReturnType<typeof geocodeRoughLocation>>>();
      for (const loc of uniqueLocations) {
        geoByLocation.set(loc, await geocodeRoughLocation(loc));
      }

      const dbUpdates: Promise<any>[] = [];
      for (const art of missingGeoArtworks) {
        const geo = geoByLocation.get(String(art.location || '').trim());
        if (geo?.ok) {
          art.roughLat = geo.roughLat;
          art.roughLng = geo.roughLng;
          art.roughLocationLabel = geo.roughLocationLabel;
          art.roughGeoUpdatedAt = geo.roughGeoUpdatedAt;
          dbUpdates.push(
            Artwork.updateOne(
              { _id: art._id },
              {
                $set: {
                  roughLat: geo.roughLat,
                  roughLng: geo.roughLng,
                  roughLocationLabel: geo.roughLocationLabel,
                  roughGeoUpdatedAt: geo.roughGeoUpdatedAt
                }
              }
            ).catch(() => {})
          );
        }
      }
      if (dbUpdates.length > 0) {
        await Promise.all(dbUpdates);
      }
    }

    const dbArtists = await User.find({ role: 'artist' }).select('name specialization');
    const artistSpecById = new Map<string, string>();
    const artistSpecByName = new Map<string, string>();
    for (const a of dbArtists) {
      artistSpecById.set(a._id.toString(), a.specialization || 'Fine Arts');
      if (a.name) artistSpecByName.set(a.name.trim().toLowerCase(), a.specialization || 'Fine Arts');
    }

    const mapped = artworks.map(art => {
      const seedArtist = findSeedArtist(art.artistId || art.artist);
      const resolvedArtistId = art.artistId || seedArtist?.id || '';
      const resolvedSpec =
        art.artistSpecialization ||
        (resolvedArtistId ? artistSpecById.get(resolvedArtistId) : undefined) ||
        artistSpecByName.get(String(art.artist || '').trim().toLowerCase()) ||
        seedArtist?.specialization ||
        'Fine Arts';

      return {
        id: art._id.toString(),
        _id: art._id.toString(),
        title: art.title,
        artist: art.artist,
        artistId: resolvedArtistId,
        artistSpecialization: resolvedSpec,
        category: art.category,
        price: art.price,
        medium: art.medium || 'Canvas & Mixed Medium',
        dimensions: art.dimensions || 'Custom Size',
        description: art.description,
        imageUrl: normalizeArtworkImageUrl(art.imageUrl),
        location: art.location,
        roughLat: typeof art.roughLat === 'number' ? art.roughLat : null,
        roughLng: typeof art.roughLng === 'number' ? art.roughLng : null,
        roughLocationLabel: art.roughLocationLabel || '',
        likes: art.likes || 0,
        featured: art.featured || false,
        createdAt: art.createdAt
      };
    });
    return res.json(mapped);
  } catch (err: any) {
    if (MONGO_URI) {
      console.error('Fetch artworks MongoDB error:', err?.message || err);
      return res.status(503).json({
        message: 'Failed to load artworks from MongoDB Atlas. Please retry.'
      });
    }
    console.warn('Fetch artworks fallback to in-memory:', err?.message || err);
    return res.json(memStore.artworks);
  }
});

app.post('/api/artworks', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    const {
      title,
      artist,
      artistId,
      artistSpecialization,
      category,
      price,
      medium,
      dimensions,
      description,
      imageUrl,
      location
    } = req.body;

    if (!title || !price || !category || Number(price) <= 0) {
      return res.status(400).json({ message: 'Valid title, category, and positive price are required' });
    }

    const cleanLocation = location ? String(location).trim() : 'Bengaluru Local';
    const geoRes = await geocodeRoughLocation(cleanLocation);
    const resolvedArtistName = (artist || authUser?.name || 'Local Artisan').trim();
    const resolvedArtistId = String(artistId || authUser?.id || '').trim();
    const resolvedSpec =
      (typeof artistSpecialization === 'string' && artistSpecialization.trim()) ||
      authUser?.specialization ||
      getArtistSpecializationByNameOrId(resolvedArtistId, resolvedArtistName);

    const artworkPayload = {
      title: title.trim(),
      artist: resolvedArtistName,
      artistId: resolvedArtistId,
      artistSpecialization: resolvedSpec,
      category: category.trim(),
      price: Number(price),
      medium: medium ? medium.trim() : 'Canvas & Acrylic',
      dimensions: dimensions ? dimensions.trim() : 'Standard',
      description: description ? description.trim() : '',
      imageUrl: normalizeArtworkImageUrl(imageUrl),
      location: cleanLocation,
      roughLat: geoRes.ok ? geoRes.roughLat : null,
      roughLng: geoRes.ok ? geoRes.roughLng : null,
      roughLocationLabel: geoRes.ok ? geoRes.roughLocationLabel : '',
      roughGeoUpdatedAt: geoRes.ok ? geoRes.roughGeoUpdatedAt : null,
      likes: 1,
      featured: false
    };

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({
          message: 'MongoDB Atlas is temporarily unavailable. Your artwork was not saved—please try publishing again.'
        });
      }
      const id = `art-${Date.now()}`;
      const newArt = {
        id,
        _id: id,
        ...artworkPayload,
        roughGeoUpdatedAt: artworkPayload.roughGeoUpdatedAt ? artworkPayload.roughGeoUpdatedAt.toISOString() : null,
        createdAt: new Date().toISOString()
      };
      memStore.artworks.unshift(newArt);
      return res.status(201).json(newArt);
    }

    const newArtwork = await Artwork.create(artworkPayload);
    return res.status(201).json({
      id: newArtwork._id.toString(),
      _id: newArtwork._id.toString(),
      ...artworkPayload,
      createdAt: newArtwork.createdAt
    });
  } catch (err: any) {
    console.error('Add artwork error:', err);
    return res.status(400).json({ message: err.message || 'Failed to list artwork' });
  }
});

app.patch('/api/artworks/:id/like', async (req: Request, res: Response) => {
  try {
    const delta = req.body?.liked ? 1 : -1;
    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const art = memStore.artworks.find((a) => a.id === req.params.id || a._id === req.params.id);
      if (!art) return res.status(404).json({ message: 'Artwork not found' });
      art.likes = Math.max(0, (art.likes || 0) + delta);
      return res.json({ id: art.id, likes: art.likes });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid artwork ID' });
    }

    const updated = await Artwork.findByIdAndUpdate(
      req.params.id,
      { $inc: { likes: delta } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ message: 'Artwork not found' });
    return res.json({ id: updated._id.toString(), likes: Math.max(0, updated.likes || 0) });
  } catch (err: any) {
    return res.status(400).json({ message: err.message || 'Failed to update likes' });
  }
});

// ==================== ARTIST PROFILE & PORTFOLIO ROUTES ====================

app.get('/api/artists/:id', async (req: Request, res: Response) => {
  try {
    const rawId = decodeURIComponent(String(req.params.id || '')).trim();
    if (!rawId) {
      return res.status(400).json({ message: 'Artist ID is required' });
    }

    const seedMatch = findSeedArtist(rawId);
    const ready = await ensureMongoReady();

    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }

      const memArtist = memStore.users.find(
        (u) =>
          u.role === 'artist' &&
          (String(u.id) === rawId || u.name.trim().toLowerCase() === rawId.toLowerCase())
      );

      let artistPayload: any = null;
      if (memArtist) {
        artistPayload = {
          id: memArtist.id,
          _id: memArtist.id,
          name: memArtist.name,
          bio: memArtist.bio || '',
          location: memArtist.location || 'Bengaluru Local',
          specialization: memArtist.specialization || 'Fine Arts',
          profileImage: memArtist.profileImage || '',
          isVerified: memArtist.isVerified ?? true,
          roughLocationLabel: memArtist.roughLocationLabel || ''
        };
      } else if (seedMatch) {
        const override = demoProfileOverrides.get(seedMatch.id);
        artistPayload = {
          id: seedMatch.id,
          _id: seedMatch.id,
          name: override?.name || seedMatch.name,
          bio: override?.bio ?? seedMatch.bio,
          location: override?.location || seedMatch.location,
          specialization: override?.specialization || seedMatch.specialization,
          profileImage: seedMatch.profileImage || '',
          isVerified: seedMatch.isVerified,
          roughLocationLabel: ''
        };
      }

      if (!artistPayload) {
        return res.status(404).json({ message: 'Artist not found or is not an artist account' });
      }

      const artistArtworks = memStore.artworks
        .filter(
          (art) =>
            (art.artistId && String(art.artistId) === String(artistPayload.id)) ||
            String(art.artist || '').trim().toLowerCase() === artistPayload.name.trim().toLowerCase()
        )
        .map((art) => ({
          ...art,
          artistId: art.artistId || artistPayload.id,
          artistSpecialization: art.artistSpecialization || artistPayload.specialization
        }));

      return res.status(200).json({
        artist: artistPayload,
        artworks: artistArtworks
      });
    }

    let artistDoc: any = null;
    if (mongoose.Types.ObjectId.isValid(rawId)) {
      artistDoc = await User.findOne({ _id: rawId, role: 'artist' });
    } else {
      const escapedName = rawId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      artistDoc = await User.findOne({
        role: 'artist',
        name: { $regex: `^${escapedName}$`, $options: 'i' }
      });
    }

    let artistPayload: any = null;
    if (artistDoc) {
      artistPayload = {
        id: artistDoc._id.toString(),
        _id: artistDoc._id.toString(),
        name: artistDoc.name,
        bio: artistDoc.bio || '',
        location: artistDoc.location || 'Bengaluru Local',
        specialization: artistDoc.specialization || 'Fine Arts',
        profileImage: artistDoc.profileImage || '',
        isVerified: artistDoc.isVerified ?? true,
        roughLocationLabel: artistDoc.roughLocationLabel || ''
      };
    } else if (seedMatch) {
      const override = demoProfileOverrides.get(seedMatch.id);
      artistPayload = {
        id: seedMatch.id,
        _id: seedMatch.id,
        name: override?.name || seedMatch.name,
        bio: override?.bio ?? seedMatch.bio,
        location: override?.location || seedMatch.location,
        specialization: override?.specialization || seedMatch.specialization,
        profileImage: seedMatch.profileImage || '',
        isVerified: seedMatch.isVerified,
        roughLocationLabel: ''
      };
    }

    if (!artistPayload) {
      return res.status(404).json({ message: 'Artist not found or is not an artist account' });
    }

    let artworks = await Artwork.find({
      $or: [{ artistId: artistPayload.id }, { artist: artistPayload.name }]
    }).sort({ createdAt: -1 });

    if (artworks.length === 0) {
      const totalCount = await Artwork.countDocuments();
      if (totalCount === 0) {
        await Artwork.insertMany(SEED_ARTWORKS);
        artworks = await Artwork.find({
          $or: [{ artistId: artistPayload.id }, { artist: artistPayload.name }]
        }).sort({ createdAt: -1 });
      }
    }

    return res.status(200).json({
      artist: artistPayload,
      artworks: artworks.map((art) => ({
        id: art._id.toString(),
        _id: art._id.toString(),
        title: art.title,
        artist: art.artist,
        artistId: art.artistId || artistPayload.id,
        artistSpecialization: art.artistSpecialization || artistPayload.specialization,
        category: art.category,
        price: art.price,
        medium: art.medium || 'Canvas & Mixed Medium',
        dimensions: art.dimensions || 'Custom Size',
        description: art.description,
        imageUrl: normalizeArtworkImageUrl(art.imageUrl),
        location: art.location,
        roughLat: typeof art.roughLat === 'number' ? art.roughLat : null,
        roughLng: typeof art.roughLng === 'number' ? art.roughLng : null,
        roughLocationLabel: art.roughLocationLabel || '',
        likes: art.likes || 0,
        featured: art.featured || false,
        createdAt: art.createdAt
      }))
    });
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to load artist portfolio' });
  }
});

// ==================== CUSTOM DEMANDS & BIDS ====================

function normalizeBidForResponse(rawBid: any) {
  const b = typeof rawBid?.toObject === 'function' ? rawBid.toObject() : { ...rawBid };
  let createdAtIso = '';
  if (b.createdAt) {
    const d = new Date(b.createdAt);
    if (!Number.isNaN(d.getTime())) createdAtIso = d.toISOString();
  }
  if (!createdAtIso && b.timestamp && String(b.timestamp).includes('T')) {
    const d = new Date(b.timestamp);
    if (!Number.isNaN(d.getTime())) createdAtIso = d.toISOString();
  }
  if (!createdAtIso && typeof b.id === 'string') {
    const m = b.id.match(/^bid-(\d{12,15})$/);
    if (m) {
      const d = new Date(Number(m[1]));
      if (!Number.isNaN(d.getTime())) createdAtIso = d.toISOString();
    }
  }
  return {
    ...b,
    id: b.id || (b._id ? String(b._id) : ''),
    createdAt: createdAtIso || undefined,
    timestamp: createdAtIso || (b.timestamp && b.timestamp !== 'Just now' ? b.timestamp : '')
  };
}

app.get('/api/custom-requests', async (_req: Request, res: Response) => {
  try {
    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      return res.json(
        memStore.requests.map((r) => ({
          ...r,
          bids: (r.bids || []).map(normalizeBidForResponse)
        }))
      );
    }

    let requests = await CustomRequest.find().sort({ createdAt: -1 });
    if (requests.length === 0) {
      await CustomRequest.insertMany(SEED_REQUESTS);
      requests = await CustomRequest.find().sort({ createdAt: -1 });
    }

    const mapped = requests.map(r => ({
      id: r._id.toString(),
      _id: r._id.toString(),
      buyerId: r.buyerId || '',
      buyerName: r.buyerName,
      title: r.title,
      category: r.category,
      budgetMin: r.budgetMin,
      budgetMax: r.budgetMax,
      deadline: r.deadline,
      description: r.description,
      location: r.location,
      status: r.status,
      bids: (r.bids || []).map(normalizeBidForResponse),
      createdAt: r.createdAt
    }));
    return res.json(mapped);
  } catch (err: any) {
    if (MONGO_URI) {
      console.error('Fetch custom requests MongoDB error:', err?.message || err);
      return res.status(503).json({ message: 'Failed to load custom requests from MongoDB Atlas.' });
    }
    console.warn('Fetch custom requests fallback to in-memory:', err?.message || err);
    return res.json(
      memStore.requests.map((r) => ({
        ...r,
        bids: (r.bids || []).map(normalizeBidForResponse)
      }))
    );
  }
});

app.post('/api/custom-requests', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to post a custom demand.' });
    }

    const {
      buyerName,
      title,
      category,
      budgetMin,
      budgetMax,
      deadline,
      description,
      location
    } = req.body || {};

    const cleanTitle = String(title || '').trim();
    const minBudget = Number(budgetMin);
    const maxBudget = Number(budgetMax);

    if (!cleanTitle || !Number.isFinite(minBudget) || minBudget <= 0 || !Number.isFinite(maxBudget) || maxBudget < minBudget) {
      return res.status(400).json({
        message: 'Valid requirement title and positive min/max budget are required'
      });
    }

    const payload = {
      buyerId: String(authUser.id),
      buyerName: authUser.name || String(buyerName || 'Art Patron').trim(),
      title: cleanTitle,
      category: String(category || 'Modern Art').trim(),
      budgetMin: minBudget,
      budgetMax: maxBudget,
      deadline: deadline ? String(deadline).trim() : '',
      description: description ? String(description).trim() : '',
      location: String(location || 'Bengaluru Local').trim(),
      status: 'open',
      bids: []
    };

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const id = `req-${Date.now()}`;
      const created = {
        id,
        _id: id,
        ...payload,
        createdAt: new Date().toISOString()
      };
      memStore.requests.unshift(created);
      return res.status(201).json(created);
    }

    const created = await CustomRequest.create(payload);
    return res.status(201).json({
      id: created._id.toString(),
      _id: created._id.toString(),
      ...payload,
      createdAt: created.createdAt
    });
  } catch (err: any) {
    return res.status(400).json({ message: err.message });
  }
});

app.post('/api/bids', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to submit a price proposal.' });
    }

    const { requestId, artistName, amount, daysEst, proposal } = req.body;
    if (typeof requestId !== 'string' || !requestId.trim()) {
      return res.status(400).json({ message: 'Valid request ID is required' });
    }
    if (!Number(amount) || Number(amount) <= 0 || !Number(daysEst) || Number(daysEst) <= 0) {
      return res.status(400).json({ message: 'Valid bid amount and estimated days are required' });
    }
    const nowIso = new Date().toISOString();
    const bidObj = {
      id: `bid-${Date.now()}`,
      artistId: String(authUser.id),
      artistName: authUser.name || (typeof artistName === 'string' && artistName.trim()) || 'Local Artisan',
      amount: Number(amount),
      daysEst: Number(daysEst),
      proposal: typeof proposal === 'string' ? proposal.trim() : '',
      status: 'Pending',
      timestamp: nowIso,
      createdAt: nowIso
    };

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const target = memStore.requests.find((r) => r.id === requestId || r._id === requestId);
      if (!target) return res.status(404).json({ message: 'Custom request not found' });
      if (target.status !== 'open') {
        return res.status(409).json({ message: 'Bidding is closed because a proposal has already been accepted.' });
      }
      const isOwnDemand =
        (target.buyerId && String(target.buyerId).trim() === String(authUser.id).trim()) ||
        (!target.buyerId && target.buyerName && authUser.name && target.buyerName.trim().toLowerCase() === authUser.name.trim().toLowerCase());
      if (isOwnDemand) {
        return res.status(403).json({ message: 'You cannot place a bid on your own custom demand.' });
      }
      target.bids = [bidObj, ...(target.bids || [])];
      return res.status(201).json(bidObj);
    }

    if (!requestId || !mongoose.Types.ObjectId.isValid(requestId)) {
      return res.status(400).json({ message: 'Valid request ID is required' });
    }

    const existingReq = await CustomRequest.findById(requestId);
    if (!existingReq) return res.status(404).json({ message: 'Custom request not found' });
    if (existingReq.status !== 'open') {
      return res.status(409).json({ message: 'Bidding is closed because a proposal has already been accepted.' });
    }
    const isOwnDemand =
      (existingReq.buyerId && String(existingReq.buyerId).trim() === String(authUser.id).trim()) ||
      (!existingReq.buyerId &&
        existingReq.buyerName &&
        authUser.name &&
        existingReq.buyerName.trim().toLowerCase() === authUser.name.trim().toLowerCase());
    if (isOwnDemand) {
      return res.status(403).json({ message: 'You cannot place a bid on your own custom demand.' });
    }

    const updatedReq = await CustomRequest.findByIdAndUpdate(
      requestId,
      { $push: { bids: bidObj } },
      { new: true }
    );
    if (!updatedReq) return res.status(404).json({ message: 'Custom request not found' });
    return res.status(201).json(bidObj);
  } catch (err: any) {
    return res.status(400).json({ message: err.message });
  }
});

app.patch('/api/custom-requests/:reqId/bids/:bidId/accept', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to accept a proposal.' });
    }

    const { reqId, bidId } = req.params;
    const isPosterOfDemand = (customReq: { buyerId?: string; buyerName?: string }) => {
      if (customReq.buyerId && String(customReq.buyerId).trim()) {
        return String(customReq.buyerId).trim() === String(authUser.id).trim();
      }
      return (
        Boolean(customReq.buyerName && authUser.name) &&
        customReq.buyerName!.trim().toLowerCase() === authUser.name.trim().toLowerCase()
      );
    };

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const customReq = memStore.requests.find((r) => r.id === reqId || r._id === reqId);
      if (!customReq) return res.status(404).json({ message: 'Request not found' });

      if (!isPosterOfDemand(customReq)) {
        return res.status(403).json({
          message: `Only ${customReq.buyerName || 'the user who posted this demand'} can accept price proposals for it.`
        });
      }

      if (customReq.status !== 'open') {
        return res.status(409).json({ message: 'A proposal has already been accepted for this demand.' });
      }

      const targetBid = (customReq.bids || []).find((b: any) => String(b.id) === String(bidId));
      if (!targetBid) {
        return res.status(404).json({ message: 'Proposal not found' });
      }

      customReq.status = 'in-progress';
      customReq.bids = (customReq.bids || []).map((b: any) => ({
        ...b,
        status: String(b.id) === String(bidId) ? 'Accepted' : b.status === 'Accepted' ? 'Accepted' : 'Pending'
      }));
      return res.json({ status: customReq.status, bids: customReq.bids });
    }

    if (!mongoose.Types.ObjectId.isValid(reqId)) {
      return res.status(400).json({ message: 'Invalid request ID' });
    }

    const customReq = await CustomRequest.findById(reqId);
    if (!customReq) return res.status(404).json({ message: 'Request not found' });

    if (!isPosterOfDemand(customReq)) {
      return res.status(403).json({
        message: `Only ${customReq.buyerName || 'the user who posted this demand'} can accept price proposals for it.`
      });
    }

    if (customReq.status !== 'open') {
      return res.status(409).json({ message: 'A proposal has already been accepted for this demand.' });
    }

    const targetBid = (customReq.bids || []).find((b: any) => String(b.id) === String(bidId));
    if (!targetBid) {
      return res.status(404).json({ message: 'Proposal not found' });
    }

    customReq.status = 'in-progress';
    customReq.bids = (customReq.bids || []).map((b: any) => ({
      ...(b.toObject?.() || b),
      status: String(b.id) === String(bidId) ? 'Accepted' : b.status === 'Accepted' ? 'Accepted' : 'Pending'
    }));
    await customReq.save();

    return res.json({ status: customReq.status, bids: customReq.bids });
  } catch (err: any) {
    return res.status(400).json({ message: err.message });
  }
});

app.delete('/api/custom-requests/:reqId/bids/:bidId', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to delete a bid.' });
    }

    const { reqId, bidId } = req.params;
    const isPosterOfBid = (bid: { artistId?: string; artistName?: string }) => {
      if (bid.artistId && String(bid.artistId).trim()) {
        return String(bid.artistId).trim() === String(authUser.id).trim();
      }
      return (
        Boolean(bid.artistName && authUser.name) &&
        bid.artistName!.trim().toLowerCase() === authUser.name.trim().toLowerCase()
      );
    };

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const customReq = memStore.requests.find((r) => r.id === reqId || r._id === reqId);
      if (!customReq) return res.status(404).json({ message: 'Request not found' });

      const targetBid = (customReq.bids || []).find(
        (b: any) => String(b.id || b._id || '') === String(bidId)
      );
      if (!targetBid) return res.status(404).json({ message: 'Proposal not found' });

      if (!isPosterOfBid(targetBid)) {
        return res.status(403).json({
          message: 'Only the artist who submitted this proposal can delete it.'
        });
      }

      if (customReq.status !== 'open' || targetBid.status === 'Accepted') {
        return res.status(409).json({
          message: 'Cannot delete a bid after a proposal has been accepted.'
        });
      }

      customReq.bids = (customReq.bids || []).filter(
        (b: any) => String(b.id || b._id || '') !== String(bidId)
      );
      return res.json({ ok: true, bids: customReq.bids });
    }

    if (!mongoose.Types.ObjectId.isValid(reqId)) {
      return res.status(400).json({ message: 'Invalid request ID' });
    }

    const customReq = await CustomRequest.findById(reqId);
    if (!customReq) return res.status(404).json({ message: 'Request not found' });

    const targetBid = (customReq.bids || []).find(
      (b: any) => String(b.id || b._id || '') === String(bidId)
    );
    if (!targetBid) return res.status(404).json({ message: 'Proposal not found' });

    if (!isPosterOfBid(targetBid)) {
      return res.status(403).json({
        message: 'Only the artist who submitted this proposal can delete it.'
      });
    }

    if (customReq.status !== 'open' || targetBid.status === 'Accepted') {
      return res.status(409).json({
        message: 'Cannot delete a bid after a proposal has been accepted.'
      });
    }

    customReq.bids = (customReq.bids || []).filter(
      (b: any) => String(b.id || b._id || '') !== String(bidId)
    );
    await customReq.save();

    return res.json({ ok: true, bids: customReq.bids });
  } catch (err: any) {
    return res.status(400).json({ message: err.message || 'Failed to delete bid.' });
  }
});

app.delete('/api/custom-requests/:reqId', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to delete a custom demand.' });
    }

    const { reqId } = req.params;
    const isPosterOfDemand = (customReq: { buyerId?: string; buyerName?: string }) => {
      if (customReq.buyerId && String(customReq.buyerId).trim()) {
        return String(customReq.buyerId).trim() === String(authUser.id).trim();
      }
      return (
        Boolean(customReq.buyerName && authUser.name) &&
        customReq.buyerName!.trim().toLowerCase() === authUser.name.trim().toLowerCase()
      );
    };

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const idx = memStore.requests.findIndex((r) => r.id === reqId || r._id === reqId);
      if (idx === -1) return res.status(404).json({ message: 'Custom demand not found' });

      const customReq = memStore.requests[idx];
      if (!isPosterOfDemand(customReq)) {
        return res.status(403).json({
          message: `Only ${customReq.buyerName || 'the patron who posted this demand'} can delete it.`
        });
      }

      const hasAcceptedBid = (customReq.bids || []).some((b: any) => b.status === 'Accepted');
      if (customReq.status !== 'open' || hasAcceptedBid) {
        return res.status(409).json({
          message: 'Cannot delete a custom demand after a proposal has been accepted.'
        });
      }

      memStore.requests.splice(idx, 1);
      return res.json({ ok: true, id: reqId });
    }

    if (!mongoose.Types.ObjectId.isValid(reqId)) {
      return res.status(400).json({ message: 'Invalid request ID' });
    }

    const customReq = await CustomRequest.findById(reqId);
    if (!customReq) return res.status(404).json({ message: 'Custom demand not found' });

    if (!isPosterOfDemand(customReq)) {
      return res.status(403).json({
        message: `Only ${customReq.buyerName || 'the patron who posted this demand'} can delete it.`
      });
    }

    const hasAcceptedBid = (customReq.bids || []).some((b: any) => b.status === 'Accepted');
    if (customReq.status !== 'open' || hasAcceptedBid) {
      return res.status(409).json({
        message: 'Cannot delete a custom demand after a proposal has been accepted.'
      });
    }

    await CustomRequest.findByIdAndDelete(reqId);
    return res.json({ ok: true, id: reqId });
  } catch (err: any) {
    return res.status(400).json({ message: err?.message || 'Failed to delete custom demand.' });
  }
});

// ==================== AUCTIONS ====================

app.get('/api/auctions', async (_req: Request, res: Response) => {
  try {
    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      return res.json(memStore.auctions);
    }

    let auctions = await Auction.find();
    if (auctions.length === 0) {
      await Auction.insertMany(SEED_AUCTIONS);
      auctions = await Auction.find();
    }

    return res.json(
      auctions.map(a => ({
        id: a._id.toString(),
        _id: a._id.toString(),
        title: a.title,
        artist: a.artist,
        category: a.category,
        startingBid: a.startingBid,
        currentBid: a.currentBid,
        endTime: a.endTime,
        imageUrl: normalizeArtworkImageUrl(a.imageUrl, DEFAULT_AUCTION_IMAGE),
        bidsCount: a.bidsCount
      }))
    );
  } catch (err: any) {
    if (MONGO_URI) {
      console.error('Fetch auctions MongoDB error:', err?.message || err);
      return res.status(503).json({ message: 'Failed to load auctions from MongoDB Atlas.' });
    }
    console.warn('Fetch auctions fallback to in-memory:', err?.message || err);
    return res.json(memStore.auctions);
  }
});

app.post('/api/auctions/:id/bid', async (req: Request, res: Response) => {
  try {
    const { amount } = req.body;
    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const auction = memStore.auctions.find((a) => a.id === req.params.id || a._id === req.params.id);
      if (!auction) return res.status(404).json({ message: 'Auction not found' });
      if (Number(amount) <= (auction.currentBid || 0)) {
        return res.status(400).json({ message: `Bid must be higher than current price (${auction.currentBid})` });
      }
      auction.currentBid = Number(amount);
      auction.bidsCount = (auction.bidsCount || 0) + 1;
      return res.json({
        id: auction.id,
        currentBid: auction.currentBid,
        bidsCount: auction.bidsCount
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid auction ID' });
    }

    const auction = await Auction.findById(req.params.id);
    if (!auction) return res.status(404).json({ message: 'Auction not found' });

    if (Number(amount) <= (auction.currentBid || 0)) {
      return res.status(400).json({ message: `Bid must be higher than current price (${auction.currentBid})` });
    }

    auction.currentBid = Number(amount);
    auction.bidsCount = (auction.bidsCount || 0) + 1;
    await auction.save();

    return res.json({
      id: auction._id.toString(),
      currentBid: auction.currentBid,
      bidsCount: auction.bidsCount
    });
  } catch (err: any) {
    return res.status(400).json({ message: err.message });
  }
});

// ==================== ARTWORK INQUIRIES (HUMAN-TO-HUMAN BUYER ↔ ARTIST CHAT) ====================

function escapeRegex(str: string): string {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isInquiryBuyer(thread: any, user: AuthUser): boolean {
  if (!thread || !user) return false;
  return Boolean(thread.buyerId && String(thread.buyerId) === String(user.id));
}

function isInquiryArtist(thread: any, user: AuthUser): boolean {
  if (!thread || !user) return false;
  if (thread.artistId && String(thread.artistId) === String(user.id)) {
    return true;
  }
  const threadArtist = String(thread.artistName || '').trim().toLowerCase();
  const userName = String(user.name || '').trim().toLowerCase();
  return Boolean(threadArtist && userName && threadArtist === userName);
}

function serializeInquiry(doc: any, viewer?: AuthUser | null) {
  const plain = typeof doc?.toObject === 'function' ? doc.toObject() : doc;
  const messages = Array.isArray(plain.messages)
    ? plain.messages.map((m: any, idx: number) => ({
        id: String(m.id || m._id || `msg-${idx}`),
        senderId: String(m.senderId || ''),
        senderName: String(m.senderName || 'User'),
        senderRole: m.senderRole === 'artist' ? 'artist' : 'buyer',
        text: String(m.text || ''),
        createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString()
      }))
    : [];

  const buyerLastReadMs = plain.buyerLastReadAt ? new Date(plain.buyerLastReadAt).getTime() : 0;
  const artistLastReadMs = plain.artistLastReadAt ? new Date(plain.artistLastReadAt).getTime() : 0;

  let unreadForBuyer = 0;
  let unreadForArtist = 0;
  for (const m of messages) {
    const msgMs = new Date(m.createdAt).getTime();
    if (m.senderRole === 'artist' && msgMs > buyerLastReadMs) {
      unreadForBuyer += 1;
    }
    if (m.senderRole === 'buyer' && msgMs > artistLastReadMs) {
      unreadForArtist += 1;
    }
  }

  return {
    id: String(plain._id || plain.id || ''),
    _id: String(plain._id || plain.id || ''),
    artworkId: String(plain.artworkId || ''),
    artworkTitle: String(plain.artworkTitle || 'Untitled Artwork'),
    artworkImageUrl: normalizeArtworkImageUrl(plain.artworkImageUrl),
    artworkDescription: String(plain.artworkDescription || ''),
    artworkPrice: Number(plain.artworkPrice || 0),
    artworkCategory: String(plain.artworkCategory || ''),
    artworkMedium: String(plain.artworkMedium || ''),
    artworkLocation: String(plain.artworkLocation || ''),
    buyerId: String(plain.buyerId || ''),
    buyerName: String(plain.buyerName || 'Collector'),
    artistId: String(plain.artistId || ''),
    artistName: String(plain.artistName || 'Local Artisan'),
    messages,
    lastMessageText: String(plain.lastMessageText || ''),
    lastMessageAt: plain.lastMessageAt
      ? new Date(plain.lastMessageAt).toISOString()
      : new Date(plain.updatedAt || plain.createdAt || Date.now()).toISOString(),
    unreadForBuyer,
    unreadForArtist,
    viewerIsBuyer: viewer ? isInquiryBuyer(plain, viewer) : false,
    viewerIsArtist: viewer ? isInquiryArtist(plain, viewer) : false,
    createdAt: plain.createdAt ? new Date(plain.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: plain.updatedAt ? new Date(plain.updatedAt).toISOString() : new Date().toISOString()
  };
}

app.get('/api/inquiries', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to view your inquiries.' });
    }

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const list = memStore.inquiries
        .filter((t) => isInquiryBuyer(t, authUser) || isInquiryArtist(t, authUser))
        .sort(
          (a, b) =>
            new Date(b.lastMessageAt || b.updatedAt || b.createdAt).getTime() -
            new Date(a.lastMessageAt || a.updatedAt || a.createdAt).getTime()
        )
        .map((t) => serializeInquiry(t, authUser));
      return res.json(list);
    }

    const cleanName = String(authUser.name || '').trim();
    const matchClauses: any[] = [
      { buyerId: authUser.id },
      { artistId: authUser.id }
    ];
    if (cleanName) {
      matchClauses.push({ artistName: new RegExp(`^${escapeRegex(cleanName)}$`, 'i') });
    }

    const threads = await Inquiry.find({ $or: matchClauses }).sort({ lastMessageAt: -1, updatedAt: -1 });
    return res.json(threads.map((t) => serializeInquiry(t, authUser)));
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to fetch inquiries.' });
  }
});

app.post('/api/inquiries', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to inquire about an artwork.' });
    }

    const {
      artworkId,
      artworkTitle,
      artworkImageUrl,
      artworkDescription,
      artworkPrice,
      artworkCategory,
      artworkMedium,
      artworkLocation,
      artistId,
      artistName
    } = req.body || {};

    const rawArtworkId = String(artworkId || '').trim().slice(0, 120);
    const rawTitle = String(artworkTitle || '').trim().slice(0, 200);
    if (!rawArtworkId || !rawTitle) {
      return res.status(400).json({ message: 'Artwork ID and title are required to start an inquiry.' });
    }

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }

      const existing = memStore.inquiries.find(
        (t) => String(t.buyerId) === String(authUser.id) && String(t.artworkId) === rawArtworkId
      );
      if (existing) {
        return res.json({ created: false, inquiry: serializeInquiry(existing, authUser) });
      }

      const memArt = memStore.artworks.find((a) => String(a.id || a._id) === rawArtworkId);
      const resolvedArtistName = String(memArt?.artist || artistName || 'Local Artisan').trim().slice(0, 120);
      const seedMatch = findSeedArtist(String(memArt?.artistId || artistId || resolvedArtistName));
      const resolvedArtistId = String(memArt?.artistId || artistId || seedMatch?.id || '').trim().slice(0, 120);

      const now = new Date().toISOString();
      const id = `inq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const thread = {
        id,
        _id: id,
        artworkId: rawArtworkId,
        artworkTitle: String(memArt?.title || rawTitle).trim().slice(0, 200),
        artworkImageUrl: normalizeArtworkImageUrl(memArt?.imageUrl || artworkImageUrl),
        artworkDescription: String(memArt?.description || artworkDescription || '').trim().slice(0, 2000),
        artworkPrice: Number(memArt?.price ?? artworkPrice ?? 0),
        artworkCategory: String(memArt?.category || artworkCategory || '').trim().slice(0, 80),
        artworkMedium: String(memArt?.medium || artworkMedium || '').trim().slice(0, 120),
        artworkLocation: String(memArt?.location || artworkLocation || '').trim().slice(0, 160),
        buyerId: authUser.id,
        buyerName: authUser.name || 'Collector',
        artistId: resolvedArtistId,
        artistName: resolvedArtistName,
        messages: [],
        lastMessageText: '',
        lastMessageAt: now,
        buyerLastReadAt: now,
        artistLastReadAt: now,
        createdAt: now,
        updatedAt: now
      };
      memStore.inquiries.unshift(thread);
      return res.status(201).json({ created: true, inquiry: serializeInquiry(thread, authUser) });
    }

    const existing = await Inquiry.findOne({ buyerId: authUser.id, artworkId: rawArtworkId });
    if (existing) {
      return res.json({ created: false, inquiry: serializeInquiry(existing, authUser) });
    }

    let dbArt: any = null;
    if (mongoose.Types.ObjectId.isValid(rawArtworkId)) {
      dbArt = await Artwork.findById(rawArtworkId).lean();
    }

    const resolvedArtistName = String(dbArt?.artist || artistName || 'Local Artisan').trim().slice(0, 120);
    const seedMatch = findSeedArtist(String(dbArt?.artistId || artistId || resolvedArtistName));
    const resolvedArtistId = String(dbArt?.artistId || artistId || seedMatch?.id || '').trim().slice(0, 120);

    const now = new Date();
    try {
      const created = await Inquiry.create({
        artworkId: rawArtworkId,
        artworkTitle: String(dbArt?.title || rawTitle).trim().slice(0, 200),
        artworkImageUrl: normalizeArtworkImageUrl(dbArt?.imageUrl || artworkImageUrl),
        artworkDescription: String(dbArt?.description || artworkDescription || '').trim().slice(0, 2000),
        artworkPrice: Number(dbArt?.price ?? artworkPrice ?? 0),
        artworkCategory: String(dbArt?.category || artworkCategory || '').trim().slice(0, 80),
        artworkMedium: String(dbArt?.medium || artworkMedium || '').trim().slice(0, 120),
        artworkLocation: String(dbArt?.location || artworkLocation || '').trim().slice(0, 160),
        buyerId: authUser.id,
        buyerName: authUser.name || 'Collector',
        artistId: resolvedArtistId,
        artistName: resolvedArtistName,
        messages: [],
        lastMessageText: '',
        lastMessageAt: now,
        buyerLastReadAt: now,
        artistLastReadAt: now
      });
      return res.status(201).json({ created: true, inquiry: serializeInquiry(created, authUser) });
    } catch (createErr: any) {
      if (createErr?.code === 11000) {
        const dup = await Inquiry.findOne({ buyerId: authUser.id, artworkId: rawArtworkId });
        if (dup) {
          return res.json({ created: false, inquiry: serializeInquiry(dup, authUser) });
        }
      }
      throw createErr;
    }
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to open artwork inquiry.' });
  }
});

app.post('/api/inquiries/:id/messages', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to send messages.' });
    }

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ message: 'Message text cannot be empty.' });
    }
    if (text.length > 2000) {
      return res.status(400).json({ message: 'Message must be 2000 characters or fewer.' });
    }

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const thread = memStore.inquiries.find(
        (t) => t.id === req.params.id || t._id === req.params.id
      );
      if (!thread) {
        return res.status(404).json({ message: 'Inquiry thread not found.' });
      }

      const isBuyer = isInquiryBuyer(thread, authUser);
      const isArtistParticipant = isInquiryArtist(thread, authUser);
      if (!isBuyer && !isArtistParticipant) {
        return res.status(403).json({ message: 'You are not authorized to reply to this inquiry.' });
      }

      const senderRole: 'buyer' | 'artist' =
        isBuyer && !isArtistParticipant
          ? 'buyer'
          : isArtistParticipant && !isBuyer
            ? 'artist'
            : req.body?.senderRole === 'artist' && authUser.role === 'artist'
              ? 'artist'
              : 'buyer';

      const nowIso = new Date().toISOString();
      const msg = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: authUser.id,
        senderName: authUser.name || (senderRole === 'artist' ? 'Artist' : 'Buyer'),
        senderRole,
        text,
        createdAt: nowIso
      };

      thread.messages.push(msg);
      thread.lastMessageText = text.slice(0, 140);
      thread.lastMessageAt = nowIso;
      thread.updatedAt = nowIso;
      if (senderRole === 'buyer') {
        thread.buyerLastReadAt = nowIso;
      } else {
        thread.artistLastReadAt = nowIso;
      }

      return res.status(201).json({ inquiry: serializeInquiry(thread, authUser) });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid inquiry thread ID.' });
    }

    const thread = await Inquiry.findById(req.params.id);
    if (!thread) {
      return res.status(404).json({ message: 'Inquiry thread not found.' });
    }

    const isBuyer = isInquiryBuyer(thread, authUser);
    const isArtistParticipant = isInquiryArtist(thread, authUser);
    if (!isBuyer && !isArtistParticipant) {
      return res.status(403).json({ message: 'You are not authorized to reply to this inquiry.' });
    }

    const senderRole: 'buyer' | 'artist' =
      isBuyer && !isArtistParticipant
        ? 'buyer'
        : isArtistParticipant && !isBuyer
          ? 'artist'
          : req.body?.senderRole === 'artist' && authUser.role === 'artist'
            ? 'artist'
            : 'buyer';

    const now = new Date();
    const msg = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: authUser.id,
      senderName: authUser.name || (senderRole === 'artist' ? 'Artist' : 'Buyer'),
      senderRole,
      text,
      createdAt: now
    };

    thread.messages.push(msg);
    thread.lastMessageText = text.slice(0, 140);
    thread.lastMessageAt = now;
    if (senderRole === 'buyer') {
      thread.buyerLastReadAt = now;
    } else {
      thread.artistLastReadAt = now;
    }

    await thread.save();
    return res.status(201).json({ inquiry: serializeInquiry(thread, authUser) });
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to send inquiry message.' });
  }
});

app.patch('/api/inquiries/:id/read', async (req: Request, res: Response) => {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return res.status(401).json({ message: 'Please sign in to update inquiry read status.' });
    }

    const ready = await ensureMongoReady();
    if (!ready) {
      if (MONGO_URI) {
        return res.status(503).json({ message: 'MongoDB Atlas is temporarily unavailable.' });
      }
      const thread = memStore.inquiries.find(
        (t) => t.id === req.params.id || t._id === req.params.id
      );
      if (!thread) {
        return res.status(404).json({ message: 'Inquiry thread not found.' });
      }
      const isBuyer = isInquiryBuyer(thread, authUser);
      const isArtistParticipant = isInquiryArtist(thread, authUser);
      if (!isBuyer && !isArtistParticipant) {
        return res.status(403).json({ message: 'Not authorized to access this inquiry.' });
      }
      const nowIso = new Date().toISOString();
      if (isBuyer && (!isArtistParticipant || req.body?.viewerRole !== 'artist')) {
        thread.buyerLastReadAt = nowIso;
      }
      if (isArtistParticipant && (!isBuyer || req.body?.viewerRole === 'artist')) {
        thread.artistLastReadAt = nowIso;
      }
      return res.json({ inquiry: serializeInquiry(thread, authUser) });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid inquiry thread ID.' });
    }

    const thread = await Inquiry.findById(req.params.id);
    if (!thread) {
      return res.status(404).json({ message: 'Inquiry thread not found.' });
    }

    const isBuyer = isInquiryBuyer(thread, authUser);
    const isArtistParticipant = isInquiryArtist(thread, authUser);
    if (!isBuyer && !isArtistParticipant) {
      return res.status(403).json({ message: 'Not authorized to access this inquiry.' });
    }

    const now = new Date();
    if (isBuyer && (!isArtistParticipant || req.body?.viewerRole !== 'artist')) {
      thread.buyerLastReadAt = now;
    }
    if (isArtistParticipant && (!isBuyer || req.body?.viewerRole === 'artist')) {
      thread.artistLastReadAt = now;
    }
    await thread.save();
    return res.json({ inquiry: serializeInquiry(thread, authUser) });
  } catch (err: any) {
    return res.status(500).json({ message: err?.message || 'Failed to mark inquiry as read.' });
  }
});

// Express error-handling fallback for Mongoose / database errors
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (
    err?.name === 'MongooseError' ||
    err?.name === 'MongoNetworkError' ||
    err?.message?.includes('buffering timed out')
  ) {
    console.warn('[AI Studio] Database offline — returning mock empty response');
    if (req.method === 'GET') {
      return res.json(req.path.endsWith('s') || req.path.endsWith('s/') ? [] : {});
    }
    return res.status(503).json({ error: 'Service temporarily unavailable (database offline)' });
  }
  next(err);
});

export default app;
