import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import path from 'path';
import { installCrashAlerts, alert } from '@mhc/common';
import authRoutes from './routes/auth';
import accountRoutes from './routes/account';
import foundersRoutes from './routes/founders';
import intakeRoutes from './routes/intake';
import verifyEmailRoutes from './routes/verifyEmail';
import { errorHandler } from './middleware/errorHandler';

// Load .env from service directory
dotenv.config({ path: path.resolve(__dirname, '../.env') });
// Fallback to root .env
if (!process.env.JWT_SECRET) {
  dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
}

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:3001'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'auth-service', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth/verify-email', verifyEmailRoutes);
app.use('/api/auth', accountRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/founders', foundersRoutes);
app.use('/api/intake', intakeRoutes);

// Error handler
app.use(errorHandler);

installCrashAlerts('auth-service');

// Warn the operator (never block startup) when the signing secret is weak.
if (process.env.NODE_ENV === 'production') {
  const s = process.env.JWT_SECRET || '';
  if (s.length < 32 || /changeme|secret|password|preflight|example/i.test(s)) {
    void alert('weak_jwt_secret', 'JWT_SECRET is short or looks like a placeholder; set a random 48+ character value.', { length: s.length });
  }
}

app.listen(PORT, () => {
  console.log(`🔐 Auth service running on port ${PORT}`);
});
