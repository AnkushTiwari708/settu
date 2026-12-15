import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Sprout,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import type { Order, OrderStatus, PayoutStatus, PublicUser } from '../shared/types.ts';
import { api, type BootstrapPayload, type DemoAccountSummary } from '../lib/api.ts';

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatOrderStatusLabel(status: OrderStatus): string {
  const labels: Record<OrderStatus, string> = {
    PAYMENT_PENDING: 'Payment Pending',
    AWAITING_FARMER_CONFIRMATION: 'Awaiting Farmer Confirmation',
    CONFIRMED_BY_FARMER: 'Confirmed by Farmer',
    AGENT_VERIFIED: 'Quality & Weight Verified',
    PICKUP_ASSIGNED: 'Pickup Assigned',
    PICKED_UP: 'Picked Up',
    IN_TRANSIT: 'In Transit',
    DELIVERED: 'Delivered',
    INSPECTION_WINDOW: 'Inspection Window Active',
    BUYER_ACCEPTED: 'Buyer Accepted',
    COMPLETED: 'Order Completed',
    FARMER_REJECTED: 'Farmer Rejected',
    CANCELLED_BY_BUYER: 'Cancelled by Buyer',
    WEIGHT_MISMATCH: 'Weight / Grade Mismatch',
    DISPUTE_OPEN: 'Dispute Open',
    DISPUTE_RESOLVED_RELEASED: 'Dispute Resolved (Paid)',
    DISPUTE_RESOLVED_REFUNDED: 'Dispute Resolved (Refunded)',
  };
  return labels[status] ?? status;
}

export function formatPayoutLabel(status: PayoutStatus): string {
  const labels: Record<PayoutStatus, string> = {
    NOT_ELIGIBLE: 'Pending Delivery Acceptance',
    SCHEDULED_24H: 'Scheduled (24h Target)',
    PAUSED_DISPUTE: 'Paused (Active Dispute)',
    RELEASED_DEMO: 'Released (DEMO)',
    REFUNDED_TO_BUYER_DEMO: 'Refunded to Buyer (DEMO)',
  };
  return labels[status] ?? status;
}

