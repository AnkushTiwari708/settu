import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
  email: z.string().trim().email('Enter a valid email address').max(120),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
  role: z.enum(['farmer', 'buyer']),
  village: z.string().trim().min(2, 'Village or locality is required').max(80),
  district: z.string().trim().min(2, 'District is required').max(60),
  preferredLang: z.enum(['hi', 'en']).default('en'),
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Phone or email is required').max(120),
  password: z.string().min(6, 'Password is required').max(72),
});

export const createListingSchema = z.object({
  cropId: z.string().trim().min(1, 'Crop selection is required').max(60),
  quantityKg: z.coerce.number().positive('Quantity must be positive').max(250000),
  unit: z.enum(['kg', 'quintal']).default('kg'),
  pricePerKgInr: z.coerce.number().positive('Price must be positive').max(10000),
  grade: z.enum(['A+', 'A', 'B', 'C']),
  village: z.string().trim().min(2).max(80),
  district: z.string().trim().min(2).max(60),
  harvestDate: z.string().trim().min(8).max(30),
  photoUrl: z.string().trim().min(1, 'Produce photo is required').max(300),
  description: z.string().trim().min(5, 'Add a short crop note').max(500),
  moistureOk: z.boolean().default(true),
  uniformColor: z.boolean().default(true),
  noPestDamage: z.boolean().default(true),
  cleanSorting: z.boolean().default(true),
});

export const moderateListingSchema = z.object({
  status: z.enum(['active', 'rejected', 'paused']),
  moderationNote: z.string().trim().max(240).default(''),
});

export const createOfferSchema = z.object({
  listingId: z.string().trim().min(1),
  quantityKg: z.coerce.number().positive().max(250000),
  offeredPricePerKgInr: z.coerce.number().positive().max(10000),
  note: z.string().trim().max(240).default(''),
});

export const respondOfferSchema = z.object({
  action: z.enum(['accept', 'reject', 'counter']),
  counterPricePerKgInr: z.coerce.number().positive().max(10000).optional(),
  note: z.string().trim().max(240).default(''),
});

export const createOrderSchema = z.object({
  listingId: z.string().trim().min(1),
  quantityKg: z.coerce.number().positive().max(250000),
  deliveryMode: z.enum(['settu_delivery', 'self_pickup']),
  deliveryAddress: z.string().trim().min(5, 'Delivery or pickup point is required').max(240),
  offerId: z.string().trim().optional(),
  idempotencyKey: z.string().trim().min(6).max(80).optional(),
});

export const farmerDecisionSchema = z.object({
  decision: z.enum(['confirm', 'reject']),
  note: z.string().trim().max(240).default(''),
});

export const agentVerifySchema = z.object({
  verifiedWeightKg: z.coerce.number().positive().max(250000),
  verifiedGrade: z.enum(['A+', 'A', 'B', 'C']),
  verificationNote: z.string().trim().min(3).max(300),
  overrideMismatch: z.boolean().default(false),
});

export const logisticsActionSchema = z.object({
  action: z.enum(['assign_pickup', 'confirm_pickup', 'mark_in_transit', 'confirm_delivery']),
  driverId: z.string().trim().optional(),
  vehicleNumber: z.string().trim().max(30).optional(),
  pickupScheduledAt: z.string().trim().max(50).optional(),
  proofUrl: z.string().trim().max(300).optional(),
  note: z.string().trim().max(300).default(''),
});

export const buyerDecisionSchema = z.object({
  decision: z.enum(['accept', 'dispute']),
  reason: z.string().trim().max(300).optional(),
  evidenceNote: z.string().trim().max(400).optional(),
  evidencePhotoUrl: z.string().trim().max(300).optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  review: z.string().trim().max(240).optional(),
});

export const disputeResolutionSchema = z.object({
  resolution: z.enum(['release_to_farmer', 'refund_to_buyer']),
  resolutionNote: z.string().trim().min(4, 'Resolution note is required').max(400),
});

export const kycUpdateSchema = z.object({
  kycStatus: z.enum(['verified', 'rejected', 'pending']),
  kycNote: z.string().trim().max(240).default(''),
});

export const catalogCreateSchema = z.object({
  nameEn: z.string().trim().min(2).max(60),
  nameHi: z.string().trim().min(1).max(60),
  category: z.enum(['perishable', 'grain_pulse']),
  defaultUnit: z.enum(['kg', 'quintal']),
  sampleMandiRefPriceInrPerKg: z.coerce.number().positive().max(10000),
  samplePriceSource: z.string().trim().min(3).max(120),
  samplePriceDate: z.string().trim().min(4).max(30),
});

export const platformConfigSchema = z.object({
  buyerPlatformFeePercent: z.coerce.number().min(0).max(15),
  farmerCommissionPercent: z.coerce.number().min(0).max(15),
  perKgDeliveryFeeInr: z.coerce.number().min(0).max(50),
  minDeliveryFeeInr: z.coerce.number().min(0).max(5000),
  perishableInspectionHours: z.coerce.number().int().min(1).max(72),
  grainInspectionHours: z.coerce.number().int().min(1).max(168),
  weightTolerancePercent: z.coerce.number().min(0).max(25),
  payoutWindowHours: z.coerce.number().int().min(1).max(168),
});
