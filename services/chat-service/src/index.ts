import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import { prisma } from '@mhc/database';
import crypto from 'crypto';
import { successResponse, errorResponse, ERROR_CODES, HTTP_STATUS, verifyAccessTokenString } from '@mhc/common';

dotenv.config();

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:3001'],
    methods: ['GET', 'POST'],
  },
});

const PORT = process.env.PORT || 3008;

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:3001'],
  credentials: true,
}));
app.use(express.json({ limit: '64kb' }));

// Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'chat-service',
    timestamp: new Date().toISOString() 
  });
});

// Get chat messages for a stream
app.get('/api/chat/:streamId/messages', async (req, res) => {
  try {
    const { streamId } = req.params;
    const { limit = '50' } = req.query;

    const messages = await prisma.chatMessage.findMany({
      where: { streamId },
      orderBy: { createdAt: 'asc' },
      take: Math.min(Math.max(parseInt(limit as string, 10) || 50, 1), 100),
    });

    res.json(successResponse({
      streamId,
      messages,
      limit: Math.min(Math.max(parseInt(limit as string, 10) || 50, 1), 100),
    }));
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to fetch messages' })
    );
  }
});

// WebSocket connection handling
//
// Identity comes ONLY from a verified JWT sent in the handshake
// (socket.handshake.auth.token). Client-supplied userId/username are ignored, so
// nobody can speak as ISM, NO FM or any other account.
const MAX_MESSAGE_LENGTH = 500;
const MIN_MESSAGE_INTERVAL_MS = 1000;
const STREAM_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

io.use(async (socket, next) => {
  try {
    const user = verifyAccessTokenString(socket.handshake.auth?.token);
    if (!user) return next(new Error('Authentication required'));
    const dbUser = await prisma.user.findUnique({
      where: { id: user.userId },
      select: { id: true, username: true, displayName: true },
    });
    if (!dbUser) return next(new Error('Authentication required'));
    socket.data.userId = dbUser.id;
    socket.data.username = dbUser.displayName || dbUser.username;
    socket.data.lastMessageAt = 0;
    next();
  } catch {
    next(new Error('Authentication required'));
  }
});

io.on('connection', (socket) => {
  console.log(`User connected: ${socket.id} (${socket.data.userId})`);

  socket.on('join-stream', (streamId: unknown) => {
    if (typeof streamId !== 'string' || !STREAM_ID_RE.test(streamId)) return;
    socket.join(streamId);
    socket.to(streamId).emit('user-joined', { socketId: socket.id });
  });

  socket.on('leave-stream', (streamId: unknown) => {
    if (typeof streamId !== 'string' || !STREAM_ID_RE.test(streamId)) return;
    socket.leave(streamId);
    socket.to(streamId).emit('user-left', { socketId: socket.id });
  });

  socket.on('chat-message', async (data: { streamId?: unknown; message?: unknown }) => {
    if (!data || typeof data.streamId !== 'string' || !STREAM_ID_RE.test(data.streamId)) return;
    if (typeof data.message !== 'string') return;
    // Must have joined the room to speak in it
    if (!socket.rooms.has(data.streamId)) return;

    const now = Date.now();
    if (now - socket.data.lastMessageAt < MIN_MESSAGE_INTERVAL_MS) {
      socket.emit('chat-error', { code: 'RATE_LIMIT', message: 'You are sending messages too fast' });
      return;
    }
    // Strip control characters, trim, cap length
    const message = data.message.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!message) return;
    socket.data.lastMessageAt = now;

    const messageData = {
      id: `msg_${crypto.randomUUID()}`,
      streamId: data.streamId,
      userId: socket.data.userId as string,
      username: socket.data.username as string,
      message,
      timestamp: new Date().toISOString(),
    };

    io.to(data.streamId).emit('chat-message', messageData);

    // Persist to database (fire-and-forget; don't block socket response)
    prisma.chatMessage.create({
      data: {
        id: messageData.id,
        streamId: messageData.streamId,
        userId: messageData.userId,
        username: messageData.username,
        message,
      },
    }).catch((err: Error) => console.error('Chat persist error:', err));
  });

  socket.on('disconnect', () => {
    console.log(`User disconnected: ${socket.id}`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`💬 Chat service running on port ${PORT}`);
});