export function StatusText({
  status,
  tone,
  label,
}: {
  status?: OrderStatus;
  tone?: 'success' | 'warning' | 'danger' | 'neutral';
  label?: string;
}) {
  const resolvedLabel = label ?? (status ? formatOrderStatusLabel(status) : '');
  const resolvedTone =
    tone ??
    (status === 'COMPLETED' || status === 'BUYER_ACCEPTED' || status === 'DISPUTE_RESOLVED_RELEASED'
      ? 'success'
      : status === 'DISPUTE_OPEN' ||
          status === 'WEIGHT_MISMATCH' ||
          status === 'FARMER_REJECTED' ||
          status === 'CANCELLED_BY_BUYER' ||
          status === 'DISPUTE_RESOLVED_REFUNDED'
        ? 'danger'
        : status === 'PAYMENT_PENDING' ||
            status === 'AWAITING_FARMER_CONFIRMATION' ||
            status === 'INSPECTION_WINDOW'
          ? 'warning'
          : 'neutral');

  const colorClass =
    resolvedTone === 'success'
      ? 'text-[var(--status-success)]'
      : resolvedTone === 'warning'
        ? 'text-[var(--status-warning)]'
        : resolvedTone === 'danger'
          ? 'text-[var(--status-danger)]'
          : 'text-[var(--text-secondary)]';

  const Icon =
    resolvedTone === 'success'
      ? CheckCircle2
      : resolvedTone === 'danger'
        ? XCircle
        : resolvedTone === 'warning'
          ? AlertTriangle
          : Clock;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${colorClass}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{resolvedLabel}</span>
    </span>
  );
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-[var(--bg-subtle)] text-[var(--text-muted)] ${className}`}
      >
        <Sprout className="h-8 w-8 mb-1.5 opacity-70" aria-hidden="true" />
        <span className="text-xs px-3 text-center truncate max-w-full">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function OrderTimeline({ order }: { order: Order }) {
  const milestones: Array<{ key: OrderStatus; label: string }> = [
    { key: 'PAYMENT_PENDING', label: 'Order Placed' },
    { key: 'AWAITING_FARMER_CONFIRMATION', label: 'Paid (Sandbox)' },
    { key: 'CONFIRMED_BY_FARMER', label: 'Farmer Confirmed' },
    { key: 'AGENT_VERIFIED', label: 'Agent Verified' },
    { key: 'PICKUP_ASSIGNED', label: 'Pickup Assigned' },
    { key: 'PICKED_UP', label: 'Picked Up' },
    { key: 'INSPECTION_WINDOW', label: `${order.inspectionWindowHours}h Inspection` },
    { key: 'COMPLETED', label: 'Completed' },
  ];

  const reached = new Set(order.events.map((e) => e.toStatus));
  reached.add(order.status);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {milestones.map((m, idx) => {
          const isDone = reached.has(m.key);
          const isCurrent = order.status === m.key;
          return (
            <div
              key={m.key}
              className={`rounded-lg border px-3 py-2 text-xs transition-colors ${
                isCurrent
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                  : isDone
                    ? 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-transparent text-[var(--text-muted)]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono-tabular">0{idx + 1}</span>
                {isDone && <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0" aria-hidden="true" />}
              </div>
              <div className="mt-1 truncate">{m.label}</div>
            </div>
          );
        })}
      </div>

      <div className="border-t border-[var(--border-hairline)] pt-3 space-y-2">
        <div className="text-xs font-medium text-[var(--text-muted)]">Order Activity Log</div>
        <ol className="space-y-2">
          {order.events.map((ev) => (
            <li key={ev.id} className="flex items-start justify-between gap-3 text-xs">
              <div className="min-w-0">
                <span className="font-medium text-[var(--text-primary)]">{formatOrderStatusLabel(ev.toStatus)}</span>
                <span className="text-[var(--text-muted)]"> · {ev.actorName} ({ev.actorRole})</span>
                <p className="text-[var(--text-secondary)] mt-0.5">{ev.note}</p>
              </div>
              <span className="font-mono-tabular text-[var(--text-muted)] shrink-0">
                {new Date(ev.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function AuthModal({
  open,
  onClose,
  demoAccounts,
  onAuthenticated,
}: {
  open: boolean;
  onClose: () => void;
  demoAccounts: DemoAccountSummary[];
  onAuthenticated: (token: string, user: PublicUser, bootstrap?: BootstrapPayload) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('vikram.buyer@settu.demo');
  const [password, setPassword] = useState('SettuDemo@2026');
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regRole, setRegRole] = useState<'farmer' | 'buyer'>('buyer');
  const [regVillage, setRegVillage] = useState('Sanwer');
  const [regDistrict, setRegDistrict] = useState('Indore');
  const [regLang, setRegLang] = useState<'hi' | 'en'>('en');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(identifier, password);
      onAuthenticated(res.token, res.user, res.bootstrap);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.register({
        name: regName,
        phone: regPhone,
        email: regEmail,
        password: regPassword,
        role: regRole,
        village: regVillage,
        district: regDistrict,
        preferredLang: regLang,
      });
      onAuthenticated(res.token, res.user, res.bootstrap);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  }

  async function quickDemoSignIn(account: DemoAccountSummary) {
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(account.email, 'SettuDemo@2026');
      onAuthenticated(res.token, res.user, res.bootstrap);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo sign-in failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-dialog-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xl max-h-[90vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <h2 id="auth-dialog-title" className="text-lg font-semibold">
              {mode === 'login' ? 'Sign in to Settu' : 'Create Farmer or Buyer Account'}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Server-verified session · Role permissions enforced on API
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg mt-4">
          <button
            type="button"
            onClick={() => { setMode('login'); setError(null); }}
            className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'login'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setError(null); }}
            className={`flex-1 py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'register'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Register Account
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2.5 text-xs text-[var(--status-danger)]" role="alert">
            {error}
          </div>
        )}

        {mode === 'login' ? (
          <form onSubmit={handleLoginSubmit} className="mt-4 space-y-3">
            <div>
              <label htmlFor="login-identifier" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Phone or Email
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] font-medium text-sm transition-colors disabled:opacity-60"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>

            <div className="pt-4 border-t border-[var(--border-hairline)]">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-2">
                <span>Demo Role Quick-Sign-In (Indore Pilot)</span>
                <span className="font-mono-tabular">SettuDemo@2026</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={loading}
                    onClick={() => quickDemoSignIn(acc)}
                    className="text-left rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--accent-primary)] px-3 py-2 transition-colors"
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{acc.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5">
                      <span className="capitalize">{acc.role.replace('_', ' ')}</span>
                      <span aria-hidden="true">·</span>
                      <span>{acc.village}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-role" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Account Type
                </label>
                <select
                  id="reg-role"
                  value={regRole}
                  onChange={(e) => {
                    const role = e.target.value as 'farmer' | 'buyer';
                    setRegRole(role);
                    setRegLang(role === 'farmer' ? 'hi' : 'en');
                  }}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
                >
                  <option value="buyer">Buyer (खरीदार)</option>
                  <option value="farmer">Farmer (किसान)</option>
                </select>
              </div>
              <div>
                <label htmlFor="reg-lang" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Preferred Language
                </label>
                <select
                  id="reg-lang"
                  value={regLang}
                  onChange={(e) => setRegLang(e.target.value as 'hi' | 'en')}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
                >
                  <option value="en">English</option>
                  <option value="hi">हिन्दी (Hindi)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="reg-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Full Name
              </label>
              <input
                id="reg-name"
                type="text"
                required
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="e.g. Rajesh Patidar"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-phone" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  10-Digit Mobile
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  required
                  pattern="[6-9][0-9]{9}"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="9826099999"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Email Address
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-village" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Village / Locality
                </label>
                <input
                  id="reg-village"
                  type="text"
                  required
                  value={regVillage}
                  onChange={(e) => setRegVillage(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label htmlFor="reg-district" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  District
                </label>
                <input
                  id="reg-district"
                  type="text"
                  required
                  value={regDistrict}
                  onChange={(e) => setRegDistrict(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Password (min 8 characters)
              </label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] font-medium text-sm transition-colors disabled:opacity-60"
            >
              {loading ? 'Creating account...' : 'Create Account'}
            </button>
          </form>
        )}

        <div className="mt-4 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
          <span>Prototype authentication — do not submit real Aadhaar, PAN, or bank credentials.</span>
        </div>
      </div>
    </div>
  );
}

export function KycAndLogisticsSummary({ order }: { order: Order }) {
  return (
    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 text-xs space-y-1.5">
      <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
        <Truck className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
        <span>
          {order.deliveryMode === 'self_pickup' ? 'Buyer Self-Pickup' : 'Settu Managed Delivery'} · {order.deliveryAddress}
        </span>
      </div>
      <div className="text-[var(--text-secondary)] flex flex-wrap gap-x-4 gap-y-1">
        <span>
          Agent Check:{' '}
          {order.verifiedWeightKg !== null
            ? `${order.verifiedWeightKg} kg · Grade ${order.verifiedGrade}`
            : 'Pending'}
        </span>
        <span>
          Driver: {order.driverName ? `${order.driverName} (${order.vehicleNumber})` : 'Not assigned yet'}
        </span>
        <span>
          Inspection Window: {order.inspectionWindowHours}h ({order.category === 'perishable' ? 'Perishable' : 'Grain/Pulse'})
        </span>
      </div>
    </div>
  );
}
