import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import Stripe from 'stripe';
import { alert, installCrashAlerts } from '@mhc/common';
import { createPayoutRouter, handleAccountUpdated } from './payouts';
import { createPurchaseRouter, handlePurchasePaid, handlePurchaseRefunded } from './purchases';
import { createLicensingRouter } from './licensing';
import { createSupportRouter, handleSupportCheckout, handleSupportInvoicePaid, handleSupportSubscriptionChange } from './support';
import { prisma } from '@mhc/database';
import { successResponse, errorResponse, ERROR_CODES, HTTP_STATUS, TIER_CONFIG, authenticateToken, AuthRequest } from '@mhc/common';
import {
  createHybridRouter,
  handleSyncLicensePaid,
  syncProductionHouseFromSubscription,
  handleProductionHouseInvoicePaid,
} from './hybrid';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3004;

// Initialize Stripe (optional - can work without it for development)
const stripe = process.env.STRIPE_SECRET_KEY 
  ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2023-10-16' })
  : null;

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:3001'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
// Stripe signature verification needs the exact raw bytes — this must run BEFORE express.json()
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    service: 'payment-service', 
    stripe: stripe ? 'enabled' : 'disabled',
    timestamp: new Date().toISOString() 
  });
});

// Production house subscriptions, sync licenses, certificates
app.use('/api/payments', createHybridRouter(stripe));
app.use('/api/payments', createPurchaseRouter(stripe));
app.use('/api/payments', createSupportRouter(stripe));
app.use('/api/payments', createPayoutRouter(stripe));
app.use('/api/payments', createLicensingRouter());

// Get subscription tiers
app.get('/api/payments/tiers', (req, res) => {
  res.json(successResponse(TIER_CONFIG));
});

// Get current user subscription
app.get('/api/payments/subscription', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.userId; // caller's own subscription only
    
    const subscription = await prisma.subscription.findUnique({
      where: { userId: userId as string },
    });
    
    if (!subscription) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Subscription not found' })
      );
    }
    
    res.json(successResponse(subscription));
  } catch (error) {
    console.error('Get subscription error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to fetch subscription' })
    );
  }
});

// Create or upgrade subscription
app.post('/api/payments/subscribe', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.userId;
    const { tier } = req.body;
    
    if (!tier) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'tier is required' })
      );
    }
    
    const tierConfig = TIER_CONFIG[tier as keyof typeof TIER_CONFIG];
    if (!tierConfig) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json(
        errorResponse({ code: ERROR_CODES.INVALID_INPUT, message: 'Invalid tier' })
      );
    }
    
    // Never hand out a plan without real payment in production
    if (!stripe && process.env.NODE_ENV === 'production') {
      void alert('payments_not_configured', 'A customer tried to subscribe but Stripe is not configured', { path: 'subscribe' });
      return res.status(503).json(
        errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: 'Payments are not configured' })
      );
    }

    // Look up user to check founder status
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.USER_NOT_FOUND, message: 'User not found' })
      );
    }

    // Apply 50% permanent founder discount
    const isFounder = (user as any).isFounder === true;
    const basePrice = tierConfig.price; // already in cents
    const finalPrice = isFounder ? Math.round(basePrice * 0.5) : basePrice;
    const priceLabel = isFounder ? `${tier} (Founder 50% off)` : `${tier} Subscription`;

    // For development: just update the database without Stripe (guarded above)
    if (!stripe) {
      const subscription = await prisma.subscription.upsert({
        where: { userId },
        update: {
          tier,
          status: 'ACTIVE',
          amount: finalPrice,
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
        },
        create: {
          userId,
          tier,
          status: 'ACTIVE',
          amount: finalPrice,
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });

      return res.json(successResponse({
        subscription,
        isFounder,
        finalPrice,
        message: isFounder
          ? 'Subscription activated (dev mode) — Founder 50% discount applied'
          : 'Subscription activated (dev mode)',
      }));
    }

    // Production: Create Stripe checkout session with founder discount applied
    const session = await stripe!.checkout.sessions.create({
      customer_email: user.email,
      payment_method_types: ['card'],
      line_items: [{
        price_data: {
          currency: 'usd',
          product_data: {
            name: priceLabel,
            description: isFounder
              ? `Permanent 50% founding artist discount — ${tierConfig.features.join(', ')}`
              : tierConfig.features.join(', '),
          },
          unit_amount: finalPrice,
          recurring: {
            interval: 'month',
          },
        },
        quantity: 1,
      }],
      mode: 'subscription',
      success_url: `${process.env.FRONTEND_URL}/subscription/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.FRONTEND_URL}/subscription/cancel`,
      metadata: {
        userId,
        tier,
        isFounder: String(isFounder),
      },
    });

    res.json(successResponse({ sessionId: session.id, url: session.url, isFounder, finalPrice }));
  } catch (error: any) {
    console.error('Subscribe error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.PAYMENT_FAILED, message: error.message })
    );
  }
});

