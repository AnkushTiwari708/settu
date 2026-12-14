import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LogOut, Moon, Sun, User as UserIcon } from 'lucide-react';
import type {
  AdminAnalytics,
  AuditLogEntry,
  CropCatalogItem,
  GradingChecklist,
  Listing,
  Offer,
  Order,
  PlatformConfig,
  PublicUser,
} from './shared/types.ts';
import { DEFAULT_PLATFORM_CONFIG } from './shared/workflow.ts';
import { api, setAuthToken, type DemoAccountSummary } from './lib/api.ts';
import { AuthModal } from './components/ui.tsx';
import { FarmerWorkspace } from './components/FarmerWorkspace.tsx';
import { BuyerWorkspace } from './components/BuyerWorkspace.tsx';
import { AdminOpsWorkspace } from './components/AdminOpsWorkspace.tsx';

type WorkspaceTab = 'buyer' | 'farmer' | 'ops';

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceTab>('buyer');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  const [user, setUser] = useState<PublicUser | null>(null);
  const userRef = useRef<PublicUser | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountSummary[]>([]);
  const [authOpen, setAuthOpen] = useState(false);

  const [crops, setCrops] = useState<CropCatalogItem[]>([]);
  const [checklists, setChecklists] = useState<GradingChecklist[]>([]);
  const [config, setConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [listings, setListings] = useState<Listing[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [adminUsers, setAdminUsers] = useState<PublicUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const toggleTheme = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('settu_theme', next ? 'dark' : 'light');
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  const refreshData = useCallback(async (activeUser?: PublicUser | null) => {
    const currentUser = activeUser !== undefined ? activeUser : userRef.current;
    setLoadError(null);
    try {
      const [catRes, demoRes] = await Promise.all([api.getCatalog(), api.getDemoAccounts()]);
      setCrops(catRes.crops);
      setChecklists(catRes.checklists);
      setConfig(catRes.config);
      setDemoAccounts(demoRes.accounts);

      const listingScope =
        currentUser?.role === 'admin'
          ? { scope: 'admin' }
          : currentUser?.role === 'farmer'
            ? { scope: 'mine' }
            : undefined;
      const listRes = await api.getListings(listingScope);
      setListings(listRes.listings);

      if (currentUser) {
        const [ordersRes, offersRes] = await Promise.all([api.getOrders(), api.getOffers()]);
        setOrders(ordersRes.orders);
        setOffers(offersRes.offers);

        if (currentUser.role === 'admin') {
          const [anRes, uRes, audRes] = await Promise.all([
            api.getAdminAnalytics(),
            api.getAdminUsers(),
            api.getAuditLogs(),
          ]);
          setAnalytics(anRes.analytics);
          setAdminUsers(uRes.users);
          setAuditLogs(audRes.logs);
        } else {
          setAnalytics(null);
          setAdminUsers([]);
          setAuditLogs([]);
        }
      } else {
        setOrders([]);
        setOffers([]);
        setAnalytics(null);
        setAdminUsers([]);
        setAuditLogs([]);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load marketplace data.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void refreshData(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAuthenticated(token: string, authedUser: PublicUser) {
    setAuthToken(token);
    userRef.current = authedUser;
    setUser(authedUser);
    if (authedUser.role === 'farmer') setWorkspace('farmer');
    else if (authedUser.role === 'buyer') setWorkspace('buyer');
    else setWorkspace('ops');
    await refreshData(authedUser);
    notify(`Signed in as ${authedUser.name} (${authedUser.role.replace('_', ' ')})`, 'success');
  }

  async function handleSignOut() {
    try {
      await api.logout();
    } catch {
      // clear local session regardless
    }
    setAuthToken(null);
    userRef.current = null;
    setUser(null);
    await refreshData(null);
    notify('Signed out.', 'success');
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Bar Contract: 3 clean single-line zones */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Wordmark */}
          <button
            type="button"
            onClick={() => setWorkspace('buyer')}
            className="text-xl font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded-md px-1"
          >
            Settu
          </button>

          {/* Zone 2: Concise single-line navigation links + theme toggle */}
          <nav aria-label="Main navigation" className="flex items-center gap-4 sm:gap-6 text-sm font-medium overflow-x-auto">
            <button
              type="button"
              onClick={() => setWorkspace('buyer')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                workspace === 'buyer'
                  ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Buyer Market
            </button>
            <button
              type="button"
              onClick={() => setWorkspace('farmer')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                workspace === 'farmer'
                  ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Farmer Portal
            </button>
            <button
              type="button"
              onClick={() => setWorkspace('ops')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                workspace === 'ops'
                  ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Admin & Ops
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1 px-2 rounded-lg hover:bg-[var(--bg-subtle)]"
            >
              {darkMode ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
              <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {user ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAuthOpen(true)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 max-w-[160px]"
                  title={`${user.name} (${user.role})`}
                >
                  <UserIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{user.name.split(' ')[0]} · {user.role.replace('_', ' ')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  aria-label="Sign out"
                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-ink)] text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {toast && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                toast.tone === 'error'
                  ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-[var(--status-danger)]'
                  : 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
              }`}
            >
              <span>{toast.message}</span>
              <button type="button" onClick={() => setToast(null)} className="underline text-xs shrink-0">
                Dismiss
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-72 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] animate-pulse" />
            ))}
          </div>
        ) : loadError ? (
          <div className="max-w-xl mx-auto px-4 py-12 text-center space-y-4">
            <p className="text-sm text-[var(--status-danger)]">{loadError}</p>
            <button
              type="button"
              onClick={() => refreshData()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] text-sm font-medium"
            >
              Retry Connection
            </button>
          </div>
        ) : workspace === 'farmer' ? (
          <FarmerWorkspace
            user={user}
            crops={crops}
            listings={listings}
            orders={orders}
            offers={offers}
            onRefresh={() => refreshData()}
            onNotify={notify}
            onSignOut={handleSignOut}
            onOpenAuth={() => setAuthOpen(true)}
          />
        ) : workspace === 'ops' ? (
          <AdminOpsWorkspace
            user={user}
            crops={crops}
            checklists={checklists}
            listings={listings}
            orders={orders}
            config={config}
            analytics={analytics}
            users={adminUsers}
            auditLogs={auditLogs}
            onRefresh={() => refreshData()}
            onNotify={notify}
            onOpenAuth={() => setAuthOpen(true)}
          />
        ) : (
          <BuyerWorkspace
            user={user}
            crops={crops}
            listings={listings}
            orders={orders}
            offers={offers}
            config={config}
            onRefresh={() => refreshData()}
            onNotify={notify}
            onOpenAuth={() => setAuthOpen(true)}
          />
        )}
      </main>

      {/* Honest Prototype Footer */}
      <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] py-6 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div>
            Settu — Direct Farm-to-Buyer Marketplace Prototype (Indore Pilot Demo)
          </div>
          <div>
            Demo Notice: AI quality grading, sandbox payments, and sample mandi reference prices are simulated; no real escrow or KYC documents are processed.
          </div>
        </div>
      </footer>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        demoAccounts={demoAccounts}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
