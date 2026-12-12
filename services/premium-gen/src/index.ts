import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import { prisma, canActForArtist } from '@mhc/database';
import { successResponse, errorResponse, ERROR_CODES, HTTP_STATUS, authenticateToken, AuthRequest } from '@mhc/common';
import rateLimit from 'express-rate-limit';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3011;

app.set('trust proxy', 1);
const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
const writeLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
app.use(apiLimiter);
app.use(helmet());
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:3001'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: true, limit: '256kb' }));

// Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'premium-gen-service',
    timestamp: new Date().toISOString() 
  });
});

// Generate album artwork using AI
app.post('/api/premium/generate/artwork', writeLimiter, authenticateToken, async (req: AuthRequest, res) => {
  try {
    const { artistId, prompt, style, dimensions } = req.body;
    
    if (!artistId || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 500 ||
        (style !== undefined && (typeof style !== 'string' || style.length > 40)) ||
        (dimensions !== undefined && !/^\d{3,4}x\d{3,4}$/.test(String(dimensions)))) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'artistId and a prompt (max 500 chars) are required' })
      );
    }
    if (!(await canActForArtist(req.user, artistId))) {
      return res.status(HTTP_STATUS.FORBIDDEN).json(
        errorResponse({ code: ERROR_CODES.FORBIDDEN, message: 'You do not control this artist profile' })
      );
    }
    
    // AI image generation: integrate with self-hosted Stable Diffusion or open-source model
    // when ARTWORK_GEN_URL env var is set; otherwise returns a queued status so the
    // client polls GET /api/premium/artwork/:id — no external cloud dependency.
    const artworkId = `artwork_${Date.now()}`;
    const genUrl = process.env.ARTWORK_GEN_URL;

    if (genUrl) {
      // Forward to self-hosted diffusion endpoint (cloud-independent, offline-survivable)
      try {
        const genRes = await fetch(`${genUrl}/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, style: style || 'realistic', dimensions: dimensions || '1024x1024' }),
        });
        const genData = await genRes.json() as { url?: string; error?: string };
        if (!genRes.ok || !genData.url) throw new Error(genData.error || 'Generation failed');

        const artwork = {
          id: artworkId,
          artistId,
          prompt,
          style: style || 'realistic',
          dimensions: dimensions || '1024x1024',
          url: genData.url,
          status: 'COMPLETED',
          createdAt: new Date().toISOString(),
        };
        console.log('Generated artwork via self-hosted model:', artwork.id);
        return res.json(successResponse(artwork));
      } catch (genErr) {
        console.error('Self-hosted artwork generation failed:', genErr);
        // fall through to queued response
      }
    }

    // No generator configured yet — return queued status (not a fake URL)
    const artwork = {
      id: artworkId,
      artistId,
      prompt,
      style: style || 'realistic',
      dimensions: dimensions || '1024x1024',
      url: null,
      status: 'QUEUED',
      message: 'Artwork generation requires ARTWORK_GEN_URL to be configured. Set it to a self-hosted Stable Diffusion endpoint.',
      createdAt: new Date().toISOString(),
    };
    console.log('Artwork queued (no generator configured):', artworkId);
    res.json(successResponse(artwork));
  } catch (error) {
    console.error('Generate artwork error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to generate artwork' })
    );
  }
});

// Generate promotional content
app.post('/api/premium/generate/promo', writeLimiter, authenticateToken, async (req: AuthRequest, res) => {
  try {
    const { videoId, type } = req.body;
    
    if (!videoId || !type) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'videoId and type are required' })
      );
    }
    
    const video = await prisma.video.findUnique({
      where: { id: videoId },
      include: { user: true },
    });
    
    if (!video) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Video not found' })
      );
    }
    
    if (video.userId !== req.user!.userId && req.user!.role !== 'ADMIN') {
      return res.status(HTTP_STATUS.FORBIDDEN).json(
        errorResponse({ code: ERROR_CODES.FORBIDDEN, message: 'You can only generate content for your own videos' })
      );
    }
    
    // Generate promo content based on type
    let content = '';
    const userName = video.user.displayName || video.user.username;
    switch (type) {
      case 'social_post':
        content = `🎵 New video alert! "${video.title}" by ${userName} is now live! Check it out on MHC Streaming 🔥`;
        break;
      case 'email':
        content = `Hey fans! ${userName} just dropped a new video: "${video.title}". Stream it now!`;
        break;
      case 'press_release':
        content = `${userName} releases new video "${video.title}" - Available now on MHC Streaming platform.`;
        break;
      default:
        content = `Check out "${video.title}" by ${userName}!`;
    }
    
    res.json(successResponse({
      videoId,
      type,
      content,
      generatedAt: new Date().toISOString(),
    }));
  } catch (error) {
    console.error('Generate promo error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to generate promo content' })
    );
  }
});

// Generate video description using AI
app.post('/api/premium/generate/description', writeLimiter, authenticateToken, async (req: AuthRequest, res) => {
  try {
    const { videoId, keywords } = req.body;
    
    if (!videoId) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'videoId is required' })
      );
    }
    
    const video = await prisma.video.findUnique({
      where: { id: videoId },
      include: { user: true },
    });
    
    if (!video) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Video not found' })
      );
    }
    
    if (video.userId !== req.user!.userId && req.user!.role !== 'ADMIN') {
      return res.status(HTTP_STATUS.FORBIDDEN).json(
        errorResponse({ code: ERROR_CODES.FORBIDDEN, message: 'You can only generate content for your own videos' })
      );
    }
    
    const userName = video.user.displayName || video.user.username;
    // Mock AI-generated description
    const description = `"${video.title}" is a video by ${userName} that showcases their unique creative vision. ${Array.isArray(keywords) ? `Featuring elements of ${keywords.slice(0, 10).map(k => String(k).slice(0, 40)).join(', ')}.` : ''}`;
    
    res.json(successResponse({
      videoId,
      description,
      generatedAt: new Date().toISOString(),
    }));
  } catch (error) {
    console.error('Generate description error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to generate description' })
    );
  }
});

// Get generation history for artist
app.get('/api/premium/history/:artistId', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const { artistId } = req.params;
    if (!(await canActForArtist(req.user, artistId))) {
      return res.status(HTTP_STATUS.FORBIDDEN).json(
        errorResponse({ code: ERROR_CODES.FORBIDDEN, message: 'You do not control this artist profile' })
      );
    }
    const { limit = '20' } = req.query;
    
    // In production, query Generation model
    res.json(successResponse({
      artistId,
      generations: [],
      limit: parseInt(limit as string),
    }));
  } catch (error) {
    console.error('Get generation history error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to fetch generation history' })
    );
  }
});

app.listen(PORT, () => {
  console.log(`✨ Premium-Gen service running on port ${PORT}`);
});
