import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLATFORM_CONFIG,
  canRolePerformAction,
  canTransitionOrderState,
  checkWeightAndGradeMismatch,
  computeOrderPricing,
  computePayoutDetails,
  evaluateDemoAiGrading,
  getInspectionWindowHours,
} from '../../src/shared/workflow.ts';
import {
  createListingSchema,
  createOrderSchema,
  registerSchema,
} from '../../src/shared/validation.ts';
import { parseVoiceListingPhrase } from '../../src/shared/i18n.ts';

describe('Settu Workflow & Business Logic Unit Tests', () => {
  it('computes inspection windows: 6h for perishables and 24h for grains/pulses', () => {
    expect(getInspectionWindowHours('perishable')).toBe(6);
    expect(getInspectionWindowHours('grain_pulse')).toBe(24);
  });

  it('computes itemised buyer pricing and farmer net payout accurately', () => {
    const deliveryPricing = computeOrderPricing(200, 30, 'settu_delivery', DEFAULT_PLATFORM_CONFIG);
    expect(deliveryPricing.produceSubtotalInr).toBe(6000);
    expect(deliveryPricing.buyerPlatformFeeInr).toBe(120);
    expect(deliveryPricing.logisticsFeeInr).toBe(300);
    expect(deliveryPricing.totalBuyerPayableInr).toBe(6420);
    expect(deliveryPricing.farmerCommissionInr).toBe(90);
    expect(deliveryPricing.farmerNetPayoutInr).toBe(5910);

    const selfPickupPricing = computeOrderPricing(50, 40, 'self_pickup', DEFAULT_PLATFORM_CONFIG);
    expect(selfPickupPricing.logisticsFeeInr).toBe(0);
    expect(selfPickupPricing.totalBuyerPayableInr).toBe(2040);
  });

  it('enforces minimum delivery fee for small orders', () => {
    const smallOrder = computeOrderPricing(20, 30, 'settu_delivery', DEFAULT_PLATFORM_CONFIG);
    expect(smallOrder.logisticsFeeInr).toBe(150);
  });

  it('validates allowed and disallowed order state transitions', () => {
    expect(canTransitionOrderState('PAYMENT_PENDING', 'AWAITING_FARMER_CONFIRMATION')).toBe(true);
    expect(canTransitionOrderState('AWAITING_FARMER_CONFIRMATION', 'CONFIRMED_BY_FARMER')).toBe(true);
    expect(canTransitionOrderState('PAYMENT_PENDING', 'COMPLETED')).toBe(false);
    expect(canTransitionOrderState('COMPLETED', 'DISPUTE_OPEN')).toBe(false);
    expect(canTransitionOrderState('DISPUTE_OPEN', 'DISPUTE_RESOLVED_RELEASED')).toBe(true);
  });

  it('pauses farmer payout during disputes and schedules within 24h on acceptance', () => {
    const paused = computePayoutDetails({
      status: 'DISPUTE_OPEN',
      paymentPaidAt: '2026-12-14T08:00:00.000Z',
      acceptedOrCompletedAt: null,
      inspectionEndsAt: '2026-12-14T18:00:00.000Z',
    });
    expect(paused.payoutStatus).toBe('PAUSED_DISPUTE');
    expect(paused.payoutTargetAt).toBeNull();

    const accepted = computePayoutDetails({
      status: 'BUYER_ACCEPTED',
      paymentPaidAt: '2026-12-14T08:00:00.000Z',
      acceptedOrCompletedAt: '2026-12-14T10:00:00.000Z',
      inspectionEndsAt: '2026-12-14T16:00:00.000Z',
      payoutWindowHours: 24,
    });
    expect(accepted.payoutStatus).toBe('SCHEDULED_24H');
    expect(accepted.payoutTargetAt).toBe('2026-12-15T10:00:00.000Z');
  });

  it('flags weight and grade mismatches beyond tolerance', () => {
    const ok = checkWeightAndGradeMismatch({
      orderedWeightKg: 500,
      verifiedWeightKg: 490,
      listedGrade: 'A',
      verifiedGrade: 'A',
      tolerancePercent: 5,
    });
    expect(ok.mismatch).toBe(false);

    const weightMismatch = checkWeightAndGradeMismatch({
      orderedWeightKg: 500,
      verifiedWeightKg: 440,
      listedGrade: 'A',
      verifiedGrade: 'A',
      tolerancePercent: 5,
    });
    expect(weightMismatch.mismatch).toBe(true);

    const gradeMismatch = checkWeightAndGradeMismatch({
      orderedWeightKg: 500,
      verifiedWeightKg: 500,
      listedGrade: 'A+',
      verifiedGrade: 'B',
    });
    expect(gradeMismatch.mismatch).toBe(true);
  });

  it('enforces role-based permissions accurately', () => {
    expect(canRolePerformAction('farmer', 'create_listing')).toBe(true);
    expect(canRolePerformAction('buyer', 'create_listing')).toBe(false);
    expect(canRolePerformAction('buyer', 'place_order')).toBe(true);
    expect(canRolePerformAction('field_agent', 'verify_quality_weight')).toBe(true);
    expect(canRolePerformAction('driver', 'resolve_dispute')).toBe(false);
    expect(canRolePerformAction('admin', 'resolve_dispute')).toBe(true);
  });

  it('labels DEMO AI quality grading honestly without claiming ML accuracy', () => {
    const res = evaluateDemoAiGrading({
      cropNameEn: 'Desi Tomato',
      moistureOk: true,
      uniformColor: true,
      noPestDamage: true,
      cleanSorting: true,
      hasPhoto: true,
    });
    expect(res.isDemoSimulation).toBe(true);
    expect(res.disclaimer).toContain('DEMO');
    expect(res.suggestedGrade).toBe('A+');
    expect(res.scoreOutOf100).toBe(100);
  });

  it('parses Hindi and English voice listing phrases deterministically', () => {
    const hi = parseVoiceListingPhrase('इंदौर सांवेर में 500 किलो देसी टमाटर 28 रुपये प्रति किलो');
    expect(hi.cropMatch).toBe('crop-tomato');
    expect(hi.quantityKg).toBe(500);
    expect(hi.pricePerKg).toBe(28);
    expect(hi.village).toBe('Sanwer');

    const en = parseVoiceListingPhrase('8 quintal Sharbati Wheat at 33 rupees in Depalpur');
    expect(en.cropMatch).toBe('crop-wheat');
    expect(en.quantityKg).toBe(800);
    expect(en.pricePerKg).toBe(33);
    expect(en.village).toBe('Depalpur');
  });

  it('validates registration, listing, and order schemas strictly', () => {
    const badReg = registerSchema.safeParse({
      name: 'A',
      phone: '12345',
      email: 'bad',
      password: '123',
      role: 'admin',
      village: 'Sanwer',
      district: 'Indore',
    });
    expect(badReg.success).toBe(false);

    const goodListing = createListingSchema.safeParse({
      cropId: 'crop-tomato',
      quantityKg: 250,
      unit: 'kg',
      pricePerKgInr: 28,
      grade: 'A',
      village: 'Sanwer',
      district: 'Indore',
      harvestDate: '2026-12-14',
      photoUrl: '/src/assets/images/crop_tomato_crate_1797263067553.jpg',
      description: 'Freshly harvested morning crates',
    });
    expect(goodListing.success).toBe(true);

    const badOrder = createOrderSchema.safeParse({
      listingId: 'list-tomato-1',
      quantityKg: -10,
      deliveryMode: 'self_pickup',
      deliveryAddress: 'Indore',
    });
    expect(badOrder.success).toBe(false);
  });
});
