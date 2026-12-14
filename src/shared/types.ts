export type UserRole = 'farmer' | 'buyer' | 'field_agent' | 'driver' | 'admin';

export type KycStatus = 'pending' | 'verified' | 'rejected';

export type CropCategory = 'perishable' | 'grain_pulse';

export type ProduceGrade = 'A+' | 'A' | 'B' | 'C';

export type ListingStatus = 'pending_review' | 'active' | 'sold_out' | 'rejected' | 'paused';

export type OfferStatus = 'pending' | 'countered' | 'accepted' | 'rejected';

export type DeliveryMode = 'settu_delivery' | 'self_pickup';

export type OrderStatus =
  | 'PAYMENT_PENDING'
  | 'AWAITING_FARMER_CONFIRMATION'
  | 'CONFIRMED_BY_FARMER'
  | 'AGENT_VERIFIED'
  | 'PICKUP_ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'INSPECTION_WINDOW'
  | 'BUYER_ACCEPTED'
  | 'COMPLETED'
  | 'FARMER_REJECTED'
  | 'CANCELLED_BY_BUYER'
  | 'WEIGHT_MISMATCH'
  | 'DISPUTE_OPEN'
  | 'DISPUTE_RESOLVED_RELEASED'
  | 'DISPUTE_RESOLVED_REFUNDED';

export type PayoutStatus =
  | 'NOT_ELIGIBLE'
  | 'SCHEDULED_24H'
  | 'PAUSED_DISPUTE'
  | 'RELEASED_DEMO'
  | 'REFUNDED_TO_BUYER_DEMO';

export interface PublicUser {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: UserRole;
  kycStatus: KycStatus;
  kycNote: string;
  village: string;
  district: string;
  preferredLang: 'hi' | 'en';
  rating: number;
  ratingCount: number;
  createdAt: string;
}

export interface CropCatalogItem {
  id: string;
  nameEn: string;
  nameHi: string;
  category: CropCategory;
  defaultUnit: 'kg' | 'quintal';
  sampleMandiRefPriceInrPerKg: number;
  samplePriceSource: string;
  samplePriceDate: string;
  active: boolean;
}

export interface GradingChecklist {
  id: string;
  cropId: string;
  cropNameEn: string;
  criteria: string[];
  maxMoisturePercent: number;
  maxDefectPercent: number;
}

export interface Listing {
  id: string;
  farmerId: string;
  farmerName: string;
  farmerVerified: boolean;
  farmerRating: number;
  cropId: string;
  cropNameEn: string;
  cropNameHi: string;
  category: CropCategory;
  quantityKg: number;
  availableKg: number;
  unit: 'kg' | 'quintal';
  pricePerKgInr: number;
  grade: ProduceGrade;
  village: string;
  district: string;
  harvestDate: string;
  photoUrl: string;
  description: string;
  aiDemoGrading: {
    isDemoSimulation: true;
    disclaimer: string;
    suggestedGrade: ProduceGrade;
    scoreOutOf100: number;
    checks: string[];
  };
  status: ListingStatus;
  moderationNote: string;
  createdAt: string;
}

export interface Offer {
  id: string;
  listingId: string;
  cropNameEn: string;
  farmerId: string;
  farmerName: string;
  buyerId: string;
  buyerName: string;
  quantityKg: number;
  offeredPricePerKgInr: number;
  counterPricePerKgInr: number | null;
  status: OfferStatus;
  note: string;
  updatedAt: string;
  createdAt: string;
}

export interface OrderPricingBreakdown {
  quantityKg: number;
  unitPricePerKgInr: number;
  produceSubtotalInr: number;
  buyerPlatformFeeInr: number;
  logisticsFeeInr: number;
  totalBuyerPayableInr: number;
  farmerCommissionInr: number;
  farmerNetPayoutInr: number;
}

export interface OrderEvent {
  id: string;
  orderId: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  note: string;
  createdAt: string;
}

export interface DisputeRecord {
  id: string;
  orderId: string;
  raisedById: string;
  raisedByName: string;
  reason: string;
  evidenceNote: string;
  evidencePhotoUrl: string | null;
  status: 'open' | 'resolved_released' | 'resolved_refunded';
  resolutionNote: string | null;
  resolvedByName: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface Order {
  id: string;
  listingId: string;
  cropNameEn: string;
  cropNameHi: string;
  category: CropCategory;
  farmerId: string;
  farmerName: string;
  buyerId: string;
  buyerName: string;
  fieldAgentId: string | null;
  fieldAgentName: string | null;
  driverId: string | null;
  driverName: string | null;
  vehicleNumber: string | null;
  deliveryMode: DeliveryMode;
  deliveryAddress: string;
  status: OrderStatus;
  payoutStatus: PayoutStatus;
  pricing: OrderPricingBreakdown;
  paymentSandboxRef: string | null;
  paymentPaidAt: string | null;
  verifiedWeightKg: number | null;
  verifiedGrade: ProduceGrade | null;
  listedGrade: ProduceGrade;
  verificationNote: string | null;
  pickupScheduledAt: string | null;
  pickupProofUrl: string | null;
  pickupProofNote: string | null;
  deliveryProofUrl: string | null;
  deliveryProofNote: string | null;
  inspectionWindowHours: number;
  inspectionEndsAt: string | null;
  payoutTargetAt: string | null;
  buyerRating: number | null;
  buyerReview: string | null;
  dispute: DisputeRecord | null;
  events: OrderEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface PlatformConfig {
  buyerPlatformFeePercent: number;
  farmerCommissionPercent: number;
  perKgDeliveryFeeInr: number;
  minDeliveryFeeInr: number;
  perishableInspectionHours: number;
  grainInspectionHours: number;
  weightTolerancePercent: number;
  payoutWindowHours: number;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export interface AdminAnalytics {
  totalUsers: number;
  verifiedUsers: number;
  activeListings: number;
  pendingListings: number;
  totalOrders: number;
  openDisputes: number;
  grossMerchandiseValueInr: number;
  totalPlatformFeesInr: number;
  totalFarmerPayoutScheduledOrReleasedInr: number;
  ordersByState: Array<{ status: OrderStatus; count: number }>;
}
