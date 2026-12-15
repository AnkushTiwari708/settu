import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import type {
  AdminAnalytics,
  AuditLogEntry,
  CropCatalogItem,
  DisputeRecord,
  GradingChecklist,
  Listing,
  Offer,
  Order,
  OrderEvent,
  OrderStatus,
  PlatformConfig,
  ProduceGrade,
  PublicUser,
  UserRole,
} from '../src/shared/types.ts';
import {
  agentVerifySchema,
  buyerDecisionSchema,
  catalogCreateSchema,
  createListingSchema,
  createOfferSchema,
  createOrderSchema,
  disputeResolutionSchema,
  farmerDecisionSchema,
  kycUpdateSchema,
  loginSchema,
  logisticsActionSchema,
  moderateListingSchema,
  platformConfigSchema,
  registerSchema,
  respondOfferSchema,
} from '../src/shared/validation.ts';
import {
  DEFAULT_PLATFORM_CONFIG,
  canRolePerformAction,
  canTransitionOrderState,
  checkWeightAndGradeMismatch,
  computeOrderPricing,
  computePayoutDetails,
  evaluateDemoAiGrading,
  getInspectionWindowHours,
} from '../src/shared/workflow.ts';
import { openDatabase } from './db.ts';
import {
  applySecurityHeaders,
  createRateLimiter,
  detectAllowedImageFormat,
  escapeCsvCell,
  generateSafeUploadFilename,
  hashPassword,
  requireCsrfHeader,
  resolveConfinedUploadPath,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './security.ts';

interface AuthenticatedRequest extends Request {
  authUser?: PublicUser;
  authSessionId?: string;
}

function mapUserRow(row: Record<string, unknown>): PublicUser {
  return {
    id: String(row.id),
    name: String(row.name),
    phone: String(row.phone),
    email: String(row.email),
    role: row.role as UserRole,
    kycStatus: row.kyc_status as PublicUser['kycStatus'],
    kycNote: String(row.kyc_note ?? ''),
    village: String(row.village),
    district: String(row.district),
    preferredLang: (row.preferred_lang as 'hi' | 'en') ?? 'en',
    rating: Number(row.rating ?? 5),
    ratingCount: Number(row.rating_count ?? 0),
    createdAt: String(row.created_at),
  };
}

function isSafePhotoPath(url: string): boolean {
  return (
    url.startsWith('/src/assets/images/') ||
    url.startsWith('/api/uploads/settu-')
  );
}

export function createApiApp(options?: { dbPath?: string; uploadsDir?: string }) {
  const db: DatabaseSync = openDatabase(options?.dbPath);
  const defaultUploadsDir = process.env.VERCEL ? path.join('/tmp', 'settu-uploads') : 'uploads';
  const uploadsDir = path.resolve(options?.uploadsDir ?? process.env.SETTU_UPLOADS_DIR ?? defaultUploadsDir);
  fs.mkdirSync(uploadsDir, { recursive: true });

  const app = express();
  app.set('trust proxy', 1);
  app.use(applySecurityHeaders);
  app.use(express.json({ limit: '512kb' }));

  const authRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });
  const writeRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 90 });

  function getConfig(): PlatformConfig {
    const row = db.prepare('SELECT config_json FROM platform_config WHERE id = 1').get() as
      | { config_json: string }
      | undefined;
    if (!row) return DEFAULT_PLATFORM_CONFIG;
    try {
      return { ...DEFAULT_PLATFORM_CONFIG, ...JSON.parse(row.config_json) };
    } catch {
      return DEFAULT_PLATFORM_CONFIG;
    }
  }

  function recordAudit(
    actor: Pick<PublicUser, 'id' | 'name' | 'role'>,
    action: string,
    entityType: string,
    entityId: string,
    summary: string,
  ) {
    db.prepare(`
      INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `aud-${crypto.randomUUID().slice(0, 10)}`,
      actor.id,
      actor.name,
      actor.role,
      action,
      entityType,
      entityId,
      summary,
      new Date().toISOString(),
    );
  }

  function getOrderById(orderId: string): Order | null {
    const row = db.prepare(`
      SELECT o.*,
        l.grade AS listed_grade,
        f.name AS farmer_name,
        b.name AS buyer_name,
        fa.name AS field_agent_name,
        d.name AS driver_name
      FROM orders o
      JOIN listings l ON l.id = o.listing_id
      JOIN users f ON f.id = o.farmer_id
      JOIN users b ON b.id = o.buyer_id
      LEFT JOIN users fa ON fa.id = o.field_agent_id
      LEFT JOIN users d ON d.id = o.driver_id
      WHERE o.id = ?
    `).get(orderId) as Record<string, unknown> | undefined;

    if (!row) return null;

    const eventsRows = db
      .prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at ASC')
      .all(orderId) as Array<Record<string, unknown>>;

    const disputeRow = db
      .prepare('SELECT * FROM disputes WHERE order_id = ?')
      .get(orderId) as Record<string, unknown> | undefined;

    const events: OrderEvent[] = eventsRows.map((ev) => ({
      id: String(ev.id),
      orderId: String(ev.order_id),
      fromStatus: (ev.from_status as OrderStatus | null) ?? null,
      toStatus: ev.to_status as OrderStatus,
      actorId: String(ev.actor_id),
      actorName: String(ev.actor_name),
      actorRole: ev.actor_role as UserRole,
      note: String(ev.note),
      createdAt: String(ev.created_at),
    }));

    const dispute: DisputeRecord | null = disputeRow
      ? {
          id: String(disputeRow.id),
          orderId: String(disputeRow.order_id),
          raisedById: String(disputeRow.raised_by_id),
          raisedByName: String(disputeRow.raised_by_name),
          reason: String(disputeRow.reason),
          evidenceNote: String(disputeRow.evidence_note),
          evidencePhotoUrl: disputeRow.evidence_photo_url ? String(disputeRow.evidence_photo_url) : null,
          status: disputeRow.status as DisputeRecord['status'],
          resolutionNote: disputeRow.resolution_note ? String(disputeRow.resolution_note) : null,
          resolvedByName: disputeRow.resolved_by_name ? String(disputeRow.resolved_by_name) : null,
          createdAt: String(disputeRow.created_at),
          resolvedAt: disputeRow.resolved_at ? String(disputeRow.resolved_at) : null,
        }
      : null;

    return {
      id: String(row.id),
      listingId: String(row.listing_id),
      cropNameEn: String(row.crop_name_en),
      cropNameHi: String(row.crop_name_hi),
      category: row.category as Order['category'],
      farmerId: String(row.farmer_id),
      farmerName: String(row.farmer_name),
      buyerId: String(row.buyer_id),
      buyerName: String(row.buyer_name),
      fieldAgentId: row.field_agent_id ? String(row.field_agent_id) : null,
      fieldAgentName: row.field_agent_name ? String(row.field_agent_name) : null,
      driverId: row.driver_id ? String(row.driver_id) : null,
      driverName: row.driver_name ? String(row.driver_name) : null,
      vehicleNumber: row.vehicle_number ? String(row.vehicle_number) : null,
      deliveryMode: row.delivery_mode as Order['deliveryMode'],
      deliveryAddress: String(row.delivery_address),
      status: row.status as OrderStatus,
      payoutStatus: row.payout_status as Order['payoutStatus'],
      pricing: JSON.parse(String(row.pricing_json)),
      paymentSandboxRef: row.payment_sandbox_ref ? String(row.payment_sandbox_ref) : null,
      paymentPaidAt: row.payment_paid_at ? String(row.payment_paid_at) : null,
      verifiedWeightKg: row.verified_weight_kg !== null ? Number(row.verified_weight_kg) : null,
      verifiedGrade: (row.verified_grade as ProduceGrade | null) ?? null,
      listedGrade: (row.listed_grade as ProduceGrade) ?? 'A',
      verificationNote: row.verification_note ? String(row.verification_note) : null,
      pickupScheduledAt: row.pickup_scheduled_at ? String(row.pickup_scheduled_at) : null,
      pickupProofUrl: row.pickup_proof_url ? String(row.pickup_proof_url) : null,
      pickupProofNote: row.pickup_proof_note ? String(row.pickup_proof_note) : null,
      deliveryProofUrl: row.delivery_proof_url ? String(row.delivery_proof_url) : null,
      deliveryProofNote: row.delivery_proof_note ? String(row.delivery_proof_note) : null,
      inspectionWindowHours: Number(row.inspection_window_hours),
      inspectionEndsAt: row.inspection_ends_at ? String(row.inspection_ends_at) : null,
      payoutTargetAt: row.payout_target_at ? String(row.payout_target_at) : null,
      buyerRating: row.buyer_rating !== null ? Number(row.buyer_rating) : null,
      buyerReview: row.buyer_review ? String(row.buyer_review) : null,
      dispute,
      events,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  function resolveOptionalAuth(req: AuthenticatedRequest): void {
    const authHeader = req.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) return;
    const token = authHeader.slice(7).trim();
    const payload = verifySessionToken(token);
    if (!payload) return;

    let sessionRow = db
      .prepare('SELECT id, user_id, expires_at, revoked FROM sessions WHERE id = ?')
      .get(payload.sid) as { id: string; user_id: string; expires_at: number; revoked: number } | undefined;

    let userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(sessionRow ? sessionRow.user_id : payload.uid) as Record<string, unknown> | undefined;

    // On Vercel serverless, ephemeral /tmp/settu.db instances don't share rows across containers.
    // When SESSION_SECRET validates the HMAC signature, safely hydrate missing user/session rows.
    if (process.env.VERCEL && !sessionRow) {
      if (!userRow && payload.userSnapshot) {
        const snap = payload.userSnapshot;
        const nowIso = new Date().toISOString();
        db.prepare(`
          INSERT OR IGNORE INTO users (id, name, phone, email, password_hash, role, kyc_status, kyc_note, village, district, preferred_lang, rating, rating_count, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'Serverless session user', ?, ?, ?, 5.0, 0, ?)
        `).run(
          payload.uid,
          snap.name,
          snap.phone,
          snap.email.toLowerCase(),
          hashPassword(crypto.randomUUID()),
          payload.role,
          snap.kycStatus,
          snap.village,
          snap.district,
          snap.preferredLang,
          nowIso,
        );
        userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.uid) as Record<string, unknown> | undefined;
      }

      if (userRow) {
        db.prepare(
          'INSERT OR IGNORE INTO sessions (id, user_id, expires_at, revoked, created_at) VALUES (?, ?, ?, 0, ?)',
        ).run(payload.sid, payload.uid, payload.exp, new Date().toISOString());
        sessionRow = db
          .prepare('SELECT id, user_id, expires_at, revoked FROM sessions WHERE id = ?')
          .get(payload.sid) as { id: string; user_id: string; expires_at: number; revoked: number } | undefined;
      }
    }

    if (!sessionRow || sessionRow.revoked === 1 || Date.now() > sessionRow.expires_at) return;
    if (!userRow) return;

    req.authUser = mapUserRow(userRow);
    req.authSessionId = sessionRow.id;
  }

  function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    resolveOptionalAuth(req);
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    next();
  }

  function requireRoles(roles: UserRole[]) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!roles.includes(req.authUser.role)) {
        res.status(403).json({ error: 'You do not have permission to perform this action.' });
        return;
      }
      next();
    };
  }

  function addOrderEvent(
    orderId: string,
    fromStatus: OrderStatus | null,
    toStatus: OrderStatus,
    actor: Pick<PublicUser, 'id' | 'name' | 'role'>,
    note: string,
  ) {
    db.prepare(`
      INSERT INTO order_events (id, order_id, from_status, to_status, actor_id, actor_name, actor_role, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `evt-${crypto.randomUUID().slice(0, 10)}`,
      orderId,
      fromStatus,
      toStatus,
      actor.id,
      actor.name,
      actor.role,
      note,
      new Date().toISOString(),
    );
  }

  function queryDemoAccounts() {
    const rows = db
      .prepare('SELECT id, name, phone, email, role, kyc_status, village, district, preferred_lang FROM users ORDER BY created_at ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      phone: String(r.phone),
      email: String(r.email),
      role: String(r.role),
      kycStatus: String(r.kyc_status),
      village: String(r.village),
      district: String(r.district),
      preferredLang: String(r.preferred_lang),
    }));
  }

  function queryCatalogBundle() {
    const cropsRows = db.prepare('SELECT * FROM crops_catalog ORDER BY name_en ASC').all() as Array<Record<string, unknown>>;
    const checklistsRows = db.prepare('SELECT * FROM grading_checklists ORDER BY crop_name_en ASC').all() as Array<Record<string, unknown>>;

    const crops: CropCatalogItem[] = cropsRows.map((c) => ({
      id: String(c.id),
      nameEn: String(c.name_en),
      nameHi: String(c.name_hi),
      category: c.category as CropCatalogItem['category'],
      defaultUnit: c.default_unit as CropCatalogItem['defaultUnit'],
      sampleMandiRefPriceInrPerKg: Number(c.sample_mandi_ref_price),
      samplePriceSource: String(c.sample_price_source),
      samplePriceDate: String(c.sample_price_date),
      active: Boolean(c.active),
    }));

    const checklists: GradingChecklist[] = checklistsRows.map((ch) => ({
      id: String(ch.id),
      cropId: String(ch.crop_id),
      cropNameEn: String(ch.crop_name_en),
      criteria: JSON.parse(String(ch.criteria_json)),
      maxMoisturePercent: Number(ch.max_moisture_percent),
      maxDefectPercent: Number(ch.max_defect_percent),
    }));

    return { crops, checklists, config: getConfig() };
  }

  function queryListings(authUser?: PublicUser | null, scope?: string): Listing[] {
    const rows = db.prepare(`
      SELECT l.*, u.name AS farmer_name, u.kyc_status AS farmer_kyc, u.rating AS farmer_rating,
        c.name_en AS crop_name_en, c.name_hi AS crop_name_hi, c.category AS crop_category
      FROM listings l
      JOIN users u ON u.id = l.farmer_id
      JOIN crops_catalog c ON c.id = l.crop_id
      ORDER BY l.created_at DESC
    `).all() as Array<Record<string, unknown>>;

    let listings: Listing[] = rows.map((r) => ({
      id: String(r.id),
      farmerId: String(r.farmer_id),
      farmerName: String(r.farmer_name),
      farmerVerified: r.farmer_kyc === 'verified',
      farmerRating: Number(r.farmer_rating ?? 5),
      cropId: String(r.crop_id),
      cropNameEn: String(r.crop_name_en),
      cropNameHi: String(r.crop_name_hi),
      category: r.crop_category as Listing['category'],
      quantityKg: Number(r.quantity_kg),
      availableKg: Number(r.available_kg),
      unit: r.unit as Listing['unit'],
      pricePerKgInr: Number(r.price_per_kg_inr),
      grade: r.grade as ProduceGrade,
      village: String(r.village),
      district: String(r.district),
      harvestDate: String(r.harvest_date),
      photoUrl: String(r.photo_url),
      description: String(r.description),
      aiDemoGrading: JSON.parse(String(r.ai_demo_grading_json)),
      status: r.status as Listing['status'],
      moderationNote: String(r.moderation_note ?? ''),
      createdAt: String(r.created_at),
    }));

    if (scope === 'mine' && authUser?.role === 'farmer') {
      listings = listings.filter((l) => l.farmerId === authUser.id);
    } else if (scope === 'admin' && authUser?.role === 'admin') {
      // Admin sees all listings across moderation states
    } else {
      listings = listings.filter((l) => l.status === 'active' && l.availableKg > 0);
    }

    return listings;
  }

  function queryOffers(user: PublicUser): Offer[] {
    const sql = `
      SELECT o.*, c.name_en AS crop_name_en, f.name AS farmer_name, b.name AS buyer_name
      FROM offers o
      JOIN listings l ON l.id = o.listing_id
      JOIN crops_catalog c ON c.id = l.crop_id
      JOIN users f ON f.id = o.farmer_id
      JOIN users b ON b.id = o.buyer_id
    `;
    let rows: Array<Record<string, unknown>>;
    if (user.role === 'buyer') {
      rows = db.prepare(`${sql} WHERE o.buyer_id = ? ORDER BY o.updated_at DESC`).all(user.id) as Array<Record<string, unknown>>;
    } else if (user.role === 'farmer') {
      rows = db.prepare(`${sql} WHERE o.farmer_id = ? ORDER BY o.updated_at DESC`).all(user.id) as Array<Record<string, unknown>>;
    } else if (user.role === 'admin') {
      rows = db.prepare(`${sql} ORDER BY o.updated_at DESC`).all() as Array<Record<string, unknown>>;
    } else {
      rows = [];
    }

    return rows.map((r) => ({
      id: String(r.id),
      listingId: String(r.listing_id),
      cropNameEn: String(r.crop_name_en),
      farmerId: String(r.farmer_id),
      farmerName: String(r.farmer_name),
      buyerId: String(r.buyer_id),
      buyerName: String(r.buyer_name),
      quantityKg: Number(r.quantity_kg),
      offeredPricePerKgInr: Number(r.offered_price_per_kg_inr),
      counterPricePerKgInr: r.counter_price_per_kg_inr !== null ? Number(r.counter_price_per_kg_inr) : null,
      status: r.status as Offer['status'],
      note: String(r.note ?? ''),
      updatedAt: String(r.updated_at),
      createdAt: String(r.created_at),
    }));
  }

  function queryOrders(user: PublicUser): Order[] {
    let rows: Array<{ id: string }>;
    if (user.role === 'admin') {
      rows = db.prepare('SELECT id FROM orders ORDER BY updated_at DESC').all() as Array<{ id: string }>;
    } else if (user.role === 'farmer') {
      rows = db.prepare('SELECT id FROM orders WHERE farmer_id = ? ORDER BY updated_at DESC').all(user.id) as Array<{ id: string }>;
    } else if (user.role === 'buyer') {
      rows = db.prepare('SELECT id FROM orders WHERE buyer_id = ? ORDER BY updated_at DESC').all(user.id) as Array<{ id: string }>;
    } else if (user.role === 'field_agent') {
      rows = db
        .prepare("SELECT id FROM orders WHERE status IN ('CONFIRMED_BY_FARMER', 'WEIGHT_MISMATCH', 'AGENT_VERIFIED') OR field_agent_id = ? ORDER BY updated_at DESC")
        .all(user.id) as Array<{ id: string }>;
    } else {
      rows = db
        .prepare("SELECT id FROM orders WHERE driver_id = ? OR status = 'PICKUP_ASSIGNED' ORDER BY updated_at DESC")
        .all(user.id) as Array<{ id: string }>;
    }
    return rows.map((r) => getOrderById(r.id)).filter((o): o is Order => o !== null);
  }

  function queryAdminAnalytics(): AdminAnalytics {
    const userTotals = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN kyc_status = 'verified' THEN 1 ELSE 0 END) AS verified FROM users").get() as {
      total: number;
      verified: number;
    };
    const listingTotals = db.prepare("SELECT SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active, SUM(CASE WHEN status = 'pending_review' THEN 1 ELSE 0 END) AS pending FROM listings").get() as {
      active: number;
      pending: number;
    };
    const orders = db.prepare('SELECT status, payout_status, pricing_json FROM orders').all() as Array<{
      status: OrderStatus;
      payout_status: string;
      pricing_json: string;
    }>;

    const stateCounts = new Map<OrderStatus, number>();
    let gmv = 0;
    let fees = 0;
    let farmerPayouts = 0;

    for (const o of orders) {
      stateCounts.set(o.status, (stateCounts.get(o.status) ?? 0) + 1);
      const pricing = JSON.parse(o.pricing_json);
      if (o.status !== 'CANCELLED_BY_BUYER' && o.status !== 'FARMER_REJECTED' && o.status !== 'DISPUTE_RESOLVED_REFUNDED') {
        gmv += Number(pricing.totalBuyerPayableInr ?? 0);
        fees += Number(pricing.buyerPlatformFeeInr ?? 0) + Number(pricing.farmerCommissionInr ?? 0);
      }
      if (o.payout_status === 'SCHEDULED_24H' || o.payout_status === 'RELEASED_DEMO') {
        farmerPayouts += Number(pricing.farmerNetPayoutInr ?? 0);
      }
    }

    const disputeRow = db.prepare("SELECT COUNT(*) AS open_count FROM disputes WHERE status = 'open'").get() as { open_count: number };

    return {
      totalUsers: Number(userTotals.total ?? 0),
      verifiedUsers: Number(userTotals.verified ?? 0),
      activeListings: Number(listingTotals.active ?? 0),
      pendingListings: Number(listingTotals.pending ?? 0),
      totalOrders: orders.length,
      openDisputes: Number(disputeRow.open_count ?? 0),
      grossMerchandiseValueInr: Math.round(gmv * 100) / 100,
      totalPlatformFeesInr: Math.round(fees * 100) / 100,
      totalFarmerPayoutScheduledOrReleasedInr: Math.round(farmerPayouts * 100) / 100,
      ordersByState: Array.from(stateCounts.entries()).map(([status, count]) => ({ status, count })),
    };
  }

  function queryAdminUsers(): PublicUser[] {
    const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as Array<Record<string, unknown>>;
    return rows.map(mapUserRow);
  }

  function queryAuditLogs(): AuditLogEntry[] {
    const rows = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      actorId: String(r.actor_id),
      actorName: String(r.actor_name),
      actorRole: r.actor_role as UserRole,
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: String(r.entity_id),
      summary: String(r.summary),
      createdAt: String(r.created_at),
    }));
  }

  function buildBootstrapPayload(authUser: PublicUser | null, sessionExpired = false) {
    const catalog = queryCatalogBundle();
    const listingScope =
      authUser?.role === 'admin' ? 'admin' : authUser?.role === 'farmer' ? 'mine' : undefined;
    return {
      authenticated: Boolean(authUser),
      sessionExpired,
      user: authUser,
      ...catalog,
      demoAccounts: queryDemoAccounts(),
      listings: queryListings(authUser, listingScope),
      orders: authUser ? queryOrders(authUser) : [],
      offers: authUser ? queryOffers(authUser) : [],
      analytics: authUser?.role === 'admin' ? queryAdminAnalytics() : null,
      users: authUser?.role === 'admin' ? queryAdminUsers() : [],
      auditLogs: authUser?.role === 'admin' ? queryAuditLogs() : [],
    };
  }

  function issueTokenForUser(sessionId: string, user: PublicUser, exp: number): string {
    return signSessionToken({
      sid: sessionId,
      uid: user.id,
      role: user.role,
      exp,
      userSnapshot: {
        name: user.name,
        phone: user.phone,
        email: user.email,
        kycStatus: user.kycStatus,
        village: user.village,
        district: user.district,
        preferredLang: user.preferredLang,
      },
    });
  }

  const api = express.Router();
  api.use(requireCsrfHeader);

  api.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'settu-marketplace-api' });
  });

  api.get('/bootstrap', (req: AuthenticatedRequest, res) => {
    const hadBearer = Boolean(req.get('authorization')?.startsWith('Bearer '));
    resolveOptionalAuth(req);
    const sessionExpired = hadBearer && !req.authUser;
    res.json(buildBootstrapPayload(req.authUser ?? null, sessionExpired));
  });

  api.get('/auth/demo-accounts', (_req, res) => {
    res.json({ accounts: queryDemoAccounts() });
  });

  api.post('/auth/register', authRateLimiter, (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration data' });
      return;
    }

    const data = parsed.data;
    const existing = db
      .prepare('SELECT id FROM users WHERE email = ? OR phone = ?')
      .get(data.email.toLowerCase(), data.phone);
    if (existing) {
      res.status(409).json({ error: 'An account with this phone or email already exists.' });
      return;
    }

    const userId = `user-${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    const passwordHash = hashPassword(data.password);

    db.prepare(`
      INSERT INTO users (id, name, phone, email, password_hash, role, kyc_status, kyc_note, village, district, preferred_lang, rating, rating_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', 'Pending demo KYC review', ?, ?, ?, 5.0, 0, ?)
    `).run(
      userId,
      data.name,
      data.phone,
      data.email.toLowerCase(),
      passwordHash,
      data.role,
      data.village,
      data.district,
      data.preferredLang,
      nowIso,
    );

    const sessionId = `ses-${crypto.randomUUID()}`;
    const exp = Date.now() + 12 * 3600_000;
    db.prepare('INSERT INTO sessions (id, user_id, expires_at, revoked, created_at) VALUES (?, ?, ?, 0, ?)').run(
      sessionId,
      userId,
      exp,
      nowIso,
    );

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    const user = mapUserRow(userRow);
    const token = issueTokenForUser(sessionId, user, exp);
    recordAudit(user, 'USER_REGISTERED', 'user', user.id, `Registered ${user.role} account (${user.district})`);

    res.status(201).json({ token, user, bootstrap: buildBootstrapPayload(user) });
  });

  api.post('/auth/login', authRateLimiter, (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid login credentials' });
      return;
    }

    const identifier = parsed.data.identifier.trim().toLowerCase();
    const userRow = db
      .prepare('SELECT * FROM users WHERE lower(email) = ? OR phone = ?')
      .get(identifier, parsed.data.identifier.trim()) as Record<string, unknown> | undefined;

    if (!userRow || !verifyPassword(parsed.data.password, String(userRow.password_hash))) {
      res.status(401).json({ error: 'Invalid phone/email or password.' });
      return;
    }

    const user = mapUserRow(userRow);
    const sessionId = `ses-${crypto.randomUUID()}`;
    const exp = Date.now() + 12 * 3600_000;
    db.prepare('INSERT INTO sessions (id, user_id, expires_at, revoked, created_at) VALUES (?, ?, ?, 0, ?)').run(
      sessionId,
      user.id,
      exp,
      new Date().toISOString(),
    );

    const token = issueTokenForUser(sessionId, user, exp);
    res.json({ token, user, bootstrap: buildBootstrapPayload(user) });
  });

  api.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  api.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authSessionId) {
      db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?').run(req.authSessionId);
    }
    res.json({ ok: true });
  });

  // Safe image upload (magic-byte verified, size-capped, UUID filename)
  const uploadMiddleware = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  });

  api.post('/uploads', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    uploadMiddleware.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: 'File upload failed or exceeded 3 MB size limit.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please select a JPEG, PNG, or WEBP image file.' });
        return;
      }
      const detected = detectAllowedImageFormat(req.file.buffer);
      if (!detected) {
        res.status(400).json({ error: 'Unsupported or invalid image format. Only JPEG, PNG, and WEBP are allowed.' });
        return;
      }

      const filename = generateSafeUploadFilename(detected.ext);
      const destPath = resolveConfinedUploadPath(uploadsDir, filename);
      fs.writeFileSync(destPath, req.file.buffer);

      const uploadId = `upl-${crypto.randomUUID().slice(0, 10)}`;
      db.prepare(`
        INSERT INTO uploads (id, filename, mime_type, size_bytes, uploader_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(uploadId, filename, detected.mime, req.file.buffer.length, req.authUser!.id, new Date().toISOString());

      res.status(201).json({
        id: uploadId,
        url: `/api/uploads/${filename}`,
        mimeType: detected.mime,
        sizeBytes: req.file.buffer.length,
      });
    });
  });

  api.get('/uploads/:filename', (req, res) => {
    const filename = String(req.params.filename ?? '');
    if (!/^settu-[0-9a-f-]+\.(jpg|png|webp)$/i.test(filename)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    try {
      const target = resolveConfinedUploadPath(uploadsDir, filename);
      if (!fs.existsSync(target)) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(target);
    } catch {
      res.status(404).json({ error: 'File not found.' });
    }
  });

  api.get('/catalog', (_req, res) => {
    res.json(queryCatalogBundle());
  });

  api.post('/ai-grade-demo', requireAuth, (req, res) => {
    const { cropNameEn, moistureOk, uniformColor, noPestDamage, cleanSorting, hasPhoto } = req.body ?? {};
    const result = evaluateDemoAiGrading({
      cropNameEn: typeof cropNameEn === 'string' && cropNameEn.trim() ? cropNameEn.trim() : 'Produce',
      moistureOk: Boolean(moistureOk),
      uniformColor: Boolean(uniformColor),
      noPestDamage: Boolean(noPestDamage),
      cleanSorting: Boolean(cleanSorting),
      hasPhoto: Boolean(hasPhoto),
    });
    res.json(result);
  });

  api.get('/listings', (req: AuthenticatedRequest, res) => {
    resolveOptionalAuth(req);
    const { cropId, district, grade, maxPrice, minQty, q, scope } = req.query;

    let listings = queryListings(req.authUser, typeof scope === 'string' ? scope : undefined);

    if (typeof cropId === 'string' && cropId) {
      listings = listings.filter((l) => l.cropId === cropId);
    }
    if (typeof district === 'string' && district) {
      listings = listings.filter((l) => l.district.toLowerCase() === district.toLowerCase());
    }
    if (typeof grade === 'string' && grade) {
      listings = listings.filter((l) => l.grade === grade);
    }
    if (typeof maxPrice === 'string' && Number(maxPrice) > 0) {
      listings = listings.filter((l) => l.pricePerKgInr <= Number(maxPrice));
    }
    if (typeof minQty === 'string' && Number(minQty) > 0) {
      listings = listings.filter((l) => l.availableKg >= Number(minQty));
    }
    if (typeof q === 'string' && q.trim()) {
      const needle = q.trim().toLowerCase();
      listings = listings.filter(
        (l) =>
          l.cropNameEn.toLowerCase().includes(needle) ||
          l.cropNameHi.includes(q.trim()) ||
          l.village.toLowerCase().includes(needle) ||
          l.farmerName.toLowerCase().includes(needle),
      );
    }

    res.json({ listings });
  });

  api.post('/listings', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    if (!canRolePerformAction(req.authUser!.role, 'create_listing')) {
      res.status(403).json({ error: 'Only registered farmers can publish produce listings.' });
      return;
    }
    const parsed = createListingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid listing details' });
      return;
    }
    const data = parsed.data;
    if (!isSafePhotoPath(data.photoUrl)) {
      res.status(400).json({ error: 'Invalid photo path. Please upload a valid produce image.' });
      return;
    }

    const crop = db.prepare('SELECT * FROM crops_catalog WHERE id = ?').get(data.cropId) as
      | Record<string, unknown>
      | undefined;
    if (!crop) {
      res.status(400).json({ error: 'Selected crop was not found in the catalogue.' });
      return;
    }

    const aiDemoGrading = evaluateDemoAiGrading({
      cropNameEn: String(crop.name_en),
      moistureOk: data.moistureOk,
      uniformColor: data.uniformColor,
      noPestDamage: data.noPestDamage,
      cleanSorting: data.cleanSorting,
      hasPhoto: Boolean(data.photoUrl),
    });

    const listingId = `list-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO listings (
        id, farmer_id, crop_id, quantity_kg, available_kg, unit, price_per_kg_inr, grade,
        village, district, harvest_date, photo_url, description, ai_demo_grading_json,
        status, moderation_note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', 'Submitted for admin quality & listing approval', ?)
    `).run(
      listingId,
      req.authUser!.id,
      data.cropId,
      data.quantityKg,
      data.quantityKg,
      data.unit,
      data.pricePerKgInr,
      data.grade,
      data.village,
      data.district,
      data.harvestDate,
      data.photoUrl,
      data.description,
      JSON.stringify(aiDemoGrading),
      nowIso,
    );

    recordAudit(req.authUser!, 'LISTING_CREATED', 'listing', listingId, `Created ${data.quantityKg} kg ${crop.name_en} listing at ₹${data.pricePerKgInr}/kg`);

    res.status(201).json({
      listing: {
        id: listingId,
        farmerId: req.authUser!.id,
        farmerName: req.authUser!.name,
        farmerVerified: req.authUser!.kycStatus === 'verified',
        farmerRating: req.authUser!.rating,
        cropId: data.cropId,
        cropNameEn: String(crop.name_en),
        cropNameHi: String(crop.name_hi),
        category: crop.category,
        quantityKg: data.quantityKg,
        availableKg: data.quantityKg,
        unit: data.unit,
        pricePerKgInr: data.pricePerKgInr,
        grade: data.grade,
        village: data.village,
        district: data.district,
        harvestDate: data.harvestDate,
        photoUrl: data.photoUrl,
        description: data.description,
        aiDemoGrading,
        status: 'pending_review',
        moderationNote: 'Submitted for admin quality & listing approval',
        createdAt: nowIso,
      },
    });
  });

  api.patch('/listings/:id/moderate', requireAuth, requireRoles(['admin']), (req: AuthenticatedRequest, res) => {
    const parsed = moderateListingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid moderation payload' });
      return;
    }

    const existing = db.prepare('SELECT id FROM listings WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    db.prepare('UPDATE listings SET status = ?, moderation_note = ? WHERE id = ?').run(
      parsed.data.status,
      parsed.data.moderationNote || `Moderated as ${parsed.data.status}`,
      req.params.id,
    );

    recordAudit(req.authUser!, 'LISTING_MODERATED', 'listing', String(req.params.id), `Set listing status to ${parsed.data.status}`);
    res.json({ ok: true, status: parsed.data.status });
  });

  // Offers & counter-offers
  api.get('/offers', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ offers: queryOffers(req.authUser!) });
  });

  api.post('/offers', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    if (!canRolePerformAction(req.authUser!.role, 'make_offer')) {
      res.status(403).json({ error: 'Only buyers can submit price offers.' });
      return;
    }
    const parsed = createOfferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid offer details' });
      return;
    }

    const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(parsed.data.listingId) as
      | Record<string, unknown>
      | undefined;
    if (!listing || listing.status !== 'active') {
      res.status(404).json({ error: 'Active listing not found.' });
      return;
    }
    if (parsed.data.quantityKg > Number(listing.available_kg)) {
      res.status(400).json({ error: 'Requested quantity exceeds available produce.' });
      return;
    }

    const offerId = `ofr-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO offers (id, listing_id, farmer_id, buyer_id, quantity_kg, offered_price_per_kg_inr, counter_price_per_kg_inr, status, note, updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, NULL, 'pending', ?, ?, ?)
    `).run(
      offerId,
      parsed.data.listingId,
      String(listing.farmer_id),
      req.authUser!.id,
      parsed.data.quantityKg,
      parsed.data.offeredPricePerKgInr,
      parsed.data.note,
      nowIso,
      nowIso,
    );

    recordAudit(req.authUser!, 'OFFER_CREATED', 'offer', offerId, `Offered ₹${parsed.data.offeredPricePerKgInr}/kg for ${parsed.data.quantityKg} kg`);
    res.status(201).json({ id: offerId, status: 'pending' });
  });

  api.patch('/offers/:id', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    const parsed = respondOfferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid offer action' });
      return;
    }

    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!offer) {
      res.status(404).json({ error: 'Offer not found.' });
      return;
    }

    const user = req.authUser!;
    const isFarmerOwner = user.role === 'farmer' && offer.farmer_id === user.id;
    const isBuyerOwner = user.role === 'buyer' && offer.buyer_id === user.id;

    if (!isFarmerOwner && !isBuyerOwner) {
      res.status(403).json({ error: 'You are not authorized to respond to this offer.' });
      return;
    }

    const nowIso = new Date().toISOString();
    if (isFarmerOwner) {
      if (offer.status !== 'pending') {
        res.status(409).json({ error: 'Farmer can only respond to pending offers.' });
        return;
      }
      if (parsed.data.action === 'counter') {
        if (!parsed.data.counterPricePerKgInr) {
          res.status(400).json({ error: 'Counter price is required.' });
          return;
        }
        db.prepare('UPDATE offers SET status = ?, counter_price_per_kg_inr = ?, note = ?, updated_at = ? WHERE id = ?').run(
          'countered',
          parsed.data.counterPricePerKgInr,
          parsed.data.note || 'Farmer sent counter-offer',
          nowIso,
          String(offer.id),
        );
        res.json({ ok: true, status: 'countered' });
        return;
      }
      const nextStatus = parsed.data.action === 'accept' ? 'accepted' : 'rejected';
      db.prepare('UPDATE offers SET status = ?, note = ?, updated_at = ? WHERE id = ?').run(
        nextStatus,
        parsed.data.note || String(offer.note ?? ''),
        nowIso,
        String(offer.id),
      );
      res.json({ ok: true, status: nextStatus });
      return;
    }

    // Buyer responding to a farmer counter-offer
    if (offer.status !== 'countered' || parsed.data.action === 'counter') {
      res.status(409).json({ error: 'Buyer can only accept or reject a countered offer.' });
      return;
    }
    const nextStatus = parsed.data.action === 'accept' ? 'accepted' : 'rejected';
    db.prepare('UPDATE offers SET status = ?, note = ?, updated_at = ? WHERE id = ?').run(
      nextStatus,
      parsed.data.note || String(offer.note ?? ''),
      nowIso,
      String(offer.id),
    );
    res.json({ ok: true, status: nextStatus });
  });

  // Orders & full connected lifecycle
  api.get('/orders', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ orders: queryOrders(req.authUser!) });
  });

  api.get('/orders/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const user = req.authUser!;
    const allowed =
      user.role === 'admin' ||
      order.farmerId === user.id ||
      order.buyerId === user.id ||
      (user.role === 'field_agent' && (order.fieldAgentId === user.id || order.status === 'CONFIRMED_BY_FARMER' || order.status === 'WEIGHT_MISMATCH')) ||
      (user.role === 'driver' && (order.driverId === user.id || order.status === 'PICKUP_ASSIGNED'));

    if (!allowed) {
      res.status(403).json({ error: 'You cannot access another user\'s order.' });
      return;
    }

    res.json({ order });
  });

  api.post('/orders', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    if (!canRolePerformAction(req.authUser!.role, 'place_order')) {
      res.status(403).json({ error: 'Only registered buyers can place orders.' });
      return;
    }
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid order request' });
      return;
    }
    const data = parsed.data;
    const buyer = req.authUser!;

    if (data.idempotencyKey) {
      const existing = db
        .prepare('SELECT id, buyer_id FROM orders WHERE idempotency_key = ?')
        .get(data.idempotencyKey) as { id: string; buyer_id: string } | undefined;
      if (existing) {
        if (existing.buyer_id !== buyer.id) {
          res.status(409).json({ error: 'Duplicate submission key conflict.' });
          return;
        }
        res.status(200).json({ order: getOrderById(existing.id), deduplicated: true });
        return;
      }
    }

    const config = getConfig();
    const nowIso = new Date().toISOString();
    const orderId = `ORD-${Math.floor(1000 + Math.random() * 9000)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

    try {
      db.exec('BEGIN IMMEDIATE');

      const listing = db.prepare(`
        SELECT l.*, c.name_en AS crop_name_en, c.name_hi AS crop_name_hi, c.category AS crop_category
        FROM listings l
        JOIN crops_catalog c ON c.id = l.crop_id
        WHERE l.id = ?
      `).get(data.listingId) as Record<string, unknown> | undefined;

      if (!listing || listing.status !== 'active') {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Active crop listing not found.' });
        return;
      }

      const availableKg = Number(listing.available_kg);
      if (data.quantityKg > availableKg) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: `Only ${availableKg} kg remaining for this listing.` });
        return;
      }

      let unitPrice = Number(listing.price_per_kg_inr);
      if (data.offerId) {
        const offer = db
          .prepare('SELECT * FROM offers WHERE id = ? AND listing_id = ? AND buyer_id = ?')
          .get(data.offerId, data.listingId, buyer.id) as Record<string, unknown> | undefined;
        if (!offer || offer.status !== 'accepted') {
          db.exec('ROLLBACK');
          res.status(400).json({ error: 'Accepted offer not found for this listing.' });
          return;
        }
        unitPrice =
          offer.counter_price_per_kg_inr !== null
            ? Number(offer.counter_price_per_kg_inr)
            : Number(offer.offered_price_per_kg_inr);
      }

      const newAvailable = Math.round((availableKg - data.quantityKg) * 100) / 100;
      const newListingStatus = newAvailable <= 0 ? 'sold_out' : 'active';
      db.prepare('UPDATE listings SET available_kg = ?, status = ? WHERE id = ?').run(
        newAvailable,
        newListingStatus,
        data.listingId,
      );

      const category = listing.crop_category as Order['category'];
      const inspectionHours = getInspectionWindowHours(category, config);
      const pricing = computeOrderPricing(data.quantityKg, unitPrice, data.deliveryMode, config);

      db.prepare(`
        INSERT INTO orders (
          id, idempotency_key, listing_id, crop_name_en, crop_name_hi, category,
          farmer_id, buyer_id, delivery_mode, delivery_address, status, payout_status,
          pricing_json, inspection_window_hours, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PAYMENT_PENDING', 'NOT_ELIGIBLE', ?, ?, ?, ?)
      `).run(
        orderId,
        data.idempotencyKey ?? null,
        data.listingId,
        String(listing.crop_name_en),
        String(listing.crop_name_hi),
        category,
        String(listing.farmer_id),
        buyer.id,
        data.deliveryMode,
        data.deliveryAddress,
        JSON.stringify(pricing),
        inspectionHours,
        nowIso,
        nowIso,
      );

      addOrderEvent(
        orderId,
        null,
        'PAYMENT_PENDING',
        buyer,
        `Order created for ${data.quantityKg} kg ${listing.crop_name_en} (${data.deliveryMode === 'self_pickup' ? 'Self-pickup' : 'Settu Delivery'})`,
      );

      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }

    recordAudit(buyer, 'ORDER_CREATED', 'order', orderId, `Buyer placed order ${orderId} for ${data.quantityKg} kg`);
    res.status(201).json({ order: getOrderById(orderId) });
  });

  api.post('/orders/:id/pay-sandbox', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (req.authUser!.role !== 'buyer' || order.buyerId !== req.authUser!.id) {
      res.status(403).json({ error: 'Only the ordering buyer can authorize sandbox payment.' });
      return;
    }
    if (order.paymentSandboxRef && order.status !== 'PAYMENT_PENDING') {
      res.json({ order, deduplicated: true });
      return;
    }
    if (!canTransitionOrderState(order.status, 'AWAITING_FARMER_CONFIRMATION')) {
      res.status(409).json({ error: `Cannot pay order in state ${order.status}.` });
      return;
    }

    const nowIso = new Date().toISOString();
    const sandboxRef = `SANDBOX-PAY-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    db.prepare(`
      UPDATE orders SET status = 'AWAITING_FARMER_CONFIRMATION', payment_sandbox_ref = ?, payment_paid_at = ?, updated_at = ?
      WHERE id = ?
    `).run(sandboxRef, nowIso, nowIso, order.id);

    addOrderEvent(
      order.id,
      order.status,
      'AWAITING_FARMER_CONFIRMATION',
      req.authUser!,
      `Payment sandbox authorized (${sandboxRef}) — DEMO ONLY (no live funds or escrow held)`,
    );
    recordAudit(req.authUser!, 'PAYMENT_SANDBOX_CAPTURED', 'order', order.id, `Sandbox payment ref ${sandboxRef}`);
    res.json({ order: getOrderById(order.id) });
  });

  api.post('/orders/:id/farmer-decision', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    const parsed = farmerDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid decision' });
      return;
    }

    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (req.authUser!.role !== 'farmer' || order.farmerId !== req.authUser!.id) {
      res.status(403).json({ error: 'Only the listing farmer can confirm or reject this order.' });
      return;
    }

    const targetStatus: OrderStatus = parsed.data.decision === 'confirm' ? 'CONFIRMED_BY_FARMER' : 'FARMER_REJECTED';
    if (!canTransitionOrderState(order.status, targetStatus)) {
      res.status(409).json({ error: `Invalid transition from ${order.status} to ${targetStatus}.` });
      return;
    }

    const nowIso = new Date().toISOString();
    const payout = computePayoutDetails({
      status: targetStatus,
      paymentPaidAt: order.paymentPaidAt,
      acceptedOrCompletedAt: null,
      inspectionEndsAt: null,
    });

    db.prepare('UPDATE orders SET status = ?, payout_status = ?, updated_at = ? WHERE id = ?').run(
      targetStatus,
      payout.payoutStatus,
      nowIso,
      order.id,
    );

    if (targetStatus === 'FARMER_REJECTED') {
      db.prepare("UPDATE listings SET available_kg = available_kg + ?, status = 'active' WHERE id = ?").run(
        order.pricing.quantityKg,
        order.listingId,
      );
    }

    addOrderEvent(
      order.id,
      order.status,
      targetStatus,
      req.authUser!,
      parsed.data.note || (targetStatus === 'CONFIRMED_BY_FARMER' ? 'Farmer confirmed harvest readiness' : 'Farmer rejected order; sandbox refund triggered'),
    );
    recordAudit(req.authUser!, `FARMER_${parsed.data.decision.toUpperCase()}`, 'order', order.id, `Order moved to ${targetStatus}`);
    res.json({ order: getOrderById(order.id) });
  });

  api.post('/orders/:id/cancel', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (req.authUser!.role !== 'buyer' || order.buyerId !== req.authUser!.id) {
      res.status(403).json({ error: 'Only the ordering buyer can cancel this order.' });
      return;
    }
    if (!canTransitionOrderState(order.status, 'CANCELLED_BY_BUYER')) {
      res.status(409).json({ error: `Cancellation is not permitted after ${order.status}.` });
      return;
    }

    const nowIso = new Date().toISOString();
    const payout = computePayoutDetails({
      status: 'CANCELLED_BY_BUYER',
      paymentPaidAt: order.paymentPaidAt,
      acceptedOrCompletedAt: null,
      inspectionEndsAt: null,
    });

    db.prepare('UPDATE orders SET status = ?, payout_status = ?, updated_at = ? WHERE id = ?').run(
      'CANCELLED_BY_BUYER',
      payout.payoutStatus,
      nowIso,
      order.id,
    );
    db.prepare("UPDATE listings SET available_kg = available_kg + ?, status = 'active' WHERE id = ?").run(
      order.pricing.quantityKg,
      order.listingId,
    );

    addOrderEvent(order.id, order.status, 'CANCELLED_BY_BUYER', req.authUser!, 'Buyer cancelled order before dispatch');
    recordAudit(req.authUser!, 'ORDER_CANCELLED', 'order', order.id, 'Buyer cancelled order');
    res.json({ order: getOrderById(order.id) });
  });

  api.post('/orders/:id/agent-verify', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    if (!canRolePerformAction(req.authUser!.role, 'verify_quality_weight')) {
      res.status(403).json({ error: 'Only Field Agents or Admins can record weighment & quality verification.' });
      return;
    }
    const parsed = agentVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid verification input' });
      return;
    }

    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const listing = db.prepare('SELECT grade FROM listings WHERE id = ?').get(order.listingId) as { grade: ProduceGrade };
    const config = getConfig();
    const mismatchCheck = checkWeightAndGradeMismatch({
      orderedWeightKg: order.pricing.quantityKg,
      verifiedWeightKg: parsed.data.verifiedWeightKg,
      listedGrade: listing.grade,
      verifiedGrade: parsed.data.verifiedGrade,
      tolerancePercent: config.weightTolerancePercent,
    });

    const targetStatus: OrderStatus =
      mismatchCheck.mismatch && !parsed.data.overrideMismatch ? 'WEIGHT_MISMATCH' : 'AGENT_VERIFIED';

    if (!canTransitionOrderState(order.status, targetStatus)) {
      res.status(409).json({ error: `Cannot verify order in state ${order.status}.` });
      return;
    }

    const nowIso = new Date().toISOString();
    const payout = computePayoutDetails({
      status: targetStatus,
      paymentPaidAt: order.paymentPaidAt,
      acceptedOrCompletedAt: null,
      inspectionEndsAt: null,
    });

    db.prepare(`
      UPDATE orders
      SET status = ?, payout_status = ?, field_agent_id = ?, verified_weight_kg = ?, verified_grade = ?, verification_note = ?, updated_at = ?
      WHERE id = ?
    `).run(
      targetStatus,
      payout.payoutStatus,
      req.authUser!.id,
      parsed.data.verifiedWeightKg,
      parsed.data.verifiedGrade,
      mismatchCheck.reason ? `${mismatchCheck.reason} — ${parsed.data.verificationNote}` : parsed.data.verificationNote,
      nowIso,
      order.id,
    );

    addOrderEvent(
      order.id,
      order.status,
      targetStatus,
      req.authUser!,
      mismatchCheck.reason && !parsed.data.overrideMismatch
        ? `Flagged mismatch: ${mismatchCheck.reason}`
        : `Verified ${parsed.data.verifiedWeightKg} kg, Grade ${parsed.data.verifiedGrade}`,
    );
    recordAudit(req.authUser!, 'AGENT_VERIFIED', 'order', order.id, `Weighment ${parsed.data.verifiedWeightKg} kg -> ${targetStatus}`);
    res.json({ order: getOrderById(order.id), mismatch: mismatchCheck });
  });

  api.post('/orders/:id/logistics', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    const parsed = logisticsActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid logistics update' });
      return;
    }
    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const user = req.authUser!;
    const data = parsed.data;
    const nowIso = new Date().toISOString();

    if (data.action === 'assign_pickup') {
      if (user.role !== 'admin') {
        res.status(403).json({ error: 'Only Operations Admins can assign vehicles and drivers.' });
        return;
      }
      if (!canTransitionOrderState(order.status, 'PICKUP_ASSIGNED')) {
        res.status(409).json({ error: `Cannot assign pickup in state ${order.status}.` });
        return;
      }
      const driverId = data.driverId || 'user-driver-1';
      const driver = db.prepare("SELECT id, name FROM users WHERE id = ? AND role = 'driver'").get(driverId) as
        | { id: string; name: string }
        | undefined;
      if (!driver) {
        res.status(400).json({ error: 'Selected driver not found.' });
        return;
      }
      const vehicle = data.vehicleNumber?.trim() || 'MP-09-GE-4821';
      const scheduledAt = data.pickupScheduledAt?.trim() || new Date(Date.now() + 2 * 3600_000).toISOString();

      db.prepare(`
        UPDATE orders SET status = 'PICKUP_ASSIGNED', driver_id = ?, vehicle_number = ?, pickup_scheduled_at = ?, updated_at = ?
        WHERE id = ?
      `).run(driver.id, vehicle, scheduledAt, nowIso, order.id);

      addOrderEvent(order.id, order.status, 'PICKUP_ASSIGNED', user, `Assigned ${driver.name} (${vehicle})`);
      recordAudit(user, 'PICKUP_ASSIGNED', 'order', order.id, `Assigned ${driver.name} / ${vehicle}`);
      res.json({ order: getOrderById(order.id) });
      return;
    }

    if (!canRolePerformAction(user.role, 'update_logistics')) {
      res.status(403).json({ error: 'Only Drivers or Admins can update pickup and delivery proofs.' });
      return;
    }
    if (user.role === 'driver' && order.driverId && order.driverId !== user.id) {
      res.status(403).json({ error: 'You can only update orders assigned to you.' });
      return;
    }

    if (data.action === 'confirm_pickup') {
      if (!canTransitionOrderState(order.status, 'PICKED_UP')) {
        res.status(409).json({ error: `Cannot confirm pickup in state ${order.status}.` });
        return;
      }
      if (data.proofUrl && !isSafePhotoPath(data.proofUrl)) {
        res.status(400).json({ error: 'Invalid pickup proof photo path.' });
        return;
      }
      db.prepare(`
        UPDATE orders SET status = 'PICKED_UP', pickup_proof_url = ?, pickup_proof_note = ?, updated_at = ?
        WHERE id = ?
      `).run(data.proofUrl || null, data.note || 'Produce loaded and sealed at farm gate', nowIso, order.id);
      addOrderEvent(order.id, order.status, 'PICKED_UP', user, data.note || 'Pickup proof recorded');
      res.json({ order: getOrderById(order.id) });
      return;
    }

    if (data.action === 'mark_in_transit') {
      if (!canTransitionOrderState(order.status, 'IN_TRANSIT')) {
        res.status(409).json({ error: `Cannot mark in transit from ${order.status}.` });
        return;
      }
      db.prepare("UPDATE orders SET status = 'IN_TRANSIT', updated_at = ? WHERE id = ?").run(nowIso, order.id);
      addOrderEvent(order.id, order.status, 'IN_TRANSIT', user, data.note || 'Vehicle en route to buyer destination');
      res.json({ order: getOrderById(order.id) });
      return;
    }

    // confirm_delivery -> transitions into INSPECTION_WINDOW (6h perishable, 24h grains)
    if (!canTransitionOrderState(order.status, 'DELIVERED')) {
      res.status(409).json({ error: `Cannot confirm delivery in state ${order.status}.` });
      return;
    }
    if (data.proofUrl && !isSafePhotoPath(data.proofUrl)) {
      res.status(400).json({ error: 'Invalid delivery proof photo path.' });
      return;
    }

    const inspectionEndsAt = new Date(Date.now() + order.inspectionWindowHours * 3600_000).toISOString();
    const payout = computePayoutDetails({
      status: 'INSPECTION_WINDOW',
      paymentPaidAt: order.paymentPaidAt,
      acceptedOrCompletedAt: null,
      inspectionEndsAt,
      payoutWindowHours: getConfig().payoutWindowHours,
    });

    db.prepare(`
      UPDATE orders
      SET status = 'INSPECTION_WINDOW', payout_status = ?, delivery_proof_url = ?, delivery_proof_note = ?,
          inspection_ends_at = ?, payout_target_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      payout.payoutStatus,
      data.proofUrl || null,
      data.note || 'Delivered at destination; inspection window active',
      inspectionEndsAt,
      payout.payoutTargetAt,
      nowIso,
      order.id,
    );

    addOrderEvent(order.id, order.status, 'DELIVERED', user, data.note || 'Delivery proof recorded');
    addOrderEvent(
      order.id,
      'DELIVERED',
      'INSPECTION_WINDOW',
      user,
      `Started ${order.inspectionWindowHours}-hour buyer inspection window`,
    );
    recordAudit(user, 'DELIVERY_CONFIRMED', 'order', order.id, `Started ${order.inspectionWindowHours}h inspection window`);
    res.json({ order: getOrderById(order.id) });
  });

  api.post('/orders/:id/buyer-decision', requireAuth, writeRateLimiter, (req: AuthenticatedRequest, res) => {
    const parsed = buyerDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid buyer action' });
      return;
    }

    const order = getOrderById(String(req.params.id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (req.authUser!.role !== 'buyer' || order.buyerId !== req.authUser!.id) {
      res.status(403).json({ error: 'Only the ordering buyer can accept or dispute delivery.' });
      return;
    }

    const nowIso = new Date().toISOString();

    if (parsed.data.decision === 'accept') {
      if (!canTransitionOrderState(order.status, 'BUYER_ACCEPTED') && !canTransitionOrderState(order.status, 'COMPLETED')) {
        res.status(409).json({ error: `Cannot accept delivery in state ${order.status}.` });
        return;
      }
      const payout = computePayoutDetails({
        status: 'COMPLETED',
        paymentPaidAt: order.paymentPaidAt,
        acceptedOrCompletedAt: nowIso,
        inspectionEndsAt: order.inspectionEndsAt,
      });

      db.prepare(`
        UPDATE orders
        SET status = 'COMPLETED', payout_status = ?, payout_target_at = ?, buyer_rating = ?, buyer_review = ?, updated_at = ?
        WHERE id = ?
      `).run(
        payout.payoutStatus,
        payout.payoutTargetAt,
        parsed.data.rating ?? 5,
        parsed.data.review ?? 'Accepted after inspection',
        nowIso,
        order.id,
      );

      if (parsed.data.rating) {
        const farmer = db.prepare('SELECT rating, rating_count FROM users WHERE id = ?').get(order.farmerId) as {
          rating: number;
          rating_count: number;
        };
        const total = farmer.rating * farmer.rating_count + parsed.data.rating;
        const count = farmer.rating_count + 1;
        db.prepare('UPDATE users SET rating = ?, rating_count = ? WHERE id = ?').run(
          Math.round((total / count) * 10) / 10,
          count,
          order.farmerId,
        );
      }

      addOrderEvent(order.id, order.status, 'BUYER_ACCEPTED', req.authUser!, 'Buyer accepted delivered produce');
      addOrderEvent(order.id, 'BUYER_ACCEPTED', 'COMPLETED', req.authUser!, 'Payout status updated to RELEASED_DEMO');
      recordAudit(req.authUser!, 'BUYER_ACCEPTED_DELIVERY', 'order', order.id, 'Delivery accepted and payout released (demo)');
      res.json({ order: getOrderById(order.id) });
      return;
    }

    // Raise dispute -> pause payout!
    if (!canTransitionOrderState(order.status, 'DISPUTE_OPEN')) {
      res.status(409).json({ error: `Dispute cannot be opened in state ${order.status}.` });
      return;
    }
    if (!parsed.data.reason || parsed.data.reason.trim().length < 4) {
      res.status(400).json({ error: 'Please provide a clear reason for the dispute.' });
      return;
    }
    if (parsed.data.evidencePhotoUrl && !isSafePhotoPath(parsed.data.evidencePhotoUrl)) {
      res.status(400).json({ error: 'Invalid dispute evidence photo path.' });
      return;
    }

    const disputeId = `dsp-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO disputes (id, order_id, raised_by_id, raised_by_name, reason, evidence_note, evidence_photo_url, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)
    `).run(
      disputeId,
      order.id,
      req.authUser!.id,
      req.authUser!.name,
      parsed.data.reason.trim(),
      parsed.data.evidenceNote?.trim() || 'Raised during buyer inspection window',
      parsed.data.evidencePhotoUrl || null,
      nowIso,
    );

    db.prepare(`
      UPDATE orders SET status = 'DISPUTE_OPEN', payout_status = 'PAUSED_DISPUTE', payout_target_at = NULL, updated_at = ?
      WHERE id = ?
    `).run(nowIso, order.id);

    addOrderEvent(order.id, order.status, 'DISPUTE_OPEN', req.authUser!, `Dispute opened: ${parsed.data.reason.trim()}. Farmer payout paused.`);
    recordAudit(req.authUser!, 'DISPUTE_OPENED', 'dispute', disputeId, `Dispute opened on ${order.id}; payout paused`);
    res.json({ order: getOrderById(order.id) });
  });

  api.post('/disputes/:id/resolve', requireAuth, requireRoles(['admin']), writeRateLimiter, (req: AuthenticatedRequest, res) => {
    const parsed = disputeResolutionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid resolution payload' });
      return;
    }

    const dispute = db.prepare('SELECT * FROM disputes WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!dispute) {
      res.status(404).json({ error: 'Dispute not found.' });
      return;
    }
    if (dispute.status !== 'open') {
      res.status(409).json({ error: 'This dispute has already been resolved.' });
      return;
    }

    const orderId = String(dispute.order_id);
    const order = getOrderById(orderId);
    if (!order || order.status !== 'DISPUTE_OPEN') {
      res.status(409).json({ error: 'Order is not in an open dispute state.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const isRelease = parsed.data.resolution === 'release_to_farmer';
    const nextOrderStatus: OrderStatus = isRelease ? 'DISPUTE_RESOLVED_RELEASED' : 'DISPUTE_RESOLVED_REFUNDED';
    const nextDisputeStatus = isRelease ? 'resolved_released' : 'resolved_refunded';
    const payout = computePayoutDetails({
      status: nextOrderStatus,
      paymentPaidAt: order.paymentPaidAt,
      acceptedOrCompletedAt: nowIso,
      inspectionEndsAt: order.inspectionEndsAt,
    });

    db.prepare(`
      UPDATE disputes SET status = ?, resolution_note = ?, resolved_by_name = ?, resolved_at = ?
      WHERE id = ?
    `).run(nextDisputeStatus, parsed.data.resolutionNote, req.authUser!.name, nowIso, String(dispute.id));

    db.prepare('UPDATE orders SET status = ?, payout_status = ?, payout_target_at = ?, updated_at = ? WHERE id = ?').run(
      nextOrderStatus,
      payout.payoutStatus,
      payout.payoutTargetAt,
      nowIso,
      orderId,
    );

    addOrderEvent(
      orderId,
      'DISPUTE_OPEN',
      nextOrderStatus,
      req.authUser!,
      `Admin resolved dispute (${isRelease ? 'Release payout to farmer (DEMO)' : 'Refund to buyer (DEMO)'}): ${parsed.data.resolutionNote}`,
    );
    recordAudit(req.authUser!, 'DISPUTE_RESOLVED', 'dispute', String(dispute.id), `${orderId} -> ${nextOrderStatus}`);
    res.json({ order: getOrderById(orderId) });
  });

  // Admin & Operations Console endpoints
  api.get('/admin/analytics', requireAuth, requireRoles(['admin']), (_req, res) => {
    res.json({ analytics: queryAdminAnalytics() });
  });

  api.get('/admin/users', requireAuth, requireRoles(['admin']), (_req, res) => {
    res.json({ users: queryAdminUsers() });
  });

  api.patch('/admin/users/:id/kyc', requireAuth, requireRoles(['admin']), (req: AuthenticatedRequest, res) => {
    const parsed = kycUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid KYC update' });
      return;
    }
    const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    db.prepare('UPDATE users SET kyc_status = ?, kyc_note = ? WHERE id = ?').run(
      parsed.data.kycStatus,
      parsed.data.kycNote || `Updated to ${parsed.data.kycStatus} by Admin`,
      req.params.id,
    );
    recordAudit(req.authUser!, 'KYC_UPDATED', 'user', String(req.params.id), `KYC marked ${parsed.data.kycStatus}`);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ user: mapUserRow(updated) });
  });

  api.post('/admin/catalog', requireAuth, requireRoles(['admin']), (req: AuthenticatedRequest, res) => {
    const parsed = catalogCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid crop catalogue entry' });
      return;
    }
    const d = parsed.data;
    const cropId = `crop-${crypto.randomUUID().slice(0, 6)}`;
    db.prepare(`
      INSERT INTO crops_catalog (id, name_en, name_hi, category, default_unit, sample_mandi_ref_price, sample_price_source, sample_price_date, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(cropId, d.nameEn, d.nameHi, d.category, d.defaultUnit, d.sampleMandiRefPriceInrPerKg, d.samplePriceSource, d.samplePriceDate);

    db.prepare(`
      INSERT INTO grading_checklists (id, crop_id, crop_name_en, criteria_json, max_moisture_percent, max_defect_percent)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      `chk-${crypto.randomUUID().slice(0, 6)}`,
      cropId,
      d.nameEn,
      JSON.stringify(['Visual uniformity check', 'Zero visible rot or pest damage']),
      d.category === 'perishable' ? 90 : 12,
      3,
    );

    recordAudit(req.authUser!, 'CATALOG_ADDED', 'crop', cropId, `Added ${d.nameEn} (${d.category})`);
    res.status(201).json({ id: cropId });
  });

  api.patch('/admin/config', requireAuth, requireRoles(['admin']), (req: AuthenticatedRequest, res) => {
    const parsed = platformConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid configuration' });
      return;
    }
    db.prepare('UPDATE platform_config SET config_json = ?, updated_at = ? WHERE id = 1').run(
      JSON.stringify(parsed.data),
      new Date().toISOString(),
    );
    recordAudit(req.authUser!, 'CONFIG_UPDATED', 'platform_config', '1', 'Updated fee, inspection window, and tolerance config');
    res.json({ config: parsed.data });
  });

  api.get('/admin/audit-logs', requireAuth, requireRoles(['admin']), (_req, res) => {
    res.json({ logs: queryAuditLogs() });
  });

  api.get('/admin/export-csv', requireAuth, requireRoles(['admin']), (_req, res) => {
    const rows = db.prepare(`
      SELECT o.id, o.crop_name_en, o.category, o.status, o.payout_status, o.delivery_mode,
             o.pricing_json, o.verified_weight_kg, o.created_at, f.name AS farmer_name, b.name AS buyer_name
      FROM orders o
      JOIN users f ON f.id = o.farmer_id
      JOIN users b ON b.id = o.buyer_id
      ORDER BY o.created_at DESC
    `).all() as Array<Record<string, unknown>>;

    const headers = [
      'Order ID',
      'Crop',
      'Category',
      'Farmer',
      'Buyer',
      'Status',
      'Payout Status',
      'Delivery Mode',
      'Quantity (kg)',
      'Buyer Payable (INR)',
      'Farmer Net Payout (INR)',
      'Verified Weight (kg)',
      'Created At',
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const r of rows) {
      const p = JSON.parse(String(r.pricing_json));
      lines.push(
        [
          r.id,
          r.crop_name_en,
          r.category,
          r.farmer_name,
          r.buyer_name,
          r.status,
          r.payout_status,
          r.delivery_mode,
          p.quantityKg,
          p.totalBuyerPayableInr,
          p.farmerNetPayoutInr,
          r.verified_weight_kg ?? '',
          r.created_at,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="settu-orders-export.csv"');
    res.send(lines.join('\n'));
  });

  app.use('/api', api);

  // Global error handler — never leak stack traces or internal errors to clients
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Settu API Error]', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  return { app, db };
}
