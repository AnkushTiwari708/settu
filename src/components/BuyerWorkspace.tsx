import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Search,
  ShieldCheck,
  Star,
  Truck,
  Upload,
} from 'lucide-react';
import type {
  CropCatalogItem,
  DeliveryMode,
  Listing,
  Offer,
  Order,
  PlatformConfig,
  PublicUser,
} from '../shared/types.ts';
import { computeOrderPricing, getInspectionWindowHours } from '../shared/workflow.ts';
import { api } from '../lib/api.ts';
import {
  formatInr,
  formatPayoutLabel,
  ImageWithFallback,
  KycAndLogisticsSummary,
  OrderTimeline,
  StatusText,
} from './ui.tsx';

export function BuyerWorkspace({
  user,
  crops,
  listings,
  orders,
  offers,
  config,
  onRefresh,
  onNotify,
  onOpenAuth,
}: {
  user: PublicUser | null;
  crops: CropCatalogItem[];
  listings: Listing[];
  orders: Order[];
  offers: Offer[];
  config: PlatformConfig;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onOpenAuth: () => void;
}) {
  const [view, setView] = useState<'market' | 'orders'>('market');
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [cropFilter, setCropFilter] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [minQtyFilter, setMinQtyFilter] = useState('');

  // Checkout / Offer state
  const [buyQty, setBuyQty] = useState('200');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('settu_delivery');
  const [deliveryAddress, setDeliveryAddress] = useState('Shop 14, Choithram Fruit & Vegetable Mandi, Indore');
  const [offerPrice, setOfferPrice] = useState('');
  const [offerNote, setOfferNote] = useState('');
  const [activeOfferId, setActiveOfferId] = useState<string | undefined>(undefined);
  const [placingOrder, setPlacingOrder] = useState(false);

  // Payment sandbox modal
  const [pendingPaymentOrder, setPendingPaymentOrder] = useState<Order | null>(null);
  const [paying, setPaying] = useState(false);

  // Accept / Dispute state
  const [ratingMap, setRatingMap] = useState<Record<string, number>>({});
  const [reviewMap, setReviewMap] = useState<Record<string, string>>({});
  const [disputeOrderId, setDisputeOrderId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeEvidence, setDisputeEvidence] = useState('');
  const [disputePhotoUrl, setDisputePhotoUrl] = useState('');

  const filteredListings = useMemo(() => {
    return listings.filter((l) => {
      if (l.status !== 'active' || l.availableKg <= 0) return false;
      if (cropFilter && l.cropId !== cropFilter) return false;
      if (districtFilter && l.district.toLowerCase() !== districtFilter.toLowerCase()) return false;
      if (gradeFilter && l.grade !== gradeFilter) return false;
      if (maxPriceFilter && l.pricePerKgInr > Number(maxPriceFilter)) return false;
      if (minQtyFilter && l.availableKg < Number(minQtyFilter)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (
          !l.cropNameEn.toLowerCase().includes(q) &&
          !l.village.toLowerCase().includes(q) &&
          !l.farmerName.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [listings, cropFilter, districtFilter, gradeFilter, maxPriceFilter, minQtyFilter, searchQuery]);

  const districts = useMemo(
    () => Array.from(new Set(listings.map((l) => l.district))).sort(),
    [listings],
  );

  const selectedCropRef = selectedListing
    ? crops.find((c) => c.id === selectedListing.cropId)
    : undefined;

  const acceptedOfferForSelected = useMemo(() => {
    if (!selectedListing || !user) return undefined;
    return offers.find(
      (o) =>
        o.listingId === selectedListing.id &&
        o.buyerId === user.id &&
        o.status === 'accepted',
    );
  }, [offers, selectedListing, user]);

  const effectiveUnitPrice = useMemo(() => {
    if (!selectedListing) return 0;
    if (activeOfferId && acceptedOfferForSelected && acceptedOfferForSelected.id === activeOfferId) {
      return acceptedOfferForSelected.counterPricePerKgInr ?? acceptedOfferForSelected.offeredPricePerKgInr;
    }
    return selectedListing.pricePerKgInr;
  }, [selectedListing, activeOfferId, acceptedOfferForSelected]);

  const pricingPreview = useMemo(() => {
    const qty = Number(buyQty);
    if (!selectedListing || !Number.isFinite(qty) || qty <= 0) return null;
    try {
      return computeOrderPricing(qty, effectiveUnitPrice, deliveryMode, config);
    } catch {
      return null;
    }
  }, [buyQty, selectedListing, effectiveUnitPrice, deliveryMode, config]);

  function openListingDetail(listing: Listing) {
    setSelectedListing(listing);
    setBuyQty(String(Math.min(200, listing.availableKg)));
    setOfferPrice(String(Math.max(1, listing.pricePerKgInr - 2)));
    setActiveOfferId(undefined);
  }

  async function handleBuyNow(e: React.FormEvent) {
    e.preventDefault();
    if (!user || user.role !== 'buyer') {
      onOpenAuth();
      return;
    }
    if (!selectedListing) return;
    setPlacingOrder(true);
    try {
      const idempotencyKey = `web-${selectedListing.id}-${user.id}-${buyQty}-${Date.now()}`;
      const res = await api.createOrder({
        listingId: selectedListing.id,
        quantityKg: Number(buyQty),
        deliveryMode,
        deliveryAddress,
        offerId: activeOfferId,
        idempotencyKey,
      });
      setPendingPaymentOrder(res.order);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not place order', 'error');
    } finally {
      setPlacingOrder(false);
    }
  }

  async function handleConfirmSandboxPayment() {
    if (!pendingPaymentOrder) return;
    setPaying(true);
    try {
      await api.paySandbox(pendingPaymentOrder.id);
      onNotify(`Sandbox payment authorized for ${pendingPaymentOrder.id}. Sent to farmer for confirmation.`, 'success');
      setPendingPaymentOrder(null);
      setSelectedListing(null);
      setView('orders');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Payment sandbox failed', 'error');
    } finally {
      setPaying(false);
    }
  }

  async function handleSendOffer(e: React.FormEvent) {
    e.preventDefault();
    if (!user || user.role !== 'buyer') {
      onOpenAuth();
      return;
    }
    if (!selectedListing) return;
    try {
      await api.createOffer({
        listingId: selectedListing.id,
        quantityKg: Number(buyQty),
        offeredPricePerKgInr: Number(offerPrice),
        note: offerNote,
      });
      onNotify('Offer sent to farmer.', 'success');
      setOfferNote('');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not submit offer', 'error');
    }
  }

  async function handleRespondCounter(offerId: string, action: 'accept' | 'reject') {
    try {
      await api.respondOffer(offerId, { action });
      if (action === 'accept') setActiveOfferId(offerId);
      onNotify(action === 'accept' ? 'Counter-offer accepted! You can now complete checkout at this price.' : 'Counter-offer declined.', 'success');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update offer', 'error');
    }
  }

  async function handleAcceptDelivery(orderId: string) {
    try {
      await api.buyerDecision(orderId, {
        decision: 'accept',
        rating: ratingMap[orderId] ?? 5,
        review: reviewMap[orderId] ?? 'Produce quality verified on arrival.',
      });
      onNotify('Delivery accepted! Farmer payout status updated to RELEASED_DEMO.', 'success');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not accept delivery', 'error');
    }
  }

  async function handleSubmitDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!disputeOrderId) return;
    try {
      await api.buyerDecision(disputeOrderId, {
        decision: 'dispute',
        reason: disputeReason,
        evidenceNote: disputeEvidence,
        evidencePhotoUrl: disputePhotoUrl || undefined,
      });
      onNotify('Dispute submitted. Farmer payout is paused until Admin resolution.', 'success');
      setDisputeOrderId(null);
      setDisputeReason('');
      setDisputeEvidence('');
      setDisputePhotoUrl('');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not submit dispute', 'error');
    }
  }

  async function handleDisputePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await api.uploadImage(file);
      setDisputePhotoUrl(res.url);
      onNotify('Evidence photo uploaded', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed', 'error');
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-8">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
          <button
            type="button"
            onClick={() => { setView('market'); setSelectedListing(null); }}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              view === 'market'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Produce Marketplace ({filteredListings.length})
          </button>
          <button
            type="button"
            onClick={() => { setView('orders'); setSelectedListing(null); }}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              view === 'orders'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            My Orders & Tracking ({user?.role === 'buyer' ? orders.length : 0})
          </button>
        </div>
        {(!user || user.role !== 'buyer') && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            Sign in as Buyer to place orders
          </button>
        )}
      </div>

      {/* MARKETPLACE VIEW */}
      {view === 'market' && !selectedListing && (
        <>
          {/* Editorial Split Hero */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-6 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="text-xs font-medium text-[var(--text-muted)]">
                  Indore & Malwa Pilot · Direct Farm Procurement
                </div>
                <h1
                  className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)] leading-[1.15]"
                  style={{ textWrap: 'balance' }}
                >
                  Verified harvest lots directly from Indore farm gates.
                </h1>
                <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed max-w-xl">
                  Browse graded tomatoes, cured red onions, and Sharbati wheat with field-agent weighment checks, tracked pickup, and clear inspection windows.
                </p>
              </div>
              <div className="pt-6 flex flex-wrap items-center gap-3">
                <a
                  href="#produce-catalog"
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] text-sm font-semibold inline-flex items-center whitespace-nowrap"
                >
                  Browse Active Lots
                </a>
                <button
                  type="button"
                  onClick={() => setView('orders')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl border border-[var(--border-hairline)] text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] whitespace-nowrap"
                >
                  Track Orders
                </button>
              </div>
            </div>
            <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)] min-h-[260px]">
              <ImageWithFallback
                src="/src/assets/images/hero_indore_harvest_1797263068859.jpg"
                alt="Indore farmers sorting freshly harvested tomatoes, onions, and wheat"
                className="w-full h-full lg:h-full object-cover"
              />
            </div>
          </section>

          {/* 4-column workflow strip below hero */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-y border-[var(--border-hairline)] py-4 text-xs">
            <div>
              <div className="font-semibold text-[var(--text-primary)]">Field Agent Verification</div>
              <div className="text-[var(--text-muted)] mt-0.5">On-site weight & grade check before dispatch</div>
            </div>
            <div>
              <div className="font-semibold text-[var(--text-primary)]">6h / 24h Inspection Window</div>
              <div className="text-[var(--text-muted)] mt-0.5">6h perishables · 24h grains & pulses</div>
            </div>
            <div>
              <div className="font-semibold text-[var(--text-primary)]">Delivery or Self-Pickup</div>
              <div className="text-[var(--text-muted)] mt-0.5">Settu logistics fleet or buyer mandi pickup</div>
            </div>
            <div>
              <div className="font-semibold text-[var(--text-primary)]">Sandbox Payment Demo</div>
              <div className="text-[var(--text-muted)] mt-0.5">Simulated checkout · No real escrow held</div>
            </div>
          </section>

          {/* Search & Filters */}
          <section id="produce-catalog" className="space-y-4">
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="lg:col-span-2 relative">
                <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search crop, village, or farmer..."
                  aria-label="Search produce listings"
                  className="w-full min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-9 pr-3 text-sm text-[var(--text-primary)]"
                />
              </div>
              <select
                aria-label="Filter by crop"
                value={cropFilter}
                onChange={(e) => setCropFilter(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
              >
                <option value="">All Crops</option>
                {crops.map((c) => (
                  <option key={c.id} value={c.id}>{c.nameEn}</option>
                ))}
              </select>
              <select
                aria-label="Filter by district"
                value={districtFilter}
                onChange={(e) => setDistrictFilter(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
              >
                <option value="">All Districts</option>
                {districts.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select
                aria-label="Filter by grade"
                value={gradeFilter}
                onChange={(e) => setGradeFilter(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
              >
                <option value="">All Grades</option>
                <option value="A+">Grade A+</option>
                <option value="A">Grade A</option>
                <option value="B">Grade B</option>
                <option value="C">Grade C</option>
              </select>
              <div className="flex gap-2">
                <input
                  type="number"
                  placeholder="Max ₹/kg"
                  aria-label="Maximum price per kg"
                  value={maxPriceFilter}
                  onChange={(e) => setMaxPriceFilter(e.target.value)}
                  className="w-1/2 min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-sm font-mono-tabular text-[var(--text-primary)]"
                />
                <input
                  type="number"
                  placeholder="Min kg"
                  aria-label="Minimum quantity in kg"
                  value={minQtyFilter}
                  onChange={(e) => setMinQtyFilter(e.target.value)}
                  className="w-1/2 min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-sm font-mono-tabular text-[var(--text-primary)]"
                />
              </div>
            </div>

            {filteredListings.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center space-y-3">
                <p className="text-sm text-[var(--text-secondary)]">No active produce lots match your current filters.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCropFilter('');
                    setDistrictFilter('');
                    setGradeFilter('');
                    setMaxPriceFilter('');
                    setMinQtyFilter('');
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-xs font-medium"
                >
                  Clear All Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredListings.map((listing) => (
                  <article
                    key={listing.id}
                    className="group rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden flex flex-col transition-transform duration-150 hover:-translate-y-0.5"
                  >
                    <div className="aspect-[4/3] w-full bg-[var(--bg-subtle)] overflow-hidden">
                      <ImageWithFallback
                        src={listing.photoUrl}
                        alt={`${listing.cropNameEn} from ${listing.village}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                      <div className="space-y-1.5">
                        <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                          <span>{listing.category === 'perishable' ? 'Perishable (6h window)' : 'Grain / Pulse (24h window)'}</span>
                          <span aria-hidden="true">·</span>
                          <span>Grade {listing.grade}</span>
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="text-base font-semibold text-[var(--text-primary)]">{listing.cropNameEn}</h3>
                          <span className="font-mono-tabular text-base font-bold text-[var(--accent-primary)]">
                            {formatInr(listing.pricePerKgInr)}/kg
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{listing.description}</p>
                        <div className="text-xs text-[var(--text-muted)] pt-1 flex flex-wrap items-center gap-1.5">
                          <span>{listing.farmerName}</span>
                          {listing.farmerVerified && <span className="text-[var(--status-success)] font-medium">(Verified)</span>}
                          <span aria-hidden="true">·</span>
                          <span>{listing.village}, {listing.district}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">{listing.availableKg} kg left</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openListingDetail(listing)}
                        className="w-full min-h-[44px] rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] text-sm font-medium transition-colors"
                      >
                        Inspect & Buy
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* LISTING DETAIL & CHECKOUT */}
      {view === 'market' && selectedListing && (
        <div className="space-y-6">
          <button
            type="button"
            onClick={() => setSelectedListing(null)}
            className="min-h-[40px] inline-flex items-center gap-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Marketplace</span>
          </button>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column: Photo, Farmer Profile & Grading */}
            <div className="lg:col-span-7 space-y-5">
              <div className="aspect-[4/3] rounded-2xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                <ImageWithFallback
                  src={selectedListing.photoUrl}
                  alt={selectedListing.cropNameEn}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">Farmer & Harvest Provenance</h2>
                  <span className="text-xs font-medium text-[var(--status-success)] flex items-center gap-1">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{selectedListing.farmerVerified ? 'KYC Verified Farmer' : 'KYC Pending'}</span>
                  </span>
                </div>
                <div className="text-sm text-[var(--text-secondary)] flex flex-wrap gap-x-4 gap-y-1">
                  <span>Farmer: <strong className="text-[var(--text-primary)]">{selectedListing.farmerName}</strong></span>
                  <span>Rating: <strong className="font-mono-tabular text-[var(--text-primary)]">{selectedListing.farmerRating}/5</strong></span>
                  <span>Origin: {selectedListing.village}, {selectedListing.district}</span>
                  <span>Harvested: {selectedListing.harvestDate}</span>
                </div>
                <p className="text-sm text-[var(--text-secondary)]">{selectedListing.description}</p>
              </div>

              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">Quality Grading Summary</h2>
                  <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                    DEMO Score {selectedListing.aiDemoGrading.scoreOutOf100}/100
                  </span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">{selectedListing.aiDemoGrading.disclaimer}</p>
                <ul className="list-disc pl-5 text-xs text-[var(--text-secondary)] space-y-1 pt-1">
                  {selectedListing.aiDemoGrading.checks.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                {selectedCropRef && (
                  <p className="text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-hairline)]">
                    {selectedCropRef.samplePriceSource}: ₹{selectedCropRef.sampleMandiRefPriceInrPerKg}/kg ({selectedCropRef.samplePriceDate}) — labeled reference sample only, not a live feed.
                  </p>
                )}
              </div>
            </div>

            {/* Right Column: Contiguous Purchase & Offer Module */}
            <div className="lg:col-span-5 space-y-5">
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
                <div>
                  <div className="text-xs text-[var(--text-muted)]">
                    Grade {selectedListing.grade} · {getInspectionWindowHours(selectedListing.category, config)}h inspection window
                  </div>
                  <div className="flex items-baseline justify-between gap-2 mt-1">
                    <h1 className="text-2xl font-bold text-[var(--text-primary)]">{selectedListing.cropNameEn}</h1>
                    <div className="text-xl font-bold font-mono-tabular text-[var(--accent-primary)]">
                      {formatInr(effectiveUnitPrice)}/kg
                    </div>
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1">
                    Available: <span className="font-mono-tabular font-medium text-[var(--text-primary)]">{selectedListing.availableKg} kg</span>
                  </div>
                </div>

                {acceptedOfferForSelected && (
                  <div className="rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-soft)] p-3 text-xs space-y-2">
                    <div className="font-semibold text-[var(--text-primary)]">
                      Accepted Negotiated Offer: {formatInr(acceptedOfferForSelected.counterPricePerKgInr ?? acceptedOfferForSelected.offeredPricePerKgInr)}/kg for {acceptedOfferForSelected.quantityKg} kg
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveOfferId(acceptedOfferForSelected.id);
                        setBuyQty(String(Math.min(acceptedOfferForSelected.quantityKg, selectedListing.availableKg)));
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] font-medium"
                    >
                      {activeOfferId === acceptedOfferForSelected.id ? 'Offer Price Applied' : 'Apply Offer Price'}
                    </button>
                  </div>
                )}

                <form onSubmit={handleBuyNow} className="space-y-4">
                  <div>
                    <label htmlFor="buy-qty" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      Quantity (kg)
                    </label>
                    <input
                      id="buy-qty"
                      type="number"
                      min={1}
                      max={selectedListing.availableKg}
                      required
                      value={buyQty}
                      onChange={(e) => setBuyQty(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm font-mono-tabular text-[var(--text-primary)]"
                    />
                  </div>

                  <div>
                    <div className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">Fulfillment Method</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDeliveryMode('settu_delivery')}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium text-left ${
                          deliveryMode === 'settu_delivery'
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <div>Settu Delivery</div>
                        <div className="text-[11px] text-[var(--text-muted)]">Doorstep fleet</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeliveryMode('self_pickup')}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium text-left ${
                          deliveryMode === 'self_pickup'
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <div>Self-Pickup (₹0)</div>
                        <div className="text-[11px] text-[var(--text-muted)]">Collect at farm</div>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="delivery-address" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      {deliveryMode === 'self_pickup' ? 'Pickup Contact / Yard Note' : 'Delivery Address (Indore)'}
                    </label>
                    <input
                      id="delivery-address"
                      type="text"
                      required
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
                    />
                  </div>

                  {pricingPreview && (
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-2 text-xs">
                      <div className="font-semibold text-[var(--text-primary)]">Itemised Price Breakdown</div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-secondary)]">
                          Produce ({pricingPreview.quantityKg} kg × {formatInr(pricingPreview.unitPricePerKgInr)})
                        </span>
                        <span className="font-mono-tabular">{formatInr(pricingPreview.produceSubtotalInr)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-secondary)]">Platform Service Fee ({config.buyerPlatformFeePercent}%)</span>
                        <span className="font-mono-tabular">{formatInr(pricingPreview.buyerPlatformFeeInr)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-secondary)]">
                          {deliveryMode === 'self_pickup' ? 'Self-Pickup Fee' : 'Logistics & Handling'}
                        </span>
                        <span className="font-mono-tabular">{formatInr(pricingPreview.logisticsFeeInr)}</span>
                      </div>
                      <div className="border-t border-[var(--border-hairline)] pt-2 flex justify-between text-sm font-bold text-[var(--text-primary)]">
                        <span>Total Payable (Sandbox)</span>
                        <span className="font-mono-tabular">{formatInr(pricingPreview.totalBuyerPayableInr)}</span>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={placingOrder || !pricingPreview}
                    className="w-full min-h-[48px] rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    {placingOrder ? 'Creating Order...' : 'Proceed to Sandbox Payment'}
                  </button>
                </form>

                {/* Offer / Counter-Offer Form */}
                <form onSubmit={handleSendOffer} className="border-t border-[var(--border-hairline)] pt-4 space-y-3">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">Make an Offer / Negotiate</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="0.5"
                      min={1}
                      required
                      aria-label="Offer price per kg"
                      value={offerPrice}
                      onChange={(e) => setOfferPrice(e.target.value)}
                      placeholder="Offer ₹/kg"
                      className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm font-mono-tabular"
                    />
                    <button
                      type="submit"
                      className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] text-xs font-medium hover:border-[var(--accent-primary)]"
                    >
                      Submit Price Offer
                    </button>
                  </div>
                  <input
                    type="text"
                    value={offerNote}
                    onChange={(e) => setOfferNote(e.target.value)}
                    placeholder="Optional note for farmer (e.g. regular weekly buyer)"
                    className="w-full min-h-[38px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs"
                  />
                </form>

                {/* Buyer's offers on this listing */}
                {user?.role === 'buyer' && offers.filter((o) => o.listingId === selectedListing.id).length > 0 && (
                  <div className="border-t border-[var(--border-hairline)] pt-3 space-y-2">
                    <div className="text-xs font-medium text-[var(--text-muted)]">Your Offers on This Lot</div>
                    {offers
                      .filter((o) => o.listingId === selectedListing.id)
                      .map((o) => (
                        <div key={o.id} className="rounded-lg bg-[var(--bg-subtle)] p-2.5 text-xs flex items-center justify-between gap-2">
                          <div>
                            <span className="font-mono-tabular font-semibold">{formatInr(o.offeredPricePerKgInr)}/kg</span>
                            {o.counterPricePerKgInr && (
                              <span className="text-[var(--accent-primary)]"> → Counter: {formatInr(o.counterPricePerKgInr)}/kg</span>
                            )}
                            <span className="text-[var(--text-muted)]"> · {o.status}</span>
                          </div>
                          {o.status === 'countered' && (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleRespondCounter(o.id, 'accept')}
                                className="px-2.5 py-1 rounded bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] font-medium"
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRespondCounter(o.id, 'reject')}
                                className="px-2.5 py-1 rounded border border-[var(--border-hairline)]"
                              >
                                Decline
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ORDERS & TRACKING VIEW */}
      {view === 'orders' && (
        <div className="space-y-4">
          {!user || user.role !== 'buyer' ? (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
              <p className="text-sm text-[var(--text-secondary)]">Sign in as a Buyer to view your orders, track shipments, accept deliveries, or raise disputes.</p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-sm font-medium"
              >
                Sign In as Buyer
              </button>
            </div>
          ) : orders.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
              You have not placed any orders yet. Browse active lots to create your first order.
            </div>
          ) : (
            orders.map((order) => (
              <div key={order.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
                      <span className="font-mono-tabular">{order.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{order.cropNameEn}</span>
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-0.5">
                      Farmer: {order.farmerName} · <span className="font-mono-tabular">{order.pricing.quantityKg} kg</span> · Total:{' '}
                      <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                        {formatInr(order.pricing.totalBuyerPayableInr)}
                      </span>
                      {' · '}Payout: {formatPayoutLabel(order.payoutStatus)}
                    </div>
                  </div>
                  <StatusText status={order.status} />
                </div>

                <KycAndLogisticsSummary order={order} />

                {(order.pickupProofUrl || order.deliveryProofUrl) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {order.pickupProofUrl && (
                      <div className="rounded-xl border border-[var(--border-hairline)] p-3 flex items-center gap-3">
                        <ImageWithFallback src={order.pickupProofUrl} alt="Pickup proof" className="h-14 w-16 rounded-lg object-cover shrink-0" />
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">Pickup Proof</div>
                          <div className="text-[var(--text-secondary)]">{order.pickupProofNote}</div>
                        </div>
                      </div>
                    )}
                    {order.deliveryProofUrl && (
                      <div className="rounded-xl border border-[var(--border-hairline)] p-3 flex items-center gap-3">
                        <ImageWithFallback src={order.deliveryProofUrl} alt="Delivery proof" className="h-14 w-16 rounded-lg object-cover shrink-0" />
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">Delivery Proof</div>
                          <div className="text-[var(--text-secondary)]">{order.deliveryProofNote}</div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {order.dispute && (
                  <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3 text-xs space-y-1">
                    <div className="font-semibold text-[var(--status-danger)]">
                      Dispute ({order.dispute.status.replace('_', ' ')}): {order.dispute.reason}
                    </div>
                    <div className="text-[var(--text-secondary)]">{order.dispute.evidenceNote}</div>
                    {order.dispute.resolutionNote && (
                      <div className="font-medium text-[var(--text-primary)] pt-1">
                        Admin Resolution ({order.dispute.resolvedByName}): {order.dispute.resolutionNote}
                      </div>
                    )}
                  </div>
                )}

                <OrderTimeline order={order} />

                {/* Buyer Actions */}
                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[var(--border-hairline)]">
                  {order.status === 'PAYMENT_PENDING' && (
                    <button
                      type="button"
                      onClick={() => setPendingPaymentOrder(order)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold inline-flex items-center gap-2"
                    >
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                      <span>Complete Sandbox Payment</span>
                    </button>
                  )}

                  {['PAYMENT_PENDING', 'AWAITING_FARMER_CONFIRMATION', 'CONFIRMED_BY_FARMER', 'WEIGHT_MISMATCH'].includes(order.status) && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.cancelOrder(order.id);
                          onNotify('Order cancelled and stock restored.', 'success');
                          await onRefresh();
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : 'Cancel failed', 'error');
                        }
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-red-300 dark:border-red-800 text-[var(--status-danger)] text-xs font-medium"
                    >
                      Cancel Order
                    </button>
                  )}

                  {(order.status === 'INSPECTION_WINDOW' || order.status === 'DELIVERED') && (
                    <div className="w-full space-y-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
                          <Star className="h-4 w-4 text-amber-500" aria-hidden="true" />
                          <span>Rate Farmer:</span>
                          <select
                            aria-label="Farmer rating"
                            value={ratingMap[order.id] ?? 5}
                            onChange={(e) => setRatingMap((p) => ({ ...p, [order.id]: Number(e.target.value) }))}
                            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-xs"
                          >
                            <option value={5}>5 Stars</option>
                            <option value={4}>4 Stars</option>
                            <option value={3}>3 Stars</option>
                            <option value={2}>2 Stars</option>
                            <option value={1}>1 Star</option>
                          </select>
                        </label>
                        <input
                          type="text"
                          placeholder="Optional delivery feedback..."
                          value={reviewMap[order.id] ?? ''}
                          onChange={(e) => setReviewMap((p) => ({ ...p, [order.id]: e.target.value }))}
                          className="flex-1 min-w-[200px] min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleAcceptDelivery(order.id)}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>Accept Delivery</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDisputeOrderId(order.id)}
                          className="min-h-[44px] px-4 py-2 rounded-xl border border-red-300 dark:border-red-800 text-[var(--status-danger)] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                          <span>Raise Dispute</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* PAYMENT SANDBOX DIALOG */}
      {pendingPaymentOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sandbox-pay-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-2 text-[var(--accent-primary)] text-xs font-semibold">
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              <span>PAYMENT SANDBOX DEMO — NO REAL FUNDS OR ESCROW</span>
            </div>
            <h2 id="sandbox-pay-title" className="text-lg font-bold text-[var(--text-primary)]">
              Authorize Sandbox Order Payment
            </h2>
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span>Order ID</span>
                <span className="font-mono-tabular font-semibold">{pendingPaymentOrder.id}</span>
              </div>
              <div className="flex justify-between">
                <span>Produce</span>
                <span>{pendingPaymentOrder.cropNameEn} ({pendingPaymentOrder.pricing.quantityKg} kg)</span>
              </div>
              <div className="flex justify-between text-sm font-bold pt-1 border-t border-[var(--border-hairline)]">
                <span>Sandbox Amount</span>
                <span className="font-mono-tabular">{formatInr(pendingPaymentOrder.pricing.totalBuyerPayableInr)}</span>
              </div>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              This prototype simulates payment gateway authorization without storing card numbers, UPI PINs, or holding live escrow funds.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setPendingPaymentOrder(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-[var(--border-hairline)] text-sm font-medium"
              >
                Pay Later
              </button>
              <button
                type="button"
                disabled={paying}
                onClick={handleConfirmSandboxPayment}
                className="flex-1 min-h-[44px] rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-sm font-semibold disabled:opacity-60"
              >
                {paying ? 'Authorizing...' : 'Simulate Payment Success'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DISPUTE MODAL */}
      {disputeOrderId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispute-title"
        >
          <form
            onSubmit={handleSubmitDispute}
            className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4 shadow-xl"
          >
            <h2 id="dispute-title" className="text-lg font-bold text-[var(--text-primary)]">
              Submit Inspection Dispute ({disputeOrderId})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Opening a dispute immediately pauses farmer payout until an Operations Admin reviews evidence.
            </p>
            <div>
              <label htmlFor="dispute-reason" className="block text-xs font-medium mb-1">Dispute Reason</label>
              <select
                id="dispute-reason"
                required
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm"
              >
                <option value="">Select reason...</option>
                <option value="Spoilage or bruising above grade tolerance">Spoilage or bruising above grade tolerance</option>
                <option value="Weight shortage at delivery weighbridge">Weight shortage at delivery weighbridge</option>
                <option value="Grade mismatch compared to verified lot">Grade mismatch compared to verified lot</option>
              </select>
            </div>
            <div>
              <label htmlFor="dispute-note" className="block text-xs font-medium mb-1">Evidence Details</label>
              <textarea
                id="dispute-note"
                rows={3}
                required
                value={disputeEvidence}
                onChange={(e) => setDisputeEvidence(e.target.value)}
                placeholder="Describe crate count, moisture, or weighbridge slip..."
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-sm"
              />
            </div>
            <div>
              <label className="min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-[var(--border-hairline)] inline-flex items-center gap-2 text-xs cursor-pointer">
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>{disputePhotoUrl ? 'Photo Attached' : 'Attach Evidence Photo (optional)'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleDisputePhotoUpload} className="sr-only" />
              </label>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDisputeOrderId(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-[var(--border-hairline)] text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[44px] rounded-xl bg-[var(--status-danger)] text-white text-sm font-semibold"
              >
                Submit Dispute & Pause Payout
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
