import type {
  AdminAnalytics,
  AuditLogEntry,
  CropCatalogItem,
  GradingChecklist,
  Listing,
  Offer,
  Order,
  PlatformConfig,
  ProduceGrade,
  PublicUser,
} from '../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// Held strictly in JS memory — never written to localStorage or sessionStorage
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'settu-spa');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...init, headers });
  } catch {
    throw new ApiError('Network connection interrupted. Please check your connection and retry.', 0);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (body?.error) message = body.error;
    }
    if (res.status === 401 && inMemoryToken) {
      inMemoryToken = null;
    }
    throw new ApiError(message, res.status);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export interface DemoAccountSummary {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: PublicUser['role'];
  kycStatus: PublicUser['kycStatus'];
  village: string;
  district: string;
  preferredLang: 'hi' | 'en';
}

export interface BootstrapPayload {
  authenticated: boolean;
  sessionExpired: boolean;
  user: PublicUser | null;
  crops: CropCatalogItem[];
  checklists: GradingChecklist[];
  config: PlatformConfig;
  demoAccounts: DemoAccountSummary[];
  listings: Listing[];
  orders: Order[];
  offers: Offer[];
  analytics: AdminAnalytics | null;
  users: PublicUser[];
  auditLogs: AuditLogEntry[];
}

export const api = {
  getBootstrap: () => request<BootstrapPayload>('/bootstrap'),

  getDemoAccounts: () => request<{ accounts: DemoAccountSummary[] }>('/auth/demo-accounts'),

  login: (identifier: string, password: string) =>
    request<{ token: string; user: PublicUser; bootstrap?: BootstrapPayload }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),

  register: (payload: {
    name: string;
    phone: string;
    email: string;
    password: string;
    role: 'farmer' | 'buyer';
    village: string;
    district: string;
    preferredLang: 'hi' | 'en';
  }) =>
    request<{ token: string; user: PublicUser; bootstrap?: BootstrapPayload }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => request<{ user: PublicUser }>('/auth/me'),

  logout: () =>
    request<{ ok: boolean }>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  uploadImage: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ id: string; url: string; mimeType: string; sizeBytes: number }>('/uploads', {
      method: 'POST',
      body: form,
    });
  },

  getCatalog: () =>
    request<{ crops: CropCatalogItem[]; checklists: GradingChecklist[]; config: PlatformConfig }>('/catalog'),

  runAiDemoGrading: (payload: {
    cropNameEn: string;
    moistureOk: boolean;
    uniformColor: boolean;
    noPestDamage: boolean;
    cleanSorting: boolean;
    hasPhoto: boolean;
  }) =>
    request<{
      isDemoSimulation: true;
      disclaimer: string;
      suggestedGrade: ProduceGrade;
      scoreOutOf100: number;
      checks: string[];
    }>('/ai-grade-demo', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getListings: (params?: Record<string, string>) => {
    const query = params ? `?${new URLSearchParams(params).toString()}` : '';
    return request<{ listings: Listing[] }>(`/listings${query}`);
  },

  createListing: (payload: Record<string, unknown>) =>
    request<{ listing: Listing }>('/listings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  moderateListing: (id: string, status: 'active' | 'rejected' | 'paused', moderationNote: string) =>
    request<{ ok: boolean; status: string }>(`/listings/${id}/moderate`, {
      method: 'PATCH',
      body: JSON.stringify({ status, moderationNote }),
    }),

  getOffers: () => request<{ offers: Offer[] }>('/offers'),

  createOffer: (payload: { listingId: string; quantityKg: number; offeredPricePerKgInr: number; note: string }) =>
    request<{ id: string; status: string }>('/offers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  respondOffer: (id: string, payload: { action: 'accept' | 'reject' | 'counter'; counterPricePerKgInr?: number; note?: string }) =>
    request<{ ok: boolean; status: string }>(`/offers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getOrders: () => request<{ orders: Order[] }>('/orders'),

  createOrder: (payload: {
    listingId: string;
    quantityKg: number;
    deliveryMode: 'settu_delivery' | 'self_pickup';
    deliveryAddress: string;
    offerId?: string;
    idempotencyKey?: string;
  }) =>
    request<{ order: Order; deduplicated?: boolean }>('/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  paySandbox: (orderId: string) =>
    request<{ order: Order; deduplicated?: boolean }>(`/orders/${orderId}/pay-sandbox`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  farmerDecision: (orderId: string, decision: 'confirm' | 'reject', note?: string) =>
    request<{ order: Order }>(`/orders/${orderId}/farmer-decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, note: note ?? '' }),
    }),

  cancelOrder: (orderId: string) =>
    request<{ order: Order }>(`/orders/${orderId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  agentVerify: (
    orderId: string,
    payload: { verifiedWeightKg: number; verifiedGrade: ProduceGrade; verificationNote: string; overrideMismatch?: boolean },
  ) =>
    request<{ order: Order; mismatch: { mismatch: boolean; reason: string | null } }>(
      `/orders/${orderId}/agent-verify`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  updateLogistics: (
    orderId: string,
    payload: {
      action: 'assign_pickup' | 'confirm_pickup' | 'mark_in_transit' | 'confirm_delivery';
      driverId?: string;
      vehicleNumber?: string;
      pickupScheduledAt?: string;
      proofUrl?: string;
      note?: string;
    },
  ) =>
    request<{ order: Order }>(`/orders/${orderId}/logistics`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  buyerDecision: (
    orderId: string,
    payload: {
      decision: 'accept' | 'dispute';
      reason?: string;
      evidenceNote?: string;
      evidencePhotoUrl?: string;
      rating?: number;
      review?: string;
    },
  ) =>
    request<{ order: Order }>(`/orders/${orderId}/buyer-decision`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resolveDispute: (disputeId: string, resolution: 'release_to_farmer' | 'refund_to_buyer', resolutionNote: string) =>
    request<{ order: Order }>(`/disputes/${disputeId}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ resolution, resolutionNote }),
    }),

  getAdminAnalytics: () => request<{ analytics: AdminAnalytics }>('/admin/analytics'),
  getAdminUsers: () => request<{ users: PublicUser[] }>('/admin/users'),
  updateKyc: (userId: string, kycStatus: PublicUser['kycStatus'], kycNote: string) =>
    request<{ user: PublicUser }>(`/admin/users/${userId}/kyc`, {
      method: 'PATCH',
      body: JSON.stringify({ kycStatus, kycNote }),
    }),
  addCatalogItem: (payload: Record<string, unknown>) =>
    request<{ id: string }>('/admin/catalog', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePlatformConfig: (payload: PlatformConfig) =>
    request<{ config: PlatformConfig }>('/admin/config', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getAuditLogs: () => request<{ logs: AuditLogEntry[] }>('/admin/audit-logs'),
  exportCsv: () => request<string>('/admin/export-csv'),
};
