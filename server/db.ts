import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_PLATFORM_CONFIG, computeOrderPricing, evaluateDemoAiGrading } from '../src/shared/workflow.ts';
import { hashPassword } from './security.ts';

export function openDatabase(dbPathArg?: string): DatabaseSync {
  const defaultDbPath = process.env.VERCEL
    ? path.join('/tmp', 'settu.db')
    : path.resolve('data', 'settu.db');
  const dbPath = dbPathArg ?? process.env.SETTU_DB_PATH ?? defaultDbPath;
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  createSchema(db);
  seedIfEmpty(db);
  return db;
}

function createSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('farmer', 'buyer', 'field_agent', 'driver', 'admin')),
      kyc_status TEXT NOT NULL DEFAULT 'pending' CHECK(kyc_status IN ('pending', 'verified', 'rejected')),
      kyc_note TEXT NOT NULL DEFAULT '',
      village TEXT NOT NULL,
      district TEXT NOT NULL,
      preferred_lang TEXT NOT NULL DEFAULT 'en' CHECK(preferred_lang IN ('hi', 'en')),
      rating REAL NOT NULL DEFAULT 5.0,
      rating_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS crops_catalog (
      id TEXT PRIMARY KEY,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('perishable', 'grain_pulse')),
      default_unit TEXT NOT NULL CHECK(default_unit IN ('kg', 'quintal')),
      sample_mandi_ref_price REAL NOT NULL,
      sample_price_source TEXT NOT NULL,
      sample_price_date TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS grading_checklists (
      id TEXT PRIMARY KEY,
      crop_id TEXT NOT NULL REFERENCES crops_catalog(id) ON DELETE CASCADE,
      crop_name_en TEXT NOT NULL,
      criteria_json TEXT NOT NULL,
      max_moisture_percent REAL NOT NULL,
      max_defect_percent REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS listings (
      id TEXT PRIMARY KEY,
      farmer_id TEXT NOT NULL REFERENCES users(id),
      crop_id TEXT NOT NULL REFERENCES crops_catalog(id),
      quantity_kg REAL NOT NULL,
      available_kg REAL NOT NULL,
      unit TEXT NOT NULL CHECK(unit IN ('kg', 'quintal')),
      price_per_kg_inr REAL NOT NULL,
      grade TEXT NOT NULL CHECK(grade IN ('A+', 'A', 'B', 'C')),
      village TEXT NOT NULL,
      district TEXT NOT NULL,
      harvest_date TEXT NOT NULL,
      photo_url TEXT NOT NULL,
      description TEXT NOT NULL,
      ai_demo_grading_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending_review', 'active', 'sold_out', 'rejected', 'paused')),
      moderation_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offers (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      farmer_id TEXT NOT NULL REFERENCES users(id),
      buyer_id TEXT NOT NULL REFERENCES users(id),
      quantity_kg REAL NOT NULL,
      offered_price_per_kg_inr REAL NOT NULL,
      counter_price_per_kg_inr REAL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'countered', 'accepted', 'rejected')),
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE,
      listing_id TEXT NOT NULL REFERENCES listings(id),
      crop_name_en TEXT NOT NULL,
      crop_name_hi TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('perishable', 'grain_pulse')),
      farmer_id TEXT NOT NULL REFERENCES users(id),
      buyer_id TEXT NOT NULL REFERENCES users(id),
      field_agent_id TEXT REFERENCES users(id),
      driver_id TEXT REFERENCES users(id),
      vehicle_number TEXT,
      delivery_mode TEXT NOT NULL CHECK(delivery_mode IN ('settu_delivery', 'self_pickup')),
      delivery_address TEXT NOT NULL,
      status TEXT NOT NULL,
      payout_status TEXT NOT NULL,
      pricing_json TEXT NOT NULL,
      payment_sandbox_ref TEXT,
      payment_paid_at TEXT,
      verified_weight_kg REAL,
      verified_grade TEXT,
      verification_note TEXT,
      pickup_scheduled_at TEXT,
      pickup_proof_url TEXT,
      pickup_proof_note TEXT,
      delivery_proof_url TEXT,
      delivery_proof_note TEXT,
      inspection_window_hours INTEGER NOT NULL,
      inspection_ends_at TEXT,
      payout_target_at TEXT,
      buyer_rating INTEGER,
      buyer_review TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_events (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES users(id),
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS disputes (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      raised_by_id TEXT NOT NULL REFERENCES users(id),
      raised_by_name TEXT NOT NULL,
      reason TEXT NOT NULL,
      evidence_note TEXT NOT NULL,
      evidence_photo_url TEXT,
      status TEXT NOT NULL CHECK(status IN ('open', 'resolved_released', 'resolved_refunded')),
      resolution_note TEXT,
      resolved_by_name TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS platform_config (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploader_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );
  `);
}

function seedIfEmpty(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
  if (row.count > 0) return;

  const now = new Date('2026-12-14T08:00:00.000Z');
  const iso = (offsetHours = 0) => new Date(now.getTime() + offsetHours * 3600_000).toISOString();
  const demoPasswordHash = hashPassword('SettuDemo@2026');

  const insertUser = db.prepare(`
    INSERT INTO users (id, name, phone, email, password_hash, role, kyc_status, kyc_note, village, district, preferred_lang, rating, rating_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run('user-farmer-1', 'Ramesh Patidar', '9826011111', 'ramesh.farmer@settu.demo', demoPasswordHash, 'farmer', 'verified', 'Demo KYC verified via village FPO roster', 'Sanwer', 'Indore', 'hi', 4.8, 19, iso(-240));
  insertUser.run('user-farmer-2', 'Sunita Choudhary', '9826022222', 'sunita.farmer@settu.demo', demoPasswordHash, 'farmer', 'verified', 'Demo KYC verified via Malwa Growers Co-op', 'Depalpur', 'Indore', 'hi', 4.9, 14, iso(-200));
  insertUser.run('user-buyer-1', 'Vikram Agarwal (Malwa Fresh Mart)', '9826033333', 'vikram.buyer@settu.demo', demoPasswordHash, 'buyer', 'verified', 'Demo GST & Mandi trade license checked', 'Choithram Mandi', 'Indore', 'en', 4.7, 26, iso(-180));
  insertUser.run('user-buyer-2', 'Neha Joshi (Indore Grain Traders)', '9826044444', 'neha.buyer@settu.demo', demoPasswordHash, 'buyer', 'pending', 'Pending demo trade verification', 'Vijay Nagar', 'Indore', 'en', 5.0, 0, iso(-48));
  insertUser.run('user-agent-1', 'Mahesh Verma', '9826055555', 'mahesh.agent@settu.demo', demoPasswordHash, 'field_agent', 'verified', 'Settu Field Quality Inspector - Indore Zone', 'Rau', 'Indore', 'hi', 4.9, 41, iso(-300));
  insertUser.run('user-driver-1', 'Suresh Yadav', '9826066666', 'suresh.driver@settu.demo', demoPasswordHash, 'driver', 'verified', 'MP-09 Pickup Fleet Partner', 'Mhow', 'Indore', 'hi', 4.8, 33, iso(-300));
  insertUser.run('user-admin-1', 'Ananya Sharma', '9826077777', 'admin@settu.demo', demoPasswordHash, 'admin', 'verified', 'Operations Lead - Indore Pilot', 'Indore HQ', 'Indore', 'en', 5.0, 0, iso(-360));

  const insertCrop = db.prepare(`
    INSERT INTO crops_catalog (id, name_en, name_hi, category, default_unit, sample_mandi_ref_price, sample_price_source, sample_price_date, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertCrop.run('crop-tomato', 'Desi Tomato', 'देसी टमाटर', 'perishable', 'kg', 26, 'Sample Reference: Choithram Mandi Bulletin (Demo)', '2026-12-14', 1);
  insertCrop.run('crop-onion', 'Indore Red Onion', 'इंदौरी लाल प्याज', 'perishable', 'kg', 32, 'Sample Reference: Indore Onion Yard Bulletin (Demo)', '2026-12-14', 1);
  insertCrop.run('crop-wheat', 'MP Sharbati Wheat', 'शरबती गेहूं', 'grain_pulse', 'quintal', 31, 'Sample Reference: Dewas-Indore Grain Yard (Demo)', '2026-12-14', 1);
  insertCrop.run('crop-chilli', 'Green Chilli', 'हरी मिर्च', 'perishable', 'kg', 44, 'Sample Reference: Choithram Mandi Bulletin (Demo)', '2026-12-14', 1);
  insertCrop.run('crop-soybean', 'Malwa Soybean', 'मालवा सोयाबीन', 'grain_pulse', 'quintal', 47, 'Sample Reference: Indore Oilseed Yard (Demo)', '2026-12-14', 1);

  const insertChecklist = db.prepare(`
    INSERT INTO grading_checklists (id, crop_id, crop_name_en, criteria_json, max_moisture_percent, max_defect_percent)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertChecklist.run('chk-tomato', 'crop-tomato', 'Desi Tomato', JSON.stringify(['Firm skin & uniform red ripening', 'No black spots or split skin', 'Clean green calyx intact']), 94, 3);
  insertChecklist.run('chk-onion', 'crop-onion', 'Indore Red Onion', JSON.stringify(['Dry outer papery skin', 'Zero neck rot or sprouting', 'Uniform 45-65mm bulb diameter']), 14, 4);
  insertChecklist.run('chk-wheat', 'crop-wheat', 'MP Sharbati Wheat', JSON.stringify(['Golden amber grain lustre', 'Moisture below 12%', 'Foreign matter < 1%']), 12, 2);
  insertChecklist.run('chk-chilli', 'crop-chilli', 'Green Chilli', JSON.stringify(['Crisp glossy green pods', 'Stalks intact, zero bruising']), 85, 3);
  insertChecklist.run('chk-soybean', 'crop-soybean', 'Malwa Soybean', JSON.stringify(['Uniform cream-gold bean colour', 'Moisture <= 11%', 'Zero insect-bored kernels']), 11, 2);

  const insertListing = db.prepare(`
    INSERT INTO listings (id, farmer_id, crop_id, quantity_kg, available_kg, unit, price_per_kg_inr, grade, village, district, harvest_date, photo_url, description, ai_demo_grading_json, status, moderation_note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertListing.run(
    'list-tomato-1',
    'user-farmer-1',
    'crop-tomato',
    800,
    550,
    'kg',
    28,
    'A+',
    'Sanwer',
    'Indore',
    '2026-12-14',
    '/src/assets/images/crop_tomato_crate_1797263067553.jpg',
    'Freshly picked morning batch from Sanwer drip-irrigated plot. Sorted in 20 kg ventilated crates.',
    JSON.stringify(evaluateDemoAiGrading({ cropNameEn: 'Desi Tomato', moistureOk: true, uniformColor: true, noPestDamage: true, cleanSorting: true, hasPhoto: true })),
    'active',
    'Approved for marketplace after photo & FPO check',
    iso(-18),
  );

  insertListing.run(
    'list-onion-1',
    'user-farmer-2',
    'crop-onion',
    1500,
    1500,
    'kg',
    34,
    'A',
    'Depalpur',
    'Indore',
    '2026-12-12',
    '/src/assets/images/crop_onion_sacks_1797263068814.jpg',
    'Well-cured Malwa red onions stored in ventilated shade shed. Suitable for wholesale retail packs.',
    JSON.stringify(evaluateDemoAiGrading({ cropNameEn: 'Indore Red Onion', moistureOk: true, uniformColor: true, noPestDamage: true, cleanSorting: false, hasPhoto: true })),
    'active',
    'Approved',
    iso(-24),
  );

  insertListing.run(
    'list-wheat-1',
    'user-farmer-1',
    'crop-wheat',
    2500,
    2500,
    'quintal',
    33,
    'A+',
    'Sanwer',
    'Indore',
    '2026-12-08',
    '/src/assets/images/crop_sharbati_wheat_1797263070188.jpg',
    'Cleaned Sharbati wheat packed in 50 kg jute bags. Moisture tested at 10.8% on farm meter.',
    JSON.stringify(evaluateDemoAiGrading({ cropNameEn: 'MP Sharbati Wheat', moistureOk: true, uniformColor: true, noPestDamage: true, cleanSorting: true, hasPhoto: true })),
    'active',
    'Approved',
    iso(-40),
  );

  insertListing.run(
    'list-chilli-1',
    'user-farmer-2',
    'crop-chilli',
    400,
    400,
    'kg',
    46,
    'A',
    'Depalpur',
    'Indore',
    '2026-12-14',
    '/src/assets/images/crop_green_chilli_1797263069079.jpg',
    'Morning harvest green chillies packed in bamboo baskets. Crisp pods with intact stems.',
    JSON.stringify(evaluateDemoAiGrading({ cropNameEn: 'Green Chilli', moistureOk: true, uniformColor: true, noPestDamage: true, cleanSorting: false, hasPhoto: true })),
    'active',
    'Approved',
    iso(-8),
  );

  insertListing.run(
    'list-soybean-1',
    'user-farmer-1',
    'crop-soybean',
    1800,
    1800,
    'quintal',
    49,
    'A',
    'Sanwer',
    'Indore',
    '2026-12-05',
    '/src/assets/images/crop_soybean_golden_1797263070200.jpg',
    'Machine-cleaned golden Malwa soybean lot ready for oil mill or wholesale procurement.',
    JSON.stringify(evaluateDemoAiGrading({ cropNameEn: 'Malwa Soybean', moistureOk: true, uniformColor: true, noPestDamage: false, cleanSorting: true, hasPhoto: true })),
    'pending_review',
    'Awaiting admin listing moderation',
    iso(-4),
  );

  db.prepare('INSERT INTO platform_config (id, config_json, updated_at) VALUES (1, ?, ?)').run(
    JSON.stringify(DEFAULT_PLATFORM_CONFIG),
    iso(-24),
  );

  // Seed 2 realistic connected orders so Buyer/Farmer/Ops/Admin immediately see live data
  const insertOrder = db.prepare(`
    INSERT INTO orders (
      id, idempotency_key, listing_id, crop_name_en, crop_name_hi, category,
      farmer_id, buyer_id, field_agent_id, driver_id, vehicle_number,
      delivery_mode, delivery_address, status, payout_status, pricing_json,
      payment_sandbox_ref, payment_paid_at, verified_weight_kg, verified_grade,
      verification_note, pickup_scheduled_at, pickup_proof_url, pickup_proof_note,
      delivery_proof_url, delivery_proof_note, inspection_window_hours,
      inspection_ends_at, payout_target_at, buyer_rating, buyer_review, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertEvent = db.prepare(`
    INSERT INTO order_events (id, order_id, from_status, to_status, actor_id, actor_name, actor_role, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Order 1: Completed tomato order with payout released
  const pricing1 = computeOrderPricing(250, 28, 'settu_delivery', DEFAULT_PLATFORM_CONFIG);
  insertOrder.run(
    'ORD-1001',
    'seed-ord-1001',
    'list-tomato-1',
    'Desi Tomato',
    'देसी टमाटर',
    'perishable',
    'user-farmer-1',
    'user-buyer-1',
    'user-agent-1',
    'user-driver-1',
    'MP-09-GE-4821',
    'settu_delivery',
    'Shop 14, Choithram Fruit & Vegetable Mandi, Indore',
    'COMPLETED',
    'RELEASED_DEMO',
    JSON.stringify(pricing1),
    'SANDBOX-PAY-90121',
    iso(-30),
    252,
    'A+',
    'Weighed 252 kg across 12 crates; firmness and colour confirmed A+.',
    iso(-27),
    '/src/assets/images/crop_tomato_crate_1797263067553.jpg',
    'Loaded 12 sealed crates at Sanwer collection point.',
    '/src/assets/images/crop_tomato_crate_1797263067553.jpg',
    'Delivered at Choithram Mandi Gate 2.',
    6,
    iso(-18),
    iso(-17),
    5,
    'Zero bruising, crisp morning arrival.',
    iso(-31),
    iso(-16),
  );
  insertEvent.run('evt-1001-1', 'ORD-1001', null, 'PAYMENT_PENDING', 'user-buyer-1', 'Vikram Agarwal (Malwa Fresh Mart)', 'buyer', 'Order placed for 250 kg Desi Tomato', iso(-31));
  insertEvent.run('evt-1001-2', 'ORD-1001', 'PAYMENT_PENDING', 'AWAITING_FARMER_CONFIRMATION', 'user-buyer-1', 'Vikram Agarwal (Malwa Fresh Mart)', 'buyer', 'Sandbox payment confirmed (SANDBOX-PAY-90121)', iso(-30));
  insertEvent.run('evt-1001-3', 'ORD-1001', 'AWAITING_FARMER_CONFIRMATION', 'CONFIRMED_BY_FARMER', 'user-farmer-1', 'Ramesh Patidar', 'farmer', 'Farmer confirmed crate readiness', iso(-29));
  insertEvent.run('evt-1001-4', 'ORD-1001', 'CONFIRMED_BY_FARMER', 'AGENT_VERIFIED', 'user-agent-1', 'Mahesh Verma', 'field_agent', 'Verified 252 kg and Grade A+', iso(-28));
  insertEvent.run('evt-1001-5', 'ORD-1001', 'AGENT_VERIFIED', 'PICKUP_ASSIGNED', 'user-admin-1', 'Ananya Sharma', 'admin', 'Assigned Suresh Yadav (MP-09-GE-4821)', iso(-27));
  insertEvent.run('evt-1001-6', 'ORD-1001', 'PICKUP_ASSIGNED', 'DELIVERED', 'user-driver-1', 'Suresh Yadav', 'driver', 'Delivered to Choithram Mandi', iso(-24));
  insertEvent.run('evt-1001-7', 'ORD-1001', 'DELIVERED', 'COMPLETED', 'user-buyer-1', 'Vikram Agarwal (Malwa Fresh Mart)', 'buyer', 'Buyer accepted delivery and demo payout released', iso(-16));

  // Order 2: Active order awaiting farmer confirmation
  const pricing2 = computeOrderPricing(300, 34, 'settu_delivery', DEFAULT_PLATFORM_CONFIG);
  insertOrder.run(
    'ORD-1002',
    'seed-ord-1002',
    'list-onion-1',
    'Indore Red Onion',
    'इंदौरी लाल प्याज',
    'perishable',
    'user-farmer-2',
    'user-buyer-1',
    null,
    null,
    null,
    'settu_delivery',
    'Shop 14, Choithram Fruit & Vegetable Mandi, Indore',
    'AWAITING_FARMER_CONFIRMATION',
    'NOT_ELIGIBLE',
    JSON.stringify(pricing2),
    'SANDBOX-PAY-90188',
    iso(-2),
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    6,
    null,
    null,
    null,
    null,
    iso(-2),
    iso(-2),
  );
  insertEvent.run('evt-1002-1', 'ORD-1002', null, 'PAYMENT_PENDING', 'user-buyer-1', 'Vikram Agarwal (Malwa Fresh Mart)', 'buyer', 'Order placed for 300 kg Indore Red Onion', iso(-2));
  insertEvent.run('evt-1002-2', 'ORD-1002', 'PAYMENT_PENDING', 'AWAITING_FARMER_CONFIRMATION', 'user-buyer-1', 'Vikram Agarwal (Malwa Fresh Mart)', 'buyer', 'Sandbox payment confirmed (SANDBOX-PAY-90188)', iso(-2));

  db.prepare(`
    INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, summary, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `aud-${crypto.randomUUID().slice(0, 8)}`,
    'user-admin-1',
    'Ananya Sharma',
    'admin',
    'SEED_INITIALIZED',
    'system',
    'settu-indore',
    'Initialized Indore pilot demo dataset (2 farmers, 2 buyers, 1 agent, 1 driver, 5 crop listings, 2 sample orders).',
    iso(-2),
  );
}
