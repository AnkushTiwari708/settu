import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Scale,
  Settings,
  ShieldAlert,
  Truck,
  Upload,
  Users,
} from 'lucide-react';
import type {
  AdminAnalytics,
  AuditLogEntry,
  CropCatalogItem,
  GradingChecklist,
  Listing,
  Order,
  PlatformConfig,
  ProduceGrade,
  PublicUser,
} from '../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatInr, formatOrderStatusLabel, formatPayoutLabel, ImageWithFallback, StatusText } from './ui.tsx';

export function AdminOpsWorkspace({
  user,
  crops,
  checklists,
  listings,
  orders,
  config,
  analytics,
  users,
  auditLogs,
  onRefresh,
  onNotify,
  onOpenAuth,
}: {
  user: PublicUser | null;
  crops: CropCatalogItem[];
  checklists: GradingChecklist[];
  listings: Listing[];
  orders: Order[];
  config: PlatformConfig;
  analytics: AdminAnalytics | null;
  users: PublicUser[];
  auditLogs: AuditLogEntry[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onOpenAuth: () => void;
}) {
  const isOpsRole = user && ['admin', 'field_agent', 'driver'].includes(user.role);
  const [section, setSection] = useState<
    'analytics' | 'verification' | 'logistics' | 'disputes' | 'moderation' | 'catalog' | 'audit'
  >(
    user?.role === 'field_agent'
      ? 'verification'
      : user?.role === 'driver'
        ? 'logistics'
        : 'analytics',
  );

  useEffect(() => {
    if (user?.role === 'field_agent') setSection('verification');
    else if (user?.role === 'driver') setSection('logistics');
    else if (user?.role === 'admin') setSection('analytics');
  }, [user?.role]);

  // Field Agent weighment form state keyed by orderId
  const [weightInputs, setWeightInputs] = useState<Record<string, string>>({});
  const [gradeInputs, setGradeInputs] = useState<Record<string, ProduceGrade>>({});
  const [verifyNotes, setVerifyNotes] = useState<Record<string, string>>({});

  // Logistics assignment & proof state
  const [driverInputs, setDriverInputs] = useState<Record<string, string>>({});
  const [vehicleInputs, setVehicleInputs] = useState<Record<string, string>>({});
  const [proofUrls, setProofUrls] = useState<Record<string, string>>({});
  const [proofNotes, setProofNotes] = useState<Record<string, string>>({});

  // Dispute resolution note
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});

  // New crop catalogue form
  const [newCropEn, setNewCropEn] = useState('');
  const [newCropHi, setNewCropHi] = useState('');
  const [newCropCat, setNewCropCat] = useState<'perishable' | 'grain_pulse'>('perishable');
  const [newCropPrice, setNewCropPrice] = useState('30');
  const [newCropSource, setNewCropSource] = useState('Sample Reference: Choithram Mandi Bulletin (Demo)');

  // Platform config draft
  const [cfgDraft, setCfgDraft] = useState<PlatformConfig>(config);

  const drivers = useMemo(() => users.filter((u) => u.role === 'driver'), [users]);
  const disputeOrders = useMemo(() => orders.filter((o) => o.dispute !== null), [orders]);

  if (!isOpsRole) {
    return (
      <section className="max-w-3xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">Operations & Admin Console</h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
            Sign in as an Operations Admin, Field Agent, or Driver to verify produce weight/grade, assign pickups, upload delivery proofs, moderate listings, and resolve disputes.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-sm font-medium"
          >
            Sign In to Operations Console
          </button>
        </div>
      </section>
    );
  }

  async function handleExportCsv() {
    try {
      const csv = await api.exportCsv();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'settu-orders-export.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('Orders CSV exported.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed', 'error');
    }
  }

  async function handleVerifyOrder(order: Order, overrideMismatch = false) {
    try {
      const res = await api.agentVerify(order.id, {
        verifiedWeightKg: Number(weightInputs[order.id] ?? order.pricing.quantityKg),
        verifiedGrade: gradeInputs[order.id] ?? order.listedGrade,
        verificationNote: verifyNotes[order.id] ?? 'Field weighbridge & moisture check recorded.',
        overrideMismatch,
      });
      onNotify(
        res.mismatch.mismatch && !overrideMismatch
          ? `Mismatch flagged on ${order.id}: ${res.mismatch.reason}`
          : `${order.id} verified and ready for pickup assignment.`,
        res.mismatch.mismatch && !overrideMismatch ? 'error' : 'success',
      );
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Verification failed', 'error');
    }
  }

  async function handleProofUpload(orderId: string, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await api.uploadImage(file);
      setProofUrls((p) => ({ ...p, [orderId]: res.url }));
      onNotify('Proof image uploaded', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  }

  async function handleLogistics(
    order: Order,
    action: 'assign_pickup' | 'confirm_pickup' | 'mark_in_transit' | 'confirm_delivery',
  ) {
    try {
      await api.updateLogistics(order.id, {
        action,
        driverId: driverInputs[order.id] ?? drivers[0]?.id ?? 'user-driver-1',
        vehicleNumber: vehicleInputs[order.id] ?? 'MP-09-GE-4821',
        proofUrl: proofUrls[order.id] ?? '/src/assets/images/crop_tomato_crate_1797263067553.jpg',
        note: proofNotes[order.id] ?? '',
      });
      onNotify(`Updated logistics (${action}) for ${order.id}.`, 'success');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Logistics update failed', 'error');
    }
  }

  const navItems: Array<{
    key: typeof section;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    roles: PublicUser['role'][];
  }> = [
    { key: 'analytics', label: 'Analytics & Orders', icon: BarChart3, roles: ['admin'] },
    { key: 'verification', label: 'Field Verification', icon: Scale, roles: ['admin', 'field_agent'] },
    { key: 'logistics', label: 'Pickup & Delivery', icon: Truck, roles: ['admin', 'driver'] },
    { key: 'disputes', label: 'Disputes & Payouts', icon: ShieldAlert, roles: ['admin'] },
    { key: 'moderation', label: 'KYC & Moderation', icon: Users, roles: ['admin'] },
    { key: 'catalog', label: 'Catalog & Config', icon: Settings, roles: ['admin'] },
    { key: 'audit', label: 'Audit Logs', icon: FileText, roles: ['admin'] },
  ];

  const visibleNav = navItems.filter((item) => item.roles.includes(user.role));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Sidebar */}
      <aside className="lg:col-span-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-2">
        <div className="px-2 pb-2 border-b border-[var(--border-hairline)]">
          <div className="text-xs text-[var(--text-muted)] capitalize">{user.role.replace('_', ' ')} Console</div>
          <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{user.name}</div>
        </div>
        <nav className="space-y-1" aria-label="Operations navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-2.5 transition-colors ${
                  section === item.key
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="lg:col-span-9 space-y-6">
        {/* ANALYTICS & ORDERS */}
        {section === 'analytics' && user.role === 'admin' && analytics && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold text-[var(--text-primary)]">Operations Analytics</h1>
                <p className="text-xs text-[var(--text-muted)]">Live SQLite records across Indore marketplace</p>
              </div>
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium inline-flex items-center gap-2 hover:border-[var(--accent-primary)]"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Export Orders CSV</span>
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <div className="text-xs text-[var(--text-muted)]">Total Users</div>
                <div className="text-2xl font-bold font-mono-tabular mt-1">{analytics.totalUsers}</div>
                <div className="text-xs text-[var(--text-secondary)] mt-0.5">{analytics.verifiedUsers} KYC verified</div>
              </div>
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <div className="text-xs text-[var(--text-muted)]">Active Listings</div>
                <div className="text-2xl font-bold font-mono-tabular mt-1">{analytics.activeListings}</div>
                <div className="text-xs text-[var(--status-warning)] mt-0.5">{analytics.pendingListings} awaiting approval</div>
              </div>
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <div className="text-xs text-[var(--text-muted)]">Order GMV</div>
                <div className="text-2xl font-bold font-mono-tabular mt-1">{formatInr(analytics.grossMerchandiseValueInr)}</div>
                <div className="text-xs text-[var(--text-secondary)] mt-0.5">{analytics.totalOrders} total orders</div>
              </div>
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <div className="text-xs text-[var(--text-muted)]">Platform Fees</div>
                <div className="text-2xl font-bold font-mono-tabular mt-1">{formatInr(analytics.totalPlatformFeesInr)}</div>
                <div className="text-xs text-[var(--status-danger)] mt-0.5">{analytics.openDisputes} open disputes</div>
              </div>
            </div>

            {/* Orders by State Chart */}
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Orders by Workflow State</h2>
              <div className="space-y-2.5">
                {analytics.ordersByState.map((row) => {
                  const pct = Math.max(8, Math.round((row.count / Math.max(1, analytics.totalOrders)) * 100));
                  return (
                    <div key={row.status} className="grid grid-cols-12 items-center gap-3 text-xs">
                      <div className="col-span-5 sm:col-span-4 truncate text-[var(--text-secondary)]">
                        {formatOrderStatusLabel(row.status)}
                      </div>
                      <div className="col-span-5 sm:col-span-6 h-3 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                        <div className="h-full bg-[var(--accent-primary)] rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="col-span-2 text-right font-mono-tabular font-semibold">{row.count}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* All Orders Table */}
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Order</th>
                    <th className="py-3 px-4 font-medium">Produce</th>
                    <th className="py-3 px-4 font-medium">Parties</th>
                    <th className="py-3 px-4 font-medium text-right">Value</th>
                    <th className="py-3 px-4 font-medium">State</th>
                    <th className="py-3 px-4 font-medium">Payout</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-[var(--bg-subtle)]/50">
                      <td className="py-3 px-4 font-mono-tabular font-semibold">{o.id}</td>
                      <td className="py-3 px-4">
                        {o.cropNameEn} · <span className="font-mono-tabular">{o.pricing.quantityKg} kg</span>
                      </td>
                      <td className="py-3 px-4 text-[var(--text-secondary)]">
                        {o.farmerName} → {o.buyerName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular">{formatInr(o.pricing.totalBuyerPayableInr)}</td>
                      <td className="py-3 px-4">
                        <StatusText status={o.status} />
                      </td>
                      <td className="py-3 px-4 text-[var(--text-secondary)]">{formatPayoutLabel(o.payoutStatus)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* FIELD AGENT WEIGHMENT & QUALITY VERIFICATION */}
        {section === 'verification' && (
          <div className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-[var(--text-primary)]">Field Agent Quality & Weighment Queue</h1>
              <p className="text-xs text-[var(--text-muted)]">
                Verify actual weight (tolerance ±{config.weightTolerancePercent}%) and produce grade before pickup dispatch.
              </p>
            </div>
            {orders.filter((o) => ['CONFIRMED_BY_FARMER', 'WEIGHT_MISMATCH', 'AGENT_VERIFIED'].includes(o.status)).length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
                No orders currently waiting for Field Agent weighment verification.
              </div>
            ) : (
              orders
                .filter((o) => ['CONFIRMED_BY_FARMER', 'WEIGHT_MISMATCH', 'AGENT_VERIFIED'].includes(o.status))
                .map((order) => (
                  <div key={order.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm">
                          <span className="font-mono-tabular">{order.id}</span> · {order.cropNameEn} ({order.pricing.quantityKg} kg ordered)
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">Farmer: {order.farmerName}</div>
                      </div>
                      <StatusText status={order.status} />
                    </div>
                    {order.verificationNote && (
                      <div className="text-xs text-[var(--status-warning)]">{order.verificationNote}</div>
                    )}
                    {(order.status === 'CONFIRMED_BY_FARMER' || order.status === 'WEIGHT_MISMATCH') && (
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                        <div>
                          <label className="block text-xs text-[var(--text-muted)] mb-1">Verified Weight (kg)</label>
                          <input
                            type="number"
                            value={weightInputs[order.id] ?? String(order.pricing.quantityKg)}
                            onChange={(e) => setWeightInputs((p) => ({ ...p, [order.id]: e.target.value }))}
                            className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[var(--text-muted)] mb-1">
                            Verified Grade (Listed: {order.listedGrade})
                          </label>
                          <select
                            value={gradeInputs[order.id] ?? order.listedGrade}
                            onChange={(e) => setGradeInputs((p) => ({ ...p, [order.id]: e.target.value as ProduceGrade }))}
                            className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm"
                          >
                            <option value="A+">A+</option>
                            <option value="A">A</option>
                            <option value="B">B</option>
                            <option value="C">C</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs text-[var(--text-muted)] mb-1">Inspection Note</label>
                          <input
                            type="text"
                            placeholder="Moisture & crate count note"
                            value={verifyNotes[order.id] ?? ''}
                            onChange={(e) => setVerifyNotes((p) => ({ ...p, [order.id]: e.target.value }))}
                            className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm"
                          />
                        </div>
                        <div className="sm:col-span-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleVerifyOrder(order, false)}
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                            <span>Submit Weighment & Grade Check</span>
                          </button>
                          {order.status === 'WEIGHT_MISMATCH' && (
                            <button
                              type="button"
                              onClick={() => handleVerifyOrder(order, true)}
                              className="min-h-[42px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
                            >
                              Approve Adjusted Lot Override
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))
            )}
          </div>
        )}

        {/* PICKUP & DELIVERY LOGISTICS */}
        {section === 'logistics' && (
          <div className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-[var(--text-primary)]">Pickup Scheduling & Delivery Proofs</h1>
              <p className="text-xs text-[var(--text-muted)]">
                Assign vehicles/drivers and record pickup & delivery photographic proof.
              </p>
            </div>
            {orders.filter((o) => ['AGENT_VERIFIED', 'PICKUP_ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(o.status)).length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
                No orders currently active in pickup or transit logistics.
              </div>
            ) : (
              orders
                .filter((o) => ['AGENT_VERIFIED', 'PICKUP_ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(o.status))
                .map((order) => (
                  <div key={order.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold">
                          <span className="font-mono-tabular">{order.id}</span> · {order.cropNameEn} ({order.verifiedWeightKg ?? order.pricing.quantityKg} kg)
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {order.deliveryMode === 'self_pickup' ? 'Buyer Self-Pickup' : 'Settu Delivery'} · {order.deliveryAddress}
                        </div>
                      </div>
                      <StatusText status={order.status} />
                    </div>

                    {order.status === 'AGENT_VERIFIED' && user.role === 'admin' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                        <div>
                          <label className="block text-xs text-[var(--text-muted)] mb-1">Assign Driver</label>
                          <select
                            value={driverInputs[order.id] ?? drivers[0]?.id ?? 'user-driver-1'}
                            onChange={(e) => setDriverInputs((p) => ({ ...p, [order.id]: e.target.value }))}
                            className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm"
                          >
                            {drivers.map((d) => (
                              <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs text-[var(--text-muted)] mb-1">Vehicle Number</label>
                          <input
                            type="text"
                            value={vehicleInputs[order.id] ?? 'MP-09-GE-4821'}
                            onChange={(e) => setVehicleInputs((p) => ({ ...p, [order.id]: e.target.value }))}
                            className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm font-mono-tabular"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleLogistics(order, 'assign_pickup')}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold"
                        >
                          Assign Pickup
                        </button>
                      </div>
                    )}

                    {['PICKUP_ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(order.status) && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            placeholder="Proof note (e.g. Gate 2 handover signed)"
                            value={proofNotes[order.id] ?? ''}
                            onChange={(e) => setProofNotes((p) => ({ ...p, [order.id]: e.target.value }))}
                            className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs"
                          />
                          <label className="min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-[var(--border-hairline)] inline-flex items-center gap-2 text-xs cursor-pointer">
                            <Upload className="h-4 w-4" aria-hidden="true" />
                            <span>{proofUrls[order.id] ? 'Proof Photo Ready' : 'Upload Proof Photo (optional)'}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={(e) => handleProofUpload(order.id, e)}
                              className="sr-only"
                            />
                          </label>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {order.status === 'PICKUP_ASSIGNED' && (
                            <button
                              type="button"
                              onClick={() => handleLogistics(order, 'confirm_pickup')}
                              className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold"
                            >
                              Record Pickup Proof
                            </button>
                          )}
                          {order.status === 'PICKED_UP' && (
                            <button
                              type="button"
                              onClick={() => handleLogistics(order, 'mark_in_transit')}
                              className="min-h-[42px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
                            >
                              Mark In Transit
                            </button>
                          )}
                          {(order.status === 'PICKED_UP' || order.status === 'IN_TRANSIT') && (
                            <button
                              type="button"
                              onClick={() => handleLogistics(order, 'confirm_delivery')}
                              className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold"
                            >
                              Confirm Delivery & Start {order.inspectionWindowHours}h Inspection
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))
            )}
          </div>
        )}

        {/* DISPUTES & PAYOUT CONTROL */}
        {section === 'disputes' && user.role === 'admin' && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">Dispute Review & Payout Controls</h1>
            {disputeOrders.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
                No disputes raised across orders.
              </div>
            ) : (
              disputeOrders.map((order) => (
                <div key={order.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold">
                      <span className="font-mono-tabular">{order.id}</span> · {order.cropNameEn} ·{' '}
                      <span className="font-mono-tabular">{formatInr(order.pricing.totalBuyerPayableInr)}</span>
                    </div>
                    <StatusText
                      tone={order.dispute!.status === 'open' ? 'danger' : 'success'}
                      label={`Dispute ${order.dispute!.status.replace('_', ' ')}`}
                    />
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] space-y-1">
                    <div>Raised by: {order.dispute!.raisedByName} · Reason: <strong>{order.dispute!.reason}</strong></div>
                    <div>Evidence: {order.dispute!.evidenceNote}</div>
                    <div>Payout Status: <strong>{formatPayoutLabel(order.payoutStatus)}</strong></div>
                  </div>
                  {order.dispute!.evidencePhotoUrl && (
                    <ImageWithFallback
                      src={order.dispute!.evidencePhotoUrl}
                      alt="Dispute evidence"
                      className="h-24 w-32 rounded-lg object-cover border border-[var(--border-hairline)]"
                    />
                  )}
                  {order.dispute!.status === 'open' ? (
                    <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                      <input
                        type="text"
                        placeholder="Admin resolution note (required)..."
                        value={resolutionNotes[order.dispute!.id] ?? ''}
                        onChange={(e) => setResolutionNotes((p) => ({ ...p, [order.dispute!.id]: e.target.value }))}
                        className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.resolveDispute(
                                order.dispute!.id,
                                'release_to_farmer',
                                resolutionNotes[order.dispute!.id] || 'Verified lot within acceptable quality parameters; releasing demo payout to farmer.',
                              );
                              onNotify('Dispute resolved: Farmer payout released (DEMO).', 'success');
                              await onRefresh();
                            } catch (err) {
                              onNotify(err instanceof Error ? err.message : 'Resolution failed', 'error');
                            }
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold"
                        >
                          Release Payout to Farmer (DEMO)
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.resolveDispute(
                                order.dispute!.id,
                                'refund_to_buyer',
                                resolutionNotes[order.dispute!.id] || 'Verified spoilage/shortage; authorizing sandbox refund to buyer.',
                              );
                              onNotify('Dispute resolved: Refunded to buyer (DEMO).', 'success');
                              await onRefresh();
                            } catch (err) {
                              onNotify(err instanceof Error ? err.message : 'Resolution failed', 'error');
                            }
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-xl border border-red-300 dark:border-red-800 text-[var(--status-danger)] text-xs font-semibold"
                        >
                          Refund Buyer (DEMO)
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--text-muted)]">
                      Resolved by {order.dispute!.resolvedByName}: {order.dispute!.resolutionNote}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* KYC & LISTING MODERATION */}
        {section === 'moderation' && user.role === 'admin' && (
          <div className="space-y-6">
            <div className="space-y-3">
              <h1 className="text-xl font-bold text-[var(--text-primary)]">Listing Moderation</h1>
              {listings.map((l) => (
                <div
                  key={l.id}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3">
                    <ImageWithFallback src={l.photoUrl} alt={l.cropNameEn} className="h-14 w-16 rounded-xl object-cover shrink-0" />
                    <div>
                      <div className="text-sm font-semibold">
                        {l.cropNameEn} · {formatInr(l.pricePerKgInr)}/kg · Grade {l.grade}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {l.farmerName} ({l.village}) · <span className="font-mono-tabular">{l.availableKg} kg</span> · Status: {l.status}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {l.status !== 'active' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.moderateListing(l.id, 'active', 'Approved by Operations Admin');
                          onNotify(`${l.cropNameEn} listing approved.`, 'success');
                          await onRefresh();
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Approve</span>
                      </button>
                    )}
                    {l.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.moderateListing(l.id, 'rejected', 'Rejected during moderation review');
                          onNotify(`${l.cropNameEn} listing rejected.`, 'success');
                          await onRefresh();
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl border border-red-300 dark:border-red-800 text-[var(--status-danger)] text-xs font-medium"
                      >
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-3">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">Farmer & Buyer KYC Management</h2>
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <tr>
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Location</th>
                      <th className="py-3 px-4">KYC Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[var(--text-primary)]">{u.name}</div>
                          <div className="text-[var(--text-muted)]">{u.email}</div>
                        </td>
                        <td className="py-3 px-4 capitalize">{u.role.replace('_', ' ')}</td>
                        <td className="py-3 px-4">{u.village}, {u.district}</td>
                        <td className="py-3 px-4">
                          <StatusText
                            tone={u.kycStatus === 'verified' ? 'success' : u.kycStatus === 'rejected' ? 'danger' : 'warning'}
                            label={u.kycStatus.toUpperCase()}
                          />
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          {u.kycStatus !== 'verified' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await api.updateKyc(u.id, 'verified', 'Demo KYC verified by Admin');
                                onNotify(`KYC verified for ${u.name}`, 'success');
                                await onRefresh();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] font-medium"
                            >
                              Verify KYC
                            </button>
                          )}
                          {u.kycStatus !== 'rejected' && u.role !== 'admin' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await api.updateKyc(u.id, 'rejected', 'Demo KYC rejected');
                                onNotify(`KYC rejected for ${u.name}`, 'success');
                                await onRefresh();
                              }}
                              className="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-800 text-[var(--status-danger)]"
                            >
                              Reject
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* CATALOGUE & PLATFORM CONFIG */}
        {section === 'catalog' && user.role === 'admin' && (
          <div className="space-y-6">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">Crop Catalogue, Checklists & Config</h1>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.addCatalogItem({
                    nameEn: newCropEn,
                    nameHi: newCropHi,
                    category: newCropCat,
                    defaultUnit: newCropCat === 'perishable' ? 'kg' : 'quintal',
                    sampleMandiRefPriceInrPerKg: Number(newCropPrice),
                    samplePriceSource: newCropSource,
                    samplePriceDate: '2026-12-14',
                  });
                  setNewCropEn('');
                  setNewCropHi('');
                  onNotify('Crop added to Settu catalogue.', 'success');
                  await onRefresh();
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Failed to add crop', 'error');
                }
              }}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
            >
              <div>
                <label className="block text-xs font-medium mb-1">Crop Name (EN)</label>
                <input
                  type="text"
                  required
                  value={newCropEn}
                  onChange={(e) => setNewCropEn(e.target.value)}
                  placeholder="e.g. Malwa Potato"
                  className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Crop Name (HI)</label>
                <input
                  type="text"
                  required
                  value={newCropHi}
                  onChange={(e) => setNewCropHi(e.target.value)}
                  placeholder="e.g. मालवा आलू"
                  className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Category</label>
                <select
                  value={newCropCat}
                  onChange={(e) => setNewCropCat(e.target.value as 'perishable' | 'grain_pulse')}
                  className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm"
                >
                  <option value="perishable">Perishable (6h inspection)</option>
                  <option value="grain_pulse">Grain / Pulse (24h inspection)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Sample Ref ₹/kg</label>
                <input
                  type="number"
                  required
                  value={newCropPrice}
                  onChange={(e) => setNewCropPrice(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Sample Source Label</label>
                <input
                  type="text"
                  required
                  value={newCropSource}
                  onChange={(e) => setNewCropSource(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs"
                />
              </div>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold"
              >
                Add Crop to Catalogue
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {checklists.map((ch) => (
                <div key={ch.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-2 text-xs">
                  <div className="font-semibold text-sm text-[var(--text-primary)]">{ch.cropNameEn} Grading Checklist</div>
                  <div className="text-[var(--text-muted)]">
                    Max Moisture: <span className="font-mono-tabular">{ch.maxMoisturePercent}%</span> · Max Defect:{' '}
                    <span className="font-mono-tabular">{ch.maxDefectPercent}%</span>
                  </div>
                  <ul className="list-disc pl-5 text-[var(--text-secondary)] space-y-1">
                    {ch.criteria.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.updatePlatformConfig(cfgDraft);
                  onNotify('Platform configuration saved.', 'success');
                  await onRefresh();
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Save failed', 'error');
                }
              }}
              className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4"
            >
              <h2 className="text-base font-semibold text-[var(--text-primary)]">Platform Fee & Window Configuration</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {(
                  [
                    ['Buyer Fee %', 'buyerPlatformFeePercent'],
                    ['Farmer Comm %', 'farmerCommissionPercent'],
                    ['Delivery ₹/kg', 'perKgDeliveryFeeInr'],
                    ['Min Delivery ₹', 'minDeliveryFeeInr'],
                    ['Perishable Window (h)', 'perishableInspectionHours'],
                    ['Grain Window (h)', 'grainInspectionHours'],
                    ['Weight Tolerance %', 'weightTolerancePercent'],
                    ['Payout Target (h)', 'payoutWindowHours'],
                  ] as const
                ).map(([label, key]) => (
                  <div key={key}>
                    <label className="block text-[var(--text-muted)] mb-1">{label}</label>
                    <input
                      type="number"
                      step="0.5"
                      value={cfgDraft[key]}
                      onChange={(e) => setCfgDraft((p) => ({ ...p, [key]: Number(e.target.value) }))}
                      className="w-full min-h-[38px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-sm font-mono-tabular"
                    />
                  </div>
                ))}
              </div>
              <button
                type="submit"
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold"
              >
                Save Platform Config
              </button>
            </form>
          </div>
        )}

        {/* AUDIT LOGS */}
        {section === 'audit' && user.role === 'admin' && (
          <div className="space-y-4">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">Audit Logs</h1>
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <tr>
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Entity</th>
                    <th className="py-3 px-4">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-4 font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="py-2.5 px-4">
                        {log.actorName} <span className="text-[var(--text-muted)]">({log.actorRole})</span>
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular">{log.action}</td>
                      <td className="py-2.5 px-4 font-mono-tabular">{log.entityId}</td>
                      <td className="py-2.5 px-4 text-[var(--text-secondary)]">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
