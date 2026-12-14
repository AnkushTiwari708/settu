import type {
  CropCategory,
  DeliveryMode,
  OrderPricingBreakdown,
  OrderStatus,
  PayoutStatus,
  PlatformConfig,
  ProduceGrade,
  UserRole,
} from './types.ts';

export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  buyerPlatformFeePercent: 2.0,
  farmerCommissionPercent: 1.5,
  perKgDeliveryFeeInr: 1.5,
  minDeliveryFeeInr: 150,
  perishableInspectionHours: 6,
  grainInspectionHours: 24,
  weightTolerancePercent: 5,
  payoutWindowHours: 24,
};

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PAYMENT_PENDING: ['AWAITING_FARMER_CONFIRMATION', 'CANCELLED_BY_BUYER'],
  AWAITING_FARMER_CONFIRMATION: ['CONFIRMED_BY_FARMER', 'FARMER_REJECTED', 'CANCELLED_BY_BUYER'],
  CONFIRMED_BY_FARMER: ['AGENT_VERIFIED', 'WEIGHT_MISMATCH', 'CANCELLED_BY_BUYER'],
  AGENT_VERIFIED: ['PICKUP_ASSIGNED'],
  PICKUP_ASSIGNED: ['PICKED_UP'],
  PICKED_UP: ['IN_TRANSIT', 'DELIVERED'],
  IN_TRANSIT: ['DELIVERED'],
  DELIVERED: ['INSPECTION_WINDOW', 'BUYER_ACCEPTED', 'DISPUTE_OPEN'],
  INSPECTION_WINDOW: ['BUYER_ACCEPTED', 'DISPUTE_OPEN', 'COMPLETED'],
  BUYER_ACCEPTED: ['COMPLETED'],
  COMPLETED: [],
  FARMER_REJECTED: [],
  CANCELLED_BY_BUYER: [],
  WEIGHT_MISMATCH: ['AGENT_VERIFIED', 'DISPUTE_OPEN', 'CANCELLED_BY_BUYER'],
  DISPUTE_OPEN: ['DISPUTE_RESOLVED_RELEASED', 'DISPUTE_RESOLVED_REFUNDED'],
  DISPUTE_RESOLVED_RELEASED: ['COMPLETED'],
  DISPUTE_RESOLVED_REFUNDED: [],
};

