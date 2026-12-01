import mongoose from 'mongoose';

// User Schema (Email or Phone Verification + Password)
const userSchema = new mongoose.Schema(
  {
    phone: { type: String, default: null, sparse: true },
    email: { type: String, default: null, sparse: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['artist', 'buyer'], required: true },
    name: { type: String, required: true },
    location: { type: String, default: 'Bengaluru Local' },
    roughLat: { type: Number, default: null },
    roughLng: { type: Number, default: null },
    roughLocationLabel: { type: String, default: '' },
    roughGeoUpdatedAt: { type: Date, default: null },
    bio: { type: String, default: '' },
    specialization: { type: String, default: 'Fine Arts' },
    profileImage: { type: String, default: '' },
    isVerified: { type: Boolean, default: true },
    likedArtworkIds: [{ type: String }],
    collections: [
      {
        id: { type: String, required: true },
        name: { type: String, required: true },
        artworkIds: [{ type: String }],
        createdAt: { type: Date, default: Date.now }
      }
    ]
  },
  { timestamps: true }
);

// Artwork Schema
const artworkSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    artist: { type: String, required: true },
    artistId: { type: String },
    artistSpecialization: { type: String, default: '' },
    category: { type: String, required: true },
    price: { type: Number, required: true },
    medium: { type: String, default: 'Canvas & Mixed Medium' },
    dimensions: { type: String, default: 'Custom' },
    description: { type: String, default: '' },
    imageUrl: { type: String, required: true },
    location: { type: String, required: true },
    roughLat: { type: Number, default: null },
    roughLng: { type: Number, default: null },
    roughLocationLabel: { type: String, default: '' },
    roughGeoUpdatedAt: { type: Date, default: null },
    likes: { type: Number, default: 0 },
    featured: { type: Boolean, default: false }
  },
  { timestamps: true }
);

// Custom Demand Request Schema
const customRequestSchema = new mongoose.Schema(
  {
    buyerId: { type: String, default: '' },
    buyerName: { type: String, required: true },
    title: { type: String, required: true },
    category: { type: String, default: 'Modern Art' },
    budgetMin: { type: Number, default: 5000 },
    budgetMax: { type: Number, default: 20000 },
    deadline: String,
    description: String,
    location: { type: String, default: 'Bengaluru' },
    status: { type: String, default: 'open' },
    bids: [
      {
        id: String,
        artistId: { type: String, default: '' },
        artistName: String,
        amount: Number,
        daysEst: Number,
        proposal: String,
        status: { type: String, default: 'Pending' },
        timestamp: { type: String, default: '' },
        createdAt: { type: Date, default: Date.now }
      }
    ]
  },
  { timestamps: true }
);

// Artist Bids Schema
const bidSchema = new mongoose.Schema(
  {
    requestId: { type: String, required: true },
    artistId: { type: String, default: '' },
    artistName: String,
    amount: { type: Number, required: true },
    daysEst: Number,
    proposal: String,
    status: { type: String, default: 'Pending' }
  },
  { timestamps: true }
);

// Auction Schema
const auctionSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    artist: { type: String, required: true },
    category: String,
    startingBid: Number,
    currentBid: Number,
    endTime: Date,
    imageUrl: String,
    bidsCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

export const User = mongoose.models.User || mongoose.model('User', userSchema);
export const Artwork = mongoose.models.Artwork || mongoose.model('Artwork', artworkSchema);
export const CustomRequest = mongoose.models.CustomRequest || mongoose.model('CustomRequest', customRequestSchema);
export const Bid = mongoose.models.Bid || mongoose.model('Bid', bidSchema);
export const Auction = mongoose.models.Auction || mongoose.model('Auction', auctionSchema);
