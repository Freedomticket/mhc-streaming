import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import { requireAdmin } from './middleware/adminAuth';
import dashboardRoutes from './routes/dashboard';
import userRoutes from './routes/users';
import contentRoutes from './routes/content';
import reportsRoutes from './routes/reports';
import revenueRoutes from './routes/revenue';
import payoutRoutes from './routes/payouts';
import spotlightRoutes from './routes/spotlight';
import trackRoutes from './routes/tracks';
import syncQuoteRoutes from './routes/syncQuotes';
import artistRoutes from './routes/artists';
import uploadLimitRoutes from './routes/uploadLimits';
import { getFrontPageRotation } from './lib/spotlight';
import { successResponse } from '@mhc/common';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3012;

// Middleware
app.use(helmet());
app.set('trust proxy', 1);
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:3001'],
  credentials: true,
}));
app.use(express.json());

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'admin-service' });
});

// Public: artists currently in the front-page rotation (private artists never appear)
app.get('/api/featured', async (_req, res) => {
  try {
    res.json(successResponse(await getFrontPageRotation()));
  } catch (error) {
    console.error('Featured rotation error:', error);
    res.status(500).json({ error: 'Failed to load featured artists' });
  }
});

// Protected admin routes - all require ADMIN role
app.use('/api/admin/dashboard', requireAdmin, dashboardRoutes);
app.use('/api/admin/users', requireAdmin, userRoutes);
app.use('/api/admin/videos', requireAdmin, contentRoutes);
app.use('/api/admin/reports', requireAdmin, reportsRoutes);
app.use('/api/admin/revenue', requireAdmin, revenueRoutes);
app.use('/api/admin/payouts', requireAdmin, payoutRoutes);
app.use('/api/admin/spotlight', requireAdmin, spotlightRoutes);
app.use('/api/admin/tracks', requireAdmin, trackRoutes);
app.use('/api/admin/sync-quotes', requireAdmin, syncQuoteRoutes);
app.use('/api/admin/artists', requireAdmin, artistRoutes);
app.use('/api/admin/upload-limits', requireAdmin, uploadLimitRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Admin service running on port ${PORT}`);
});
