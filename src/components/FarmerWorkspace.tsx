import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Globe,
  Home,
  Mic,
  Package,
  PlusCircle,
  Sparkles,
  Upload,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { CropCatalogItem, Listing, Offer, Order, ProduceGrade, PublicUser } from '../shared/types.ts';
import { FARMER_COPY, parseVoiceListingPhrase, type Language } from '../shared/i18n.ts';
import { api } from '../lib/api.ts';
import { formatInr, formatPayoutLabel, ImageWithFallback, KycAndLogisticsSummary, StatusText } from './ui.tsx';

const PRESET_PRODUCE_PHOTOS = [
  { label: 'Tomato Crate', url: '/src/assets/images/crop_tomato_crate_1797263067553.jpg' },
  { label: 'Red Onion Basket', url: '/src/assets/images/crop_onion_sacks_1797263068814.jpg' },
  { label: 'Sharbati Wheat', url: '/src/assets/images/crop_sharbati_wheat_1797263070188.jpg' },
  { label: 'Green Chilli', url: '/src/assets/images/crop_green_chilli_1797263069079.jpg' },
  { label: 'Malwa Soybean', url: '/src/assets/images/crop_soybean_golden_1797263070200.jpg' },
];

export function FarmerWorkspace({
  user,
  crops,
  listings,
  orders,
  offers,
  onRefresh,
  onNotify,
  onSignOut,
  onOpenAuth,
}: {
  user: PublicUser | null;
  crops: CropCatalogItem[];
  listings: Listing[];
  orders: Order[];
  offers: Offer[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onSignOut: () => void;
  onOpenAuth: () => void;
}) {
  const [lang, setLang] = useState<Language>(user?.preferredLang ?? 'hi');
  const t = FARMER_COPY[lang];
  const [tab, setTab] = useState<'home' | 'new' | 'orders' | 'earnings' | 'profile'>('home');

  // New listing form state
  const [cropId, setCropId] = useState(crops[0]?.id ?? 'crop-tomato');
  const [quantityKg, setQuantityKg] = useState('500');
  const [unit, setUnit] = useState<'kg' | 'quintal'>('kg');
  const [pricePerKg, setPricePerKg] = useState('28');
  const [grade, setGrade] = useState<ProduceGrade>('A');
  const [village, setVillage] = useState(user?.village ?? 'Sanwer');
  const [district, setDistrict] = useState(user?.district ?? 'Indore');
  const [harvestDate, setHarvestDate] = useState('2026-12-14');
  const [description, setDescription] = useState('Morning harvest sorted into clean crates.');
  const [photoUrl, setPhotoUrl] = useState(PRESET_PRODUCE_PHOTOS[0].url);
  const [moistureOk, setMoistureOk] = useState(true);
  const [uniformColor, setUniformColor] = useState(true);
  const [noPestDamage, setNoPestDamage] = useState(true);
  const [cleanSorting, setCleanSorting] = useState(true);

  // Voice & AI grading demo states
  const [voiceInput, setVoiceInput] = useState('');
  const [listening, setListening] = useState(false);
  const [aiResult, setAiResult] = useState<{
    isDemoSimulation: true;
    disclaimer: string;
    suggestedGrade: ProduceGrade;
    scoreOutOf100: number;
    checks: string[];
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [counterDrafts, setCounterDrafts] = useState<Record<string, string>>({});

  const myListings = useMemo(
    () => (user ? listings.filter((l) => l.farmerId === user.id) : []),
    [listings, user],
  );
  const myOrders = useMemo(
    () => (user ? orders.filter((o) => o.farmerId === user.id) : []),
    [orders, user],
  );
  const myOffers = useMemo(
    () => (user ? offers.filter((o) => o.farmerId === user.id) : []),
    [offers, user],
  );

  const selectedCrop = crops.find((c) => c.id === cropId) ?? crops[0];

  if (!user || user.role !== 'farmer') {
    return (
      <section className="max-w-3xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8 text-center space-y-4">
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">{t.appTitle}</h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
            {lang === 'hi'
              ? 'किसान डैशबोर्ड, बोलकर फसल जोड़ने और ऑर्डर स्वीकार करने के लिए कृपया किसान खाते से लॉग इन करें।'
              : 'Sign in with a Farmer account (e.g. Ramesh Patidar) to create produce listings, run the DEMO quality check, confirm orders, and track payouts.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] text-sm font-medium"
            >
              {lang === 'hi' ? 'किसान लॉग इन / रजिस्टर' : 'Sign In as Farmer'}
            </button>
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'hi' ? 'en' : 'hi'))}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--border-hairline)] text-sm font-medium text-[var(--text-primary)]"
            >
              {t.langToggle}
            </button>
          </div>
        </div>
      </section>
    );
  }

  function applyVoiceText(text: string) {
    setVoiceInput(text);
    const parsed = parseVoiceListingPhrase(text);
    if (parsed.cropMatch) setCropId(parsed.cropMatch);
    if (parsed.quantityKg) setQuantityKg(String(parsed.quantityKg));
    if (parsed.pricePerKg) setPricePerKg(String(parsed.pricePerKg));
    if (parsed.village) setVillage(parsed.village);
    onNotify(lang === 'hi' ? 'बोलकर विवरण भर दिया गया (DEMO)' : 'Voice details applied to listing form (DEMO)', 'success');
  }

  function handleVoiceListen() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      applyVoiceText(t.voiceSamplePrompt);
      return;
    }

    try {
      setListening(true);
      const rec = new SpeechRec() as {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      rec.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
      rec.interimResults = false;
      rec.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript;
        if (transcript) applyVoiceText(transcript);
      };
      rec.onerror = () => {
        applyVoiceText(t.voiceSamplePrompt);
      };
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
      applyVoiceText(t.voiceSamplePrompt);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const res = await api.uploadImage(file);
      setPhotoUrl(res.url);
      onNotify(lang === 'hi' ? 'फोटो सफलतापूर्वक अपलोड हो गई' : 'Produce photo uploaded safely', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleRunAiDemo() {
    try {
      const result = await api.runAiDemoGrading({
        cropNameEn: selectedCrop?.nameEn ?? 'Produce',
        moistureOk,
        uniformColor,
        noPestDamage,
        cleanSorting,
        hasPhoto: Boolean(photoUrl),
      });
      setAiResult(result);
      setGrade(result.suggestedGrade);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not run quality check', 'error');
    }
  }

  async function handlePublishListing(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createListing({
        cropId,
        quantityKg: Number(quantityKg),
        unit,
        pricePerKgInr: Number(pricePerKg),
        grade,
        village,
        district,
        harvestDate,
        photoUrl,
        description,
        moistureOk,
        uniformColor,
        noPestDamage,
        cleanSorting,
      });
      onNotify(
        lang === 'hi'
          ? 'फसल लिस्टिंग एडमिन जांच के लिए भेज दी गई है।'
          : 'Listing submitted for Admin review and marketplace approval.',
        'success',
      );
      await onRefresh();
      setTab('home');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create listing', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOrderDecision(orderId: string, decision: 'confirm' | 'reject') {
    try {
      await api.farmerDecision(orderId, decision);
      onNotify(
        decision === 'confirm'
          ? lang === 'hi'
            ? 'ऑर्डर स्वीकार किया गया — अब फील्ड एजेंट जांच करेगा।'
            : 'Order confirmed! Field Agent will verify weight and grade.'
          : lang === 'hi'
            ? 'ऑर्डर अस्वीकार किया गया।'
            : 'Order rejected and listing stock restored.',
        'success',
      );
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  }

  async function handleOfferAction(offerId: string, action: 'accept' | 'reject' | 'counter') {
    try {
      const counterPrice = counterDrafts[offerId] ? Number(counterDrafts[offerId]) : undefined;
      await api.respondOffer(offerId, {
        action,
        counterPricePerKgInr: counterPrice,
      });
      onNotify(`Offer updated (${action})`, 'success');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update offer', 'error');
    }
  }

  const totalEarnedDemo = myOrders
    .filter((o) => o.payoutStatus === 'RELEASED_DEMO')
    .reduce((sum, o) => sum + o.pricing.farmerNetPayoutInr, 0);
  const scheduledPayout = myOrders
    .filter((o) => o.payoutStatus === 'SCHEDULED_24H')
    .reduce((sum, o) => sum + o.pricing.farmerNetPayoutInr, 0);

  return (
    <div className="max-w-5xl mx-auto px-4 pt-6 pb-24 md:pb-10 space-y-6">
      {/* Farmer Header & Language Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">{t.appTitle}</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">{t.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setLang((prev) => (prev === 'hi' ? 'en' : 'hi'))}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-sm font-medium text-[var(--text-primary)] inline-flex items-center gap-2 hover:bg-[var(--bg-subtle)]"
          >
            <Globe className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{t.langToggle}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('new')}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>{t.tabNewListing}</span>
          </button>
        </div>
      </div>

      {/* Desktop Sub-Nav Tabs */}
      <div className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] w-fit">
        {(
          [
            ['home', t.tabHome],
            ['new', t.tabNewListing],
            ['orders', `${t.tabOrders} (${myOrders.length})`],
            ['earnings', t.tabEarnings],
            ['profile', t.tabProfile],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              tab === key
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: DASHBOARD */}
      {tab === 'home' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t.myListings}</div>
              <div className="text-2xl font-bold font-mono-tabular mt-1">{myListings.length}</div>
              <div className="text-xs text-[var(--text-secondary)] mt-1">
                {myListings.filter((l) => l.status === 'active').length} {lang === 'hi' ? 'सक्रिय' : 'Active'}
              </div>
            </div>
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t.incomingOrders}</div>
              <div className="text-2xl font-bold font-mono-tabular mt-1">{myOrders.length}</div>
              <div className="text-xs text-[var(--status-warning)] mt-1">
                {myOrders.filter((o) => o.status === 'AWAITING_FARMER_CONFIRMATION').length}{' '}
                {lang === 'hi' ? 'पुष्टि बाकी' : 'Awaiting confirmation'}
              </div>
            </div>
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div className="text-xs text-[var(--text-muted)]">{t.earningsTitle}</div>
              <div className="text-2xl font-bold font-mono-tabular mt-1">{formatInr(totalEarnedDemo)}</div>
              <div className="text-xs text-[var(--text-secondary)] mt-1">
                {lang === 'hi' ? 'निर्धारित' : 'Scheduled'}: {formatInr(scheduledPayout)}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">{t.myListings}</h2>
            {myListings.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
                <p className="text-sm text-[var(--text-secondary)]">
                  {lang === 'hi' ? 'आपने अभी कोई फसल लिस्ट नहीं की है।' : 'You have not created any produce listings yet.'}
                </p>
                <button
                  type="button"
                  onClick={() => setTab('new')}
                  className="mt-4 min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-sm font-medium"
                >
                  {t.tabNewListing}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {myListings.map((l) => (
                  <article
                    key={l.id}
                    className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden flex flex-col"
                  >
                    <div className="aspect-[4/3] w-full bg-[var(--bg-subtle)]">
                      <ImageWithFallback src={l.photoUrl} alt={l.cropNameEn} className="w-full h-full object-cover" />
                    </div>
                    <div className="p-4 space-y-2 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-semibold text-[var(--text-primary)]">
                          {lang === 'hi' ? l.cropNameHi : l.cropNameEn}
                        </h3>
                        <span className="font-mono-tabular text-sm font-semibold text-[var(--accent-primary)]">
                          {formatInr(l.pricePerKgInr)}/kg
                        </span>
                      </div>
                      <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-1.5">
                        <span className="font-mono-tabular">{l.availableKg}/{l.quantityKg} kg</span>
                        <span aria-hidden="true">·</span>
                        <span>Grade {l.grade}</span>
                        <span aria-hidden="true">·</span>
                        <span>{l.village}, {l.district}</span>
                      </div>
                      <StatusText
                        tone={l.status === 'active' ? 'success' : l.status === 'rejected' ? 'danger' : 'warning'}
                        label={
                          l.status === 'active'
                            ? lang === 'hi'
                              ? 'बाज़ार में सक्रिय'
                              : 'Active on Marketplace'
                            : l.status === 'pending_review'
                              ? lang === 'hi'
                                ? 'एडमिन स्वीकृति बाकी'
                                : 'Pending Admin Approval'
                              : l.status
                        }
                      />
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: NEW LISTING + VOICE DEMO + AI GRADING DEMO */}
      {tab === 'new' && (
        <div className="space-y-6">
          {/* Voice Demo Panel */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{t.voiceHeading}</h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">{t.voiceSub}</p>
              </div>
              <button
                type="button"
                onClick={handleVoiceListen}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] text-sm font-medium inline-flex items-center justify-center gap-2 shrink-0"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>{listening ? t.voiceListening : t.voiceListen}</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                'इंदौर सांवेर में 500 किलो देसी टमाटर 28 रुपये प्रति किलो',
                'देपालपुर में 1200 किलो प्याज 34 रुपये किलो',
                '800 kg Sharbati Wheat at 33 rupees in Sanwer',
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => applyVoiceText(sample)}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-primary)] hover:border-[var(--accent-primary)] text-left"
                >
                  {sample}
                </button>
              ))}
            </div>
            {voiceInput && (
              <p className="text-xs text-[var(--text-muted)]">
                Recognized phrase: <span className="text-[var(--text-primary)] font-medium">{voiceInput}</span>
              </p>
            )}
          </div>

          <form onSubmit={handlePublishListing} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="farmer-crop" className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
                  {t.cropLabel}
                </label>
                <select
                  id="farmer-crop"
                  value={cropId}
                  onChange={(e) => {
                    setCropId(e.target.value);
                    const found = crops.find((c) => c.id === e.target.value);
                    if (found) setPricePerKg(String(found.sampleMandiRefPriceInrPerKg + 2));
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
                >
                  {crops.map((c) => (
                    <option key={c.id} value={c.id}>
                      {lang === 'hi' ? `${c.nameHi} (${c.nameEn})` : `${c.nameEn} (${c.nameHi})`}
                    </option>
                  ))}
                </select>
                {selectedCrop && (
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    {selectedCrop.samplePriceSource}: ₹{selectedCrop.sampleMandiRefPriceInrPerKg}/kg ({selectedCrop.samplePriceDate})
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="farmer-grade" className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
                  {t.gradeLabel}
                </label>
                <select
                  id="farmer-grade"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value as ProduceGrade)}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
                >
                  <option value="A+">Grade A+ (Export / Top Quality)</option>
                  <option value="A">Grade A (Standard Mandi Premium)</option>
                  <option value="B">Grade B (Fair Average Quality)</option>
                  <option value="C">Grade C (Processing Grade)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="farmer-qty" className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
                  {t.qtyLabel}
                </label>
                <input
                  id="farmer-qty"
                  type="number"
                  min={10}
                  required
                  value={quantityKg}
                  onChange={(e) => setQuantityKg(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm font-mono-tabular text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label htmlFor="farmer-unit" className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
                  Display Unit
                </label>
                <select
                  id="farmer-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as 'kg' | 'quintal')}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
                >
                  <option value="kg">Kilogram (kg)</option>
                  <option value="quintal">Quintal (100 kg)</option>
                </select>
              </div>
              <div>
                <label htmlFor="farmer-price" className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
                  {t.priceLabel}
                </label>
                <input
                  id="farmer-price"
                  type="number"
                  min={1}
                  step="0.5"
                  required
                  value={pricePerKg}
                  onChange={(e) => setPricePerKg(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm font-mono-tabular text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="farmer-village" className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
                  {t.villageLabel}
                </label>
                <input
                  id="farmer-village"
                  type="text"
                  required
                  value={village}
                  onChange={(e) => setVillage(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label htmlFor="farmer-district" className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
                  {t.districtLabel}
                </label>
                <input
                  id="farmer-district"
                  type="text"
                  required
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label htmlFor="farmer-date" className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
                  Harvest Date
                </label>
                <input
                  id="farmer-date"
                  type="date"
                  required
                  value={harvestDate}
                  onChange={(e) => setHarvestDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
                />
              </div>
            </div>

            {/* Photo Upload + Preview */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <div className="space-y-3">
                <label className="block text-sm font-medium text-[var(--text-primary)]">{t.photoLabel}</label>
                <label className="min-h-[48px] px-4 py-2.5 rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--accent-primary)] cursor-pointer inline-flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <Upload className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span>{uploading ? 'Uploading...' : t.uploadPhoto}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoUpload}
                    className="sr-only"
                  />
                </label>
                <div className="text-xs text-[var(--text-muted)]">Or pick a verified Indore demo produce photo:</div>
                <div className="flex flex-wrap gap-2">
                  {PRESET_PRODUCE_PHOTOS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setPhotoUrl(preset.url)}
                      className={`min-h-[36px] px-3 py-1 rounded-lg border text-xs ${
                        photoUrl === preset.url
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] font-medium'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="aspect-[4/3] w-full max-w-xs rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                <ImageWithFallback src={photoUrl} alt="Produce preview" className="w-full h-full object-cover" />
              </div>
            </div>

            {/* DEMO AI Quality Grading Rubric */}
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span>{t.aiCheckTitle}</span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{t.aiDemoBadge}</p>
                </div>
                <button
                  type="button"
                  onClick={handleRunAiDemo}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] shrink-0"
                >
                  Run Quality Check (DEMO)
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {[
                  ['Moisture level normal', moistureOk, setMoistureOk],
                  ['Uniform colour & maturity', uniformColor, setUniformColor],
                  ['No visible pest/rot damage', noPestDamage, setNoPestDamage],
                  ['Cleanly sorted crates/bags', cleanSorting, setCleanSorting],
                ].map(([label, checked, setter]) => (
                  <label key={String(label)} className="flex items-center gap-2 min-h-[36px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(checked)}
                      onChange={(e) => (setter as React.Dispatch<React.SetStateAction<boolean>>)(e.target.checked)}
                      className="h-4 w-4 accent-[var(--accent-primary)]"
                    />
                    <span className="text-[var(--text-primary)]">{String(label)}</span>
                  </label>
                ))}
              </div>
              {aiResult && (
                <div className="border-t border-[var(--border-hairline)] pt-3 text-xs space-y-1">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Suggested Grade: {aiResult.suggestedGrade} · Rubric Score: {aiResult.scoreOutOf100}/100 (DEMO)
                  </div>
                  <p className="text-[var(--text-muted)]">{aiResult.disclaimer}</p>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="farmer-desc" className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
                {lang === 'hi' ? 'फसल विवरण' : 'Crop Notes'}
              </label>
              <textarea
                id="farmer-desc"
                rows={2}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-sm text-[var(--text-primary)]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : t.publishBtn}
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: INCOMING ORDERS & OFFERS */}
      {tab === 'orders' && (
        <div className="space-y-6">
          {myOffers.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {lang === 'hi' ? 'खरीदारों के भाव प्रस्ताव (Offers)' : 'Buyer Price Offers'}
              </h2>
              <div className="space-y-3">
                {myOffers.map((offer) => (
                  <div
                    key={offer.id}
                    className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {offer.cropNameEn} · <span className="font-mono-tabular">{offer.quantityKg} kg</span>
                      </div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {offer.buyerName} offered{' '}
                        <span className="font-mono-tabular font-semibold">{formatInr(offer.offeredPricePerKgInr)}/kg</span>
                        {offer.counterPricePerKgInr ? ` · Countered: ${formatInr(offer.counterPricePerKgInr)}/kg` : ''}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">Status: {offer.status}</div>
                    </div>
                    {offer.status === 'pending' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          placeholder="Counter ₹/kg"
                          aria-label="Counter price per kg"
                          value={counterDrafts[offer.id] ?? ''}
                          onChange={(e) => setCounterDrafts((p) => ({ ...p, [offer.id]: e.target.value }))}
                          className="w-28 min-h-[40px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-xs font-mono-tabular"
                        />
                        <button
                          type="button"
                          onClick={() => handleOfferAction(offer.id, 'counter')}
                          className="min-h-[40px] px-3 rounded-lg border border-[var(--border-hairline)] text-xs font-medium"
                        >
                          Counter
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOfferAction(offer.id, 'accept')}
                          className="min-h-[40px] px-3 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-xs font-medium"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOfferAction(offer.id, 'reject')}
                          className="min-h-[40px] px-3 rounded-lg border border-red-300 dark:border-red-800 text-[var(--status-danger)] text-xs font-medium"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">{t.incomingOrders}</h2>
            {myOrders.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
                {t.noOrders}
              </div>
            ) : (
              <div className="space-y-4">
                {myOrders.map((order) => (
                  <div
                    key={order.id}
                    className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                          <span className="font-mono-tabular">{order.id}</span>
                          <span aria-hidden="true">·</span>
                          <span>{lang === 'hi' ? order.cropNameHi : order.cropNameEn}</span>
                        </div>
                        <div className="text-xs text-[var(--text-muted)] mt-0.5">
                          Buyer: {order.buyerName} · <span className="font-mono-tabular">{order.pricing.quantityKg} kg</span> · Net Payout:{' '}
                          <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                            {formatInr(order.pricing.farmerNetPayoutInr)}
                          </span>
                        </div>
                      </div>
                      <StatusText status={order.status} />
                    </div>

                    <KycAndLogisticsSummary order={order} />

                    {order.status === 'AWAITING_FARMER_CONFIRMATION' && (
                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() => handleOrderDecision(order.id, 'confirm')}
                          className="min-h-[48px] flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] text-sm font-semibold inline-flex items-center justify-center gap-2"
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>{t.acceptOrder}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOrderDecision(order.id, 'reject')}
                          className="min-h-[48px] flex-1 sm:flex-none px-5 py-2.5 rounded-xl border border-red-300 dark:border-red-800 text-[var(--status-danger)] text-sm font-semibold inline-flex items-center justify-center gap-2"
                        >
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          <span>{t.rejectOrder}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: EARNINGS & PAYOUT HISTORY */}
      {tab === 'earnings' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-secondary)]">
            {t.payoutPolicy}
          </div>
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                <tr>
                  <th className="py-3 px-4 font-medium">Order</th>
                  <th className="py-3 px-4 font-medium">Crop</th>
                  <th className="py-3 px-4 font-medium text-right">Gross</th>
                  <th className="py-3 px-4 font-medium text-right">Fee</th>
                  <th className="py-3 px-4 font-medium text-right">Net Payout</th>
                  <th className="py-3 px-4 font-medium">Payout Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {myOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 px-4 font-mono-tabular text-xs">{o.id}</td>
                    <td className="py-3 px-4">{lang === 'hi' ? o.cropNameHi : o.cropNameEn}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular">{formatInr(o.pricing.produceSubtotalInr)}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-[var(--text-muted)]">
                      -{formatInr(o.pricing.farmerCommissionInr)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                      {formatInr(o.pricing.farmerNetPayoutInr)}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <StatusText
                        tone={
                          o.payoutStatus === 'RELEASED_DEMO'
                            ? 'success'
                            : o.payoutStatus === 'PAUSED_DISPUTE' || o.payoutStatus === 'REFUNDED_TO_BUYER_DEMO'
                              ? 'danger'
                              : 'warning'
                        }
                        label={formatPayoutLabel(o.payoutStatus)}
                      />
                    </td>
                  </tr>
                ))}
                {myOrders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-[var(--text-muted)]">
                      No payout records yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: PROFILE & SETTINGS */}
      {tab === 'profile' && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">{user.name}</h2>
              <p className="text-xs text-[var(--text-muted)]">
                {user.village}, {user.district} · {user.phone} · {user.email}
              </p>
            </div>
            <StatusText
              tone={user.kycStatus === 'verified' ? 'success' : 'warning'}
              label={`${t.kycLabel}: ${user.kycStatus.toUpperCase()}`}
            />
          </div>
          <p className="text-xs text-[var(--text-secondary)]">{user.kycNote}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => setLang((p) => (p === 'hi' ? 'en' : 'hi'))}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] text-sm font-medium"
            >
              Switch Language ({t.langToggle})
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-red-300 dark:border-red-800 text-[var(--status-danger)] text-sm font-medium"
            >
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (<= 15% mobile height, 44px+ hitboxes) */}
      <nav
        aria-label="Farmer navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-md grid grid-cols-5 h-16"
      >
        {(
          [
            ['home', t.tabHome, Home],
            ['new', t.tabNewListing, PlusCircle],
            ['orders', t.tabOrders, Package],
            ['earnings', t.tabEarnings, Coins],
            ['profile', t.tabProfile, UserCheck],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              tab === key ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
            }`}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            <span className="truncate max-w-[68px]">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
