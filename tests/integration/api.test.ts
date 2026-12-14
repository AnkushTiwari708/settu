import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiApp } from '../../server/routes.ts';

describe('Settu Full-Stack API Integration & Security Tests', () => {
  let tempUploadsDir: string;
  let app: ReturnType<typeof createApiApp>['app'];

  let farmerToken = '';
  let buyerToken = '';
  let otherBuyerToken = '';
  let agentToken = '';
  let driverToken = '';
  let adminToken = '';

  beforeAll(async () => {
    tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'settu-uploads-'));
    const created = createApiApp({ dbPath: ':memory:', uploadsDir: tempUploadsDir });
    app = created.app;

    const loginAs = async (email: string) => {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Requested-With', 'settu-spa')
        .send({ identifier: email, password: 'SettuDemo@2026' });
      expect(res.status).toBe(200);
      return res.body.token as string;
    };

    farmerToken = await loginAs('ramesh.farmer@settu.demo');
    buyerToken = await loginAs('vikram.buyer@settu.demo');
    otherBuyerToken = await loginAs('neha.buyer@settu.demo');
    agentToken = await loginAs('mahesh.agent@settu.demo');
    driverToken = await loginAs('suresh.driver@settu.demo');
    adminToken = await loginAs('admin@settu.demo');
  });

  afterAll(() => {
    fs.rmSync(tempUploadsDir, { recursive: true, force: true });
  });

  it('enforces CSRF header, RBAC, IDOR protection, and safe file upload magic-byte validation', async () => {
    // Missing CSRF header
    const noCsrf = await request(app).post('/api/orders').set('Authorization', `Bearer ${buyerToken}`).send({});
    expect(noCsrf.status).toBe(403);

    // Unauthenticated access blocked
    const noAuth = await request(app).get('/api/orders');
    expect(noAuth.status).toBe(401);

    // Self-register as admin blocked
    const adminReg = await request(app)
      .post('/api/auth/register')
      .set('X-Requested-With', 'settu-spa')
      .send({
        name: 'Rogue Admin',
        phone: '9826099991',
        email: 'rogue@example.com',
        password: 'Password@123',
        role: 'admin',
        village: 'Indore',
        district: 'Indore',
      });
    expect(adminReg.status).toBe(400);

    // Buyer cannot create listing
    const buyerCreate = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({});
    expect(buyerCreate.status).toBe(403);

    // IDOR: other buyer cannot read buyer 1's seeded order
    const idorRes = await request(app)
      .get('/api/orders/ORD-1001')
      .set('Authorization', `Bearer ${otherBuyerToken}`);
    expect(idorRes.status).toBe(403);

    // Reject malicious HTML disguised as image upload
    const badUpload = await request(app)
      .post('/api/uploads')
      .set('Authorization', `Bearer ${farmerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'evil.png',
        contentType: 'image/png',
      });
    expect(badUpload.status).toBe(400);

    // Accept genuine PNG magic-byte image upload
    const validPngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const goodUpload = await request(app)
      .post('/api/uploads')
      .set('Authorization', `Bearer ${farmerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .attach('file', validPngHeader, { filename: 'tomato.png', contentType: 'image/png' });
    expect(goodUpload.status).toBe(201);
    expect(goodUpload.body.url).toMatch(/^\/api\/uploads\/settu-.*\.png$/);

    // Fetch uploaded image safely
    const getImg = await request(app).get(goodUpload.body.url);
    expect(getImg.status).toBe(200);
    expect(getImg.headers['x-content-type-options']).toBe('nosniff');
  });

  it('executes complete happy-path transaction from listing creation to farmer payout release', async () => {
    // 1. Farmer creates listing
    const createRes = await request(app)
      .post('/api/listings')
      .set('Authorization', `Bearer ${farmerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        cropId: 'crop-tomato',
        quantityKg: 400,
        unit: 'kg',
        pricePerKgInr: 29,
        grade: 'A',
        village: 'Sanwer',
        district: 'Indore',
        harvestDate: '2026-12-14',
        photoUrl: '/src/assets/images/crop_tomato_crate_1797263067553.jpg',
        description: 'Freshly harvested morning Sanwer tomato batch',
      });
    expect(createRes.status).toBe(201);
    const listingId = createRes.body.listing.id as string;
    expect(createRes.body.listing.status).toBe('pending_review');

    // 2. Admin approves listing
    const modRes = await request(app)
      .patch(`/api/listings/${listingId}/moderate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({ status: 'active', moderationNote: 'Approved for Indore marketplace' });
    expect(modRes.status).toBe(200);

    // 3. Buyer places order with idempotency key (and duplicate check)
    const idemp = 'test-idemp-happy-1';
    const orderRes1 = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        listingId,
        quantityKg: 100,
        deliveryMode: 'settu_delivery',
        deliveryAddress: 'Choithram Mandi, Indore',
        idempotencyKey: idemp,
      });
    expect(orderRes1.status).toBe(201);
    const orderId = orderRes1.body.order.id as string;

    const orderResDup = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        listingId,
        quantityKg: 100,
        deliveryMode: 'settu_delivery',
        deliveryAddress: 'Choithram Mandi, Indore',
        idempotencyKey: idemp,
      });
    expect(orderResDup.status).toBe(200);
    expect(orderResDup.body.deduplicated).toBe(true);

    // 4. Sandbox payment
    const payRes = await request(app)
      .post(`/api/orders/${orderId}/pay-sandbox`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({});
    expect(payRes.status).toBe(200);
    expect(payRes.body.order.status).toBe('AWAITING_FARMER_CONFIRMATION');

    // 5. Farmer confirms order
    const farmRes = await request(app)
      .post(`/api/orders/${orderId}/farmer-decision`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({ decision: 'confirm', note: 'Crates packed' });
    expect(farmRes.status).toBe(200);
    expect(farmRes.body.order.status).toBe('CONFIRMED_BY_FARMER');

    // 6. Field Agent verifies weight & grade
    const verifyRes = await request(app)
      .post(`/api/orders/${orderId}/agent-verify`)
      .set('Authorization', `Bearer ${agentToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        verifiedWeightKg: 101,
        verifiedGrade: 'A',
        verificationNote: 'Weighbridge verified 101 kg',
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.order.status).toBe('AGENT_VERIFIED');

    // 7. Admin assigns driver & vehicle
    const assignRes = await request(app)
      .post(`/api/orders/${orderId}/logistics`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        action: 'assign_pickup',
        driverId: 'user-driver-1',
        vehicleNumber: 'MP-09-GE-4821',
      });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.order.status).toBe('PICKUP_ASSIGNED');

    // 8. Driver records pickup & delivery proof -> starts 6h inspection window
    const pickupRes = await request(app)
      .post(`/api/orders/${orderId}/logistics`)
      .set('Authorization', `Bearer ${driverToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        action: 'confirm_pickup',
        proofUrl: '/src/assets/images/crop_tomato_crate_1797263067553.jpg',
        note: 'Loaded 5 crates',
      });
    expect(pickupRes.status).toBe(200);
    expect(pickupRes.body.order.status).toBe('PICKED_UP');

    const delivRes = await request(app)
      .post(`/api/orders/${orderId}/logistics`)
      .set('Authorization', `Bearer ${driverToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        action: 'confirm_delivery',
        proofUrl: '/src/assets/images/crop_tomato_crate_1797263067553.jpg',
        note: 'Delivered to buyer yard',
      });
    expect(delivRes.status).toBe(200);
    expect(delivRes.body.order.status).toBe('INSPECTION_WINDOW');
    expect(delivRes.body.order.inspectionWindowHours).toBe(6);
    expect(delivRes.body.order.payoutStatus).toBe('SCHEDULED_24H');

    // 9. Buyer accepts delivery -> completed & payout released
    const acceptRes = await request(app)
      .post(`/api/orders/${orderId}/buyer-decision`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({ decision: 'accept', rating: 5, review: 'Fresh and accurate weight' });
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.order.status).toBe('COMPLETED');
    expect(acceptRes.body.order.payoutStatus).toBe('RELEASED_DEMO');
  });

  it('handles weight mismatch, buyer dispute pausing payout, admin dispute resolution, and CSV export', async () => {
    // Buyer places wheat order (grain_pulse -> 24h inspection window)
    const orderRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        listingId: 'list-wheat-1',
        quantityKg: 500,
        deliveryMode: 'self_pickup',
        deliveryAddress: 'Sanwer Farm Gate Pickup',
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order.id as string;
    expect(orderRes.body.order.inspectionWindowHours).toBe(24);

    await request(app).post(`/api/orders/${orderId}/pay-sandbox`).set('Authorization', `Bearer ${buyerToken}`).set('X-Requested-With', 'settu-spa').send({});
    await request(app).post(`/api/orders/${orderId}/farmer-decision`).set('Authorization', `Bearer ${farmerToken}`).set('X-Requested-With', 'settu-spa').send({ decision: 'confirm' });

    // Field Agent records 20% weight shortage -> WEIGHT_MISMATCH
    const mismatchRes = await request(app)
      .post(`/api/orders/${orderId}/agent-verify`)
      .set('Authorization', `Bearer ${agentToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({ verifiedWeightKg: 400, verifiedGrade: 'A+', verificationNote: 'Short by 100 kg' });
    expect(mismatchRes.status).toBe(200);
    expect(mismatchRes.body.order.status).toBe('WEIGHT_MISMATCH');
    expect(mismatchRes.body.order.payoutStatus).toBe('PAUSED_DISPUTE');

    // Override mismatch after farmer tops up bags
    await request(app)
      .post(`/api/orders/${orderId}/agent-verify`)
      .set('Authorization', `Bearer ${agentToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({ verifiedWeightKg: 500, verifiedGrade: 'A+', verificationNote: 'Topped up', overrideMismatch: true });

    await request(app).post(`/api/orders/${orderId}/logistics`).set('Authorization', `Bearer ${adminToken}`).set('X-Requested-With', 'settu-spa').send({ action: 'assign_pickup', driverId: 'user-driver-1', vehicleNumber: 'MP-09-TR-1002' });
    await request(app).post(`/api/orders/${orderId}/logistics`).set('Authorization', `Bearer ${driverToken}`).set('X-Requested-With', 'settu-spa').send({ action: 'confirm_pickup', note: 'Picked up' });
    await request(app).post(`/api/orders/${orderId}/logistics`).set('Authorization', `Bearer ${driverToken}`).set('X-Requested-With', 'settu-spa').send({ action: 'confirm_delivery', note: 'Delivered' });

    // Buyer opens dispute during 24h inspection window -> payout paused
    const disputeRes = await request(app)
      .post(`/api/orders/${orderId}/buyer-decision`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        decision: 'dispute',
        reason: 'Moisture higher than 12% limit',
        evidenceNote: '=SUM(1+1) moisture meter reading 14.5%',
      });
    expect(disputeRes.status).toBe(200);
    expect(disputeRes.body.order.status).toBe('DISPUTE_OPEN');
    expect(disputeRes.body.order.payoutStatus).toBe('PAUSED_DISPUTE');
    const disputeId = disputeRes.body.order.dispute.id as string;

    // Admin resolves with refund to buyer
    const resolveRes = await request(app)
      .post(`/api/disputes/${disputeId}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        resolution: 'refund_to_buyer',
        resolutionNote: 'Confirmed moisture above 12%; refunding sandbox payment to buyer.',
      });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.order.status).toBe('DISPUTE_RESOLVED_REFUNDED');
    expect(resolveRes.body.order.payoutStatus).toBe('REFUNDED_TO_BUYER_DEMO');

    // Admin exports CSV and verifies headers
    const csvRes = await request(app).get('/api/admin/export-csv').set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('Order ID,Crop,Category');
    expect(csvRes.text).toContain(orderId);
  });

  it('supports offer and counter-offer negotiation flow', async () => {
    const offerRes = await request(app)
      .post('/api/offers')
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        listingId: 'list-tomato-1',
        quantityKg: 100,
        offeredPricePerKgInr: 25,
        note: 'Bulk crate pickup',
      });
    expect(offerRes.status).toBe(201);
    const offerId = offerRes.body.id as string;

    // Farmer counters at 27
    const counterRes = await request(app)
      .patch(`/api/offers/${offerId}`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({ action: 'counter', counterPricePerKgInr: 27 });
    expect(counterRes.status).toBe(200);
    expect(counterRes.body.status).toBe('countered');

    // Buyer accepts counter
    const acceptCounter = await request(app)
      .patch(`/api/offers/${offerId}`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({ action: 'accept' });
    expect(acceptCounter.status).toBe(200);
    expect(acceptCounter.body.status).toBe('accepted');

    // Order placed using accepted offer uses ₹27/kg
    const ordRes = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${buyerToken}`)
      .set('X-Requested-With', 'settu-spa')
      .send({
        listingId: 'list-tomato-1',
        quantityKg: 100,
        deliveryMode: 'self_pickup',
        deliveryAddress: 'Sanwer Farm Gate',
        offerId,
      });
    expect(ordRes.status).toBe(201);
    expect(ordRes.body.order.pricing.unitPricePerKgInr).toBe(27);
  });

  it('revokes session token cleanly on logout', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'settu-spa')
      .send({ identifier: 'vikram.buyer@settu.demo', password: 'SettuDemo@2026' });
    const token = loginRes.body.token as string;

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Requested-With', 'settu-spa')
      .send({});
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meAfterLogout.status).toBe(401);
  });
});
