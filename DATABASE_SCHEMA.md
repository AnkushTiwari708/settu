# Settu Database Schema (`node:sqlite`)

All tables are defined in `server/db.ts` with `PRAGMA foreign_keys = ON`.

- `users`: `id`, `name`, `phone` (UNIQUE), `email` (UNIQUE), `password_hash`, `role` (`farmer|buyer|field_agent|driver|admin`), `kyc_status`, `kyc_note`, `village`, `district`, `preferred_lang`, `rating`, `rating_count`, `created_at`.
- `sessions`: `id`, `user_id` (FK -> `users.id`), `expires_at`, `revoked`, `created_at`.
- `crops_catalog`: `id`, `name_en`, `name_hi`, `category` (`perishable|grain_pulse`), `default_unit`, `sample_mandi_ref_price`, `sample_price_source`, `sample_price_date`, `active`.
- `grading_checklists`: `id`, `crop_id` (FK), `crop_name_en`, `criteria_json`, `max_moisture_percent`, `max_defect_percent`.
- `listings`: `id`, `farmer_id` (FK), `crop_id` (FK), `quantity_kg`, `available_kg`, `unit`, `price_per_kg_inr`, `grade`, `village`, `district`, `harvest_date`, `photo_url`, `description`, `ai_demo_grading_json`, `status`, `moderation_note`, `created_at`.
- `offers`: `id`, `listing_id` (FK), `farmer_id` (FK), `buyer_id` (FK), `quantity_kg`, `offered_price_per_kg_inr`, `counter_price_per_kg_inr`, `status`, `note`, `updated_at`, `created_at`.
- `orders`: `id`, `idempotency_key` (UNIQUE), `listing_id` (FK), `crop_name_en`, `crop_name_hi`, `category`, `farmer_id` (FK), `buyer_id` (FK), `field_agent_id` (FK), `driver_id` (FK), `vehicle_number`, `delivery_mode`, `delivery_address`, `status`, `payout_status`, `pricing_json`, `payment_sandbox_ref`, `payment_paid_at`, `verified_weight_kg`, `verified_grade`, `verification_note`, `pickup_scheduled_at`, `pickup_proof_url`, `pickup_proof_note`, `delivery_proof_url`, `delivery_proof_note`, `inspection_window_hours`, `inspection_ends_at`, `payout_target_at`, `buyer_rating`, `buyer_review`, `created_at`, `updated_at`.
- `order_events`: Chronological state transition audit trail per order (`id`, `order_id`, `from_status`, `to_status`, `actor_id`, `actor_name`, `actor_role`, `note`, `created_at`).
- `disputes`: `id`, `order_id` (UNIQUE FK), `raised_by_id`, `raised_by_name`, `reason`, `evidence_note`, `evidence_photo_url`, `status`, `resolution_note`, `resolved_by_name`, `created_at`, `resolved_at`.
- `platform_config`: Singleton configuration row (`id=1`, `config_json`, `updated_at`).
- `audit_logs`: Immutable administrative and workflow audit records.
- `uploads`: Metadata for magic-byte validated uploaded produce/proof images.