export function canTransitionOrderState(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function getInspectionWindowHours(
  category: CropCategory,
  config: Pick<PlatformConfig, 'perishableInspectionHours' | 'grainInspectionHours'> = DEFAULT_PLATFORM_CONFIG,
): number {
  return category === 'perishable' ? config.perishableInspectionHours : config.grainInspectionHours;
}

export function computeOrderPricing(
  quantityKg: number,
  unitPricePerKgInr: number,
  deliveryMode: DeliveryMode,
  config: Pick<
    PlatformConfig,
    'buyerPlatformFeePercent' | 'farmerCommissionPercent' | 'perKgDeliveryFeeInr' | 'minDeliveryFeeInr'
  > = DEFAULT_PLATFORM_CONFIG,
): OrderPricingBreakdown {
  if (!Number.isFinite(quantityKg) || quantityKg <= 0) {
    throw new Error('Quantity must be greater than zero.');
  }
  if (!Number.isFinite(unitPricePerKgInr) || unitPricePerKgInr <= 0) {
    throw new Error('Unit price must be greater than zero.');
  }

  const produceSubtotalInr = Math.round(quantityKg * unitPricePerKgInr * 100) / 100;
  const buyerPlatformFeeInr = Math.round(produceSubtotalInr * (config.buyerPlatformFeePercent / 100) * 100) / 100;
  const logisticsFeeInr =
    deliveryMode === 'self_pickup'
      ? 0
      : Math.max(config.minDeliveryFeeInr, Math.round(quantityKg * config.perKgDeliveryFeeInr));
  const totalBuyerPayableInr = Math.round((produceSubtotalInr + buyerPlatformFeeInr + logisticsFeeInr) * 100) / 100;
  const farmerCommissionInr = Math.round(produceSubtotalInr * (config.farmerCommissionPercent / 100) * 100) / 100;
  const farmerNetPayoutInr = Math.round((produceSubtotalInr - farmerCommissionInr) * 100) / 100;

  return {
    quantityKg,
    unitPricePerKgInr,
    produceSubtotalInr,
    buyerPlatformFeeInr,
    logisticsFeeInr,
    totalBuyerPayableInr,
    farmerCommissionInr,
    farmerNetPayoutInr,
  };
}

export function checkWeightAndGradeMismatch(params: {
  orderedWeightKg: number;
  verifiedWeightKg: number;
  listedGrade: ProduceGrade;
  verifiedGrade: ProduceGrade;
  tolerancePercent?: number;
}): { mismatch: boolean; reason: string | null } {
  const tolerance = params.tolerancePercent ?? DEFAULT_PLATFORM_CONFIG.weightTolerancePercent;
  const diffRatio = Math.abs(params.verifiedWeightKg - params.orderedWeightKg) / params.orderedWeightKg;
  const diffPct = Math.round(diffRatio * 1000) / 10;

  const gradeRank: Record<ProduceGrade, number> = { 'A+': 4, A: 3, B: 2, C: 1 };
  const gradeDowngraded = gradeRank[params.verifiedGrade] < gradeRank[params.listedGrade];

  if (diffPct > tolerance && gradeDowngraded) {
    return {
      mismatch: true,
      reason: `Weight variance ${diffPct}% exceeds ${tolerance}% tolerance and grade downgraded (${params.listedGrade} -> ${params.verifiedGrade}).`,
    };
  }
  if (diffPct > tolerance) {
    return {
      mismatch: true,
      reason: `Weight variance ${diffPct}% exceeds ${tolerance}% tolerance (${params.verifiedWeightKg} kg vs ${params.orderedWeightKg} kg ordered).`,
    };
  }
  if (gradeDowngraded) {
    return {
      mismatch: true,
      reason: `Verified grade ${params.verifiedGrade} is lower than listed grade ${params.listedGrade}.`,
    };
  }
  return { mismatch: false, reason: null };
}

export function computePayoutDetails(params: {
  status: OrderStatus;
  paymentPaidAt: string | null;
  acceptedOrCompletedAt: string | null;
  inspectionEndsAt: string | null;
  payoutWindowHours?: number;
}): { payoutStatus: PayoutStatus; payoutTargetAt: string | null } {
  const hours = params.payoutWindowHours ?? DEFAULT_PLATFORM_CONFIG.payoutWindowHours;

  if (params.status === 'DISPUTE_OPEN' || params.status === 'WEIGHT_MISMATCH') {
    return { payoutStatus: 'PAUSED_DISPUTE', payoutTargetAt: null };
  }
  if (params.status === 'DISPUTE_RESOLVED_RELEASED' || params.status === 'COMPLETED') {
    return { payoutStatus: 'RELEASED_DEMO', payoutTargetAt: params.acceptedOrCompletedAt };
  }
  if (params.status === 'DISPUTE_RESOLVED_REFUNDED') {
    return { payoutStatus: 'REFUNDED_TO_BUYER_DEMO', payoutTargetAt: null };
  }
  if (params.status === 'CANCELLED_BY_BUYER' || params.status === 'FARMER_REJECTED') {
    return {
      payoutStatus: params.paymentPaidAt ? 'REFUNDED_TO_BUYER_DEMO' : 'NOT_ELIGIBLE',
      payoutTargetAt: null,
    };
  }
  if (params.status === 'BUYER_ACCEPTED') {
    const baseMs = params.acceptedOrCompletedAt ? Date.parse(params.acceptedOrCompletedAt) : Date.now();
    return {
      payoutStatus: 'SCHEDULED_24H',
      payoutTargetAt: new Date(baseMs + hours * 3600_000).toISOString(),
    };
  }
  if (params.status === 'INSPECTION_WINDOW' && params.inspectionEndsAt) {
    const endMs = Date.parse(params.inspectionEndsAt);
    return {
      payoutStatus: 'SCHEDULED_24H',
      payoutTargetAt: new Date(endMs + hours * 3600_000).toISOString(),
    };
  }
  return { payoutStatus: 'NOT_ELIGIBLE', payoutTargetAt: null };
}

export function evaluateDemoAiGrading(input: {
  cropNameEn: string;
  moistureOk: boolean;
  uniformColor: boolean;
  noPestDamage: boolean;
  cleanSorting: boolean;
  hasPhoto: boolean;
}): {
  isDemoSimulation: true;
  disclaimer: string;
  suggestedGrade: ProduceGrade;
  scoreOutOf100: number;
  checks: string[];
} {
  let score = 52;
  const checks: string[] = [];

  if (input.hasPhoto) {
    score += 12;
    checks.push('Produce photograph attached for visual verification');
  } else {
    checks.push('No fresh produce photo attached yet');
  }
  if (input.moistureOk) {
    score += 10;
    checks.push('Moisture level within safe storage range');
  }
  if (input.uniformColor) {
    score += 9;
    checks.push('Consistent maturity and natural colour');
  }
  if (input.noPestDamage) {
    score += 9;
    checks.push('Zero visible pest or rot bruising');
  }
  if (input.cleanSorting) {
    score += 8;
    checks.push('Cleanly sorted and free of foreign matter');
  }

  const suggestedGrade: ProduceGrade =
    score >= 90 ? 'A+' : score >= 78 ? 'A' : score >= 65 ? 'B' : 'C';

  return {
    isDemoSimulation: true,
    disclaimer: 'DEMO Simulation — Heuristic quality rubric only; final grade requires Field Agent inspection.',
    suggestedGrade,
    scoreOutOf100: Math.min(100, score),
    checks,
  };
}

export type ProtectedAction =
  | 'create_listing'
  | 'moderate_listing'
  | 'place_order'
  | 'make_offer'
  | 'confirm_order'
  | 'verify_quality_weight'
  | 'update_logistics'
  | 'accept_or_dispute_delivery'
  | 'resolve_dispute'
  | 'manage_kyc_catalog_config'
  | 'view_audit_logs';

const ROLE_PERMISSIONS: Record<UserRole, ProtectedAction[]> = {
  farmer: ['create_listing', 'confirm_order'],
  buyer: ['place_order', 'make_offer', 'accept_or_dispute_delivery'],
  field_agent: ['verify_quality_weight'],
  driver: ['update_logistics'],
  admin: [
    'moderate_listing',
    'verify_quality_weight',
    'update_logistics',
    'resolve_dispute',
    'manage_kyc_catalog_config',
    'view_audit_logs',
  ],
};

export function canRolePerformAction(role: UserRole, action: ProtectedAction): boolean {
  return ROLE_PERMISSIONS[role]?.includes(action) ?? false;
}
