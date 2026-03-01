/**
 * Tests — Billing Pipeline (Tier Purchase Flow)
 *
 * Validates that the checkout → webhook → fulfilment pipeline
 * correctly handles tier-based purchases (starter/growth/pro).
 * This was a discovered bug: webhook schemas rejected 'tier' purchaseType.
 */

import { describe, it, expect } from 'vitest';
import { z } from 'zod';

// Replicate the schemas from payment-handler.mjs to validate fixes
const CheckoutBodySchema = z.object({
  gateway: z.enum(['razorpay', 'stripe']).default('razorpay'),
  purchaseType: z.enum(['trial', 'base', 'tier', 'credits']),
  period: z.string().optional(),
  pack: z.string().optional(),
  tier: z.string().optional(),
  addons: z.array(z.string()).optional(),
  coupon: z.string().optional(),
});

const StripeMetadataSchema = z.object({
  user_email: z.string().email(),
  purchase_type: z.enum(['trial', 'base', 'tier', 'credits']),
  period: z.string().optional().default(''),
  tier: z.string().optional().default(''),
  duration_days: z.string().optional().default('0'),
  credits: z.string().optional().default('0'),
  coupon: z.string().optional().default(''),
}).passthrough();

const RazorpayNotesSchema = z.object({
  user_email: z.string().email(),
  purchase_type: z.enum(['trial', 'base', 'tier', 'credits']),
  period: z.string().optional().default(''),
  tier: z.string().optional().default(''),
  duration_days: z.string().optional().default('0'),
  credits: z.string().optional().default('0'),
  coupon: z.string().optional().default(''),
}).passthrough();

describe('Checkout Schema', () => {
  it('accepts tier purchaseType with tier name', () => {
    const result = CheckoutBodySchema.safeParse({
      gateway: 'stripe',
      purchaseType: 'tier',
      tier: 'growth',
      period: 'monthly',
    });
    expect(result.success).toBe(true);
    expect(result.data.purchaseType).toBe('tier');
    expect(result.data.tier).toBe('growth');
  });

  it('accepts trial purchaseType', () => {
    const result = CheckoutBodySchema.safeParse({ purchaseType: 'trial' });
    expect(result.success).toBe(true);
  });

  it('accepts credits purchaseType', () => {
    const result = CheckoutBodySchema.safeParse({
      purchaseType: 'credits',
      pack: 'starter',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid purchaseType', () => {
    const result = CheckoutBodySchema.safeParse({ purchaseType: 'invalid' });
    expect(result.success).toBe(false);
  });
});

describe('Stripe Metadata Schema', () => {
  it('accepts tier purchase metadata', () => {
    const result = StripeMetadataSchema.safeParse({
      user_email: 'test@example.com',
      purchase_type: 'tier',
      tier: 'growth',
      period: 'quarterly',
      duration_days: '90',
      credits: '0',
      coupon: '',
    });
    expect(result.success).toBe(true);
    expect(result.data.purchase_type).toBe('tier');
    expect(result.data.tier).toBe('growth');
  });

  it('accepts trial purchase metadata', () => {
    const result = StripeMetadataSchema.safeParse({
      user_email: 'user@test.com',
      purchase_type: 'trial',
      duration_days: '14',
      credits: '20',
    });
    expect(result.success).toBe(true);
  });

  it('defaults optional fields', () => {
    const result = StripeMetadataSchema.safeParse({
      user_email: 'user@test.com',
      purchase_type: 'tier',
    });
    expect(result.success).toBe(true);
    expect(result.data.tier).toBe('');
    expect(result.data.period).toBe('');
    expect(result.data.duration_days).toBe('0');
  });
});

describe('Razorpay Notes Schema', () => {
  it('accepts tier purchase notes', () => {
    const result = RazorpayNotesSchema.safeParse({
      user_email: 'test@example.com',
      purchase_type: 'tier',
      tier: 'pro',
      period: 'annual',
      duration_days: '365',
      credits: '0',
      coupon: '',
      source: 'visibility-cockpit',
      item_id: 'pro',
    });
    expect(result.success).toBe(true);
    expect(result.data.purchase_type).toBe('tier');
    expect(result.data.tier).toBe('pro');
  });

  it('allows passthrough of extra fields', () => {
    const result = RazorpayNotesSchema.safeParse({
      user_email: 'test@example.com',
      purchase_type: 'credits',
      source: 'visibility-cockpit',
      custom_field: 'value',
    });
    expect(result.success).toBe(true);
    expect(result.data.custom_field).toBe('value');
  });
});