// Cancel subscription
app.post('/api/payments/cancel', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.userId;
    
    const subscription = await prisma.subscription.findUnique({
      where: { userId },
    });
    
    if (!subscription) {
      return res.status(HTTP_STATUS.NOT_FOUND).json(
        errorResponse({ code: ERROR_CODES.NOT_FOUND, message: 'Subscription not found' })
      );
    }
    
    // Cancel in Stripe if configured
    if (stripe && subscription.stripeSubscriptionId) {
      await stripe.subscriptions.update(subscription.stripeSubscriptionId, {
        cancel_at_period_end: true,
      });
    }
    
    // Update database
    const updatedSubscription = await prisma.subscription.update({
      where: { userId },
      data: {
        cancelAtPeriodEnd: true,
        status: 'CANCELED',
      },
    });
    
    res.json(successResponse(updatedSubscription));
  } catch (error) {
    console.error('Cancel subscription error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json(
      errorResponse({ code: ERROR_CODES.INTERNAL_ERROR, message: 'Failed to cancel subscription' })
    );
  }
});

// Stripe webhook handler
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!stripe) {
    return res.status(503).json({ error: 'Stripe not configured' });
  }
  
  const sig = req.headers['stripe-signature'];
  
  try {
    const event = stripe.webhooks.constructEvent(
      req.body,
      sig!,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
    
    // Handle the event
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const kind = session.metadata?.kind;
        if (kind === 'sync_license') {
          await handleSyncLicensePaid(session);
        } else if (kind === 'purchase') {
          const outcome = await handlePurchasePaid(session);
          console.log('Purchase checkout', session.id, outcome);
        } else if (kind === 'artist_support') {
          await handleSupportCheckout(stripe, session);
        } else if (kind === 'production_house') {
          // Account activation + revenue split are driven by subscription / invoice events
          console.log('Production house checkout completed:', session.id);
        } else {
          await handleCheckoutComplete(session);
        }
        break;
      }

      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        if (await handleSupportSubscriptionChange(subscription)) {
          // artist support handled
        } else if (subscription.metadata?.kind === 'production_house') {
          await syncProductionHouseFromSubscription(subscription);
        } else {
          await handleSubscriptionUpdate(subscription);
        }
        break;
      }

      case 'account.updated':
        await handleAccountUpdated(event.data.object as Stripe.Account);
        break;

      case 'charge.refunded':
        await handlePurchaseRefunded(event.data.object as Stripe.Charge);
        break;

      case 'invoice.paid': {
        const invoice = event.data.object as Stripe.Invoice;
        if (!(await handleSupportInvoicePaid(stripe, invoice))) await handleProductionHouseInvoicePaid(stripe, invoice);
        break;
      }
    }
    
    res.json({ received: true });
  } catch (error: any) {
    console.error('Webhook error:', error);
    void alert('webhook_failed', 'A Stripe webhook failed. If this is not a bad signature from a stranger, money may not have been recorded.', { error: error.message });
    res.status(400).send(`Webhook Error: ${error.message}`);
  }
});

async function handleCheckoutComplete(session: Stripe.Checkout.Session) {
  const { userId, tier } = session.metadata!;
  
  await prisma.subscription.upsert({
    where: { userId },
    update: {
      tier: tier as any,
      status: 'ACTIVE',
      stripeCustomerId: session.customer as string,
      stripeSubscriptionId: session.subscription as string,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
    create: {
      userId,
      tier: tier as any,
      status: 'ACTIVE',
      stripeCustomerId: session.customer as string,
      stripeSubscriptionId: session.subscription as string,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
}

async function handleSubscriptionUpdate(subscription: Stripe.Subscription) {
  const sub = await prisma.subscription.findFirst({
    where: { stripeSubscriptionId: subscription.id },
  });
  
  if (sub) {
    await prisma.subscription.update({
      where: { id: sub.id },
      data: {
        status: subscription.status === 'active' ? 'ACTIVE' : 'CANCELED',
        currentPeriodStart: new Date(subscription.current_period_start * 1000),
        currentPeriodEnd: new Date(subscription.current_period_end * 1000),
      },
    });
  }
}

installCrashAlerts('payment-service');

app.listen(PORT, () => {
  console.log(`💳 Payment service running on port ${PORT}`);
  console.log(`Stripe: ${stripe ? 'enabled' : 'disabled (dev mode)'}`);
});
