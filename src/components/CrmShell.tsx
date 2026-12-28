'use client';

import { useEffect, useState } from 'react';

interface BootResponse {
  ok?: boolean;
  needsSignIn?: boolean;
  error?: string;
  backend?: 'firestore' | 'local';
  me?: {
    id: string;
    name: string;
    email: string;
    role: string;
    title: string;
  };
  users?: unknown[];
  leads?: Array<{ id?: string }>;
  nextCursor?: string | null;
  deletedIds?: string[];
  packBuiltAt?: string | null;
  deltaOnly?: boolean;
  incrementalDelta?: boolean;
  syncedAt?: string;
  syncKey?: string;
  webhooks?: unknown[];
  campaigns?: unknown[];
  settings?: unknown;
  zapier?: { endpoint: string; configured: boolean } | null;
}

const IDB_NAME = 'amdari-crm-cache-v1';
const IDB_STORE = 'packs';
const IDB_PACK_KEY = 'base-pack';
const IDB_BOOT_KEY = 'boot-snapshot';

interface CachedPackRecord {
  builtAt: string;
  leads: Array<{ id?: string }>;
}

interface CachedBootRecord {
  savedAt: string;
  syncedAt: string;
  syncKey: string;
  packBuiltAt?: string | null;
  boot: BootResponse;
}

function withIdbStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore, resolve: (val: T) => void) => void,
  fallback: T
): Promise<T> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(fallback);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onerror = () => resolve(fallback);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction(IDB_STORE, mode);
          tx.onabort = () => {
            db.close();
            resolve(fallback);
          };
          tx.onerror = () => {
            db.close();
            resolve(fallback);
          };
          fn(tx.objectStore(IDB_STORE), (val) => {
            db.close();
            resolve(val);
          });
        } catch {
          db.close();
          resolve(fallback);
        }
      };
    } catch {
      resolve(fallback);
    }
  });
}

function readIdbKey<T>(key: string): Promise<T | null> {
  return withIdbStore<T | null>(
    'readonly',
    (store, resolve) => {
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    },
    null
  );
}

function writeIdbKey(key: string, val: unknown): Promise<void> {
  return withIdbStore<void>(
    'readwrite',
    (store, resolve) => {
      const req = store.put(val, key);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    },
    undefined
  );
}

function deleteIdbKey(key: string): Promise<void> {
  return withIdbStore<void>(
    'readwrite',
    (store, resolve) => {
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    },
    undefined
  );
}

async function readCachedPack(): Promise<CachedPackRecord | null> {
  const val = await readIdbKey<CachedPackRecord>(IDB_PACK_KEY);
  return val && val.builtAt && Array.isArray(val.leads) ? val : null;
}

async function readCachedBoot(): Promise<CachedBootRecord | null> {
  const val = await readIdbKey<CachedBootRecord>(IDB_BOOT_KEY);
  return val && val.boot && Array.isArray(val.boot.leads) ? val : null;
}

export default function CrmShell() {
  const [status, setStatus] = useState<'loading' | 'auth' | 'error' | 'ready'>('loading');
  const [boot, setBoot] = useState<BootResponse | null>(null);
  const [fallbackCache, setFallbackCache] = useState<CachedBootRecord | null>(null);
  const [cachedBannerAt, setCachedBannerAt] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loadingMsg, setLoadingMsg] = useState('Checking your Amdari Comms session...');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('auth_error') || '';
    if (err) {
      setAuthError(err);
      window.history.replaceState({}, '', window.location.pathname);
    }

    let cancelled = false;
    (async () => {
      let cachedBoot: CachedBootRecord | null = null;
      try {
        const [cachedPack, bootSnap] = await Promise.all([readCachedPack(), readCachedBoot()]);
        cachedBoot = bootSnap;
        if (!cancelled && bootSnap) setFallbackCache(bootSnap);

        const qs = new URLSearchParams({ chunked: '1', limit: '2000' });
        if (cachedPack?.builtAt) {
          qs.set('knownBuiltAt', cachedPack.builtAt);
          if (
            bootSnap?.syncedAt &&
            bootSnap?.syncKey &&
            bootSnap.packBuiltAt === cachedPack.builtAt
          ) {
            qs.set('knownSyncedAt', bootSnap.syncedAt);
            qs.set('knownSyncKey', bootSnap.syncKey);
          }
        }

        const res = await fetch(`/api/crm/bootstrap?${qs.toString()}`, { cache: 'no-store' });
        const data = (await res.json().catch(() => ({}))) as BootResponse;
        if (cancelled) return;
        if (res.status === 401 || data.needsSignIn) {
          void deleteIdbKey(IDB_BOOT_KEY);
          setFallbackCache(null);
          setStatus('auth');
          return;
        }
        if (!res.ok || !data.ok) {
          setLoadError(data.error || `Could not load CRM data (HTTP ${res.status}).`);
          setStatus('error');
          return;
        }

        const leadMap = new Map<string, { id?: string }>();
        const deleted = new Set(Array.isArray(data.deletedIds) ? data.deletedIds : []);

        if (
          data.deltaOnly &&
          data.incrementalDelta &&
          cachedBoot?.boot?.leads &&
          data.syncKey &&
          cachedBoot.syncKey === data.syncKey
        ) {
          for (const l of cachedBoot.boot.leads) {
            if (l?.id) leadMap.set(l.id, l);
          }
          if (Array.isArray(data.leads)) {
            for (const l of data.leads) {
              if (l?.id) leadMap.set(l.id, l);
            }
          }
        } else if (
          data.deltaOnly &&
          cachedPack &&
          data.packBuiltAt &&
          data.packBuiltAt === cachedPack.builtAt
        ) {
          for (const l of cachedPack.leads) {
            if (l?.id) leadMap.set(l.id, l);
          }
          if (Array.isArray(data.leads)) {
            for (const l of data.leads) {
              if (l?.id) leadMap.set(l.id, l);
            }
          }
        } else {
          if (Array.isArray(data.leads)) {
            for (const l of data.leads) {
              if (l?.id) leadMap.set(l.id, l);
            }
          }
          let cursor = data.nextCursor || null;

          while (cursor && !cancelled) {
            const isDeltaPage = cursor.startsWith('delta:');
            if (isDeltaPage && data.packBuiltAt) {
              void writeIdbKey(IDB_PACK_KEY, {
                builtAt: data.packBuiltAt,
                leads: Array.from(leadMap.values()),
              });
            }
            setLoadingMsg(`Loading CRM pipeline (${leadMap.size.toLocaleString()} leads loaded)...`);
            const pageRes = await fetch(
              `/api/crm/leads?limit=2000&after=${encodeURIComponent(cursor)}`,
              { cache: 'no-store' }
            );
            if (pageRes.status === 401) {
              void deleteIdbKey(IDB_BOOT_KEY);
              setStatus('auth');
              return;
            }
            if (!pageRes.ok) {
              throw new Error(`Failed loading leads page (HTTP ${pageRes.status})`);
            }
            const pageData = (await pageRes.json()) as {
              ok?: boolean;
              leads?: Array<{ id?: string }>;
              nextCursor?: string | null;
            };
            if (!pageData.ok) {
              throw new Error('Failed loading leads page');
            }
            if (Array.isArray(pageData.leads)) {
              for (const l of pageData.leads) {
                if (l?.id) leadMap.set(l.id, l);
              }
            }
            cursor = pageData.nextCursor || null;
          }
        }

        for (const id of deleted) {
          leadMap.delete(id);
        }

        if (cancelled) return;
        const assembledBoot: BootResponse = {
          ...data,
          leads: Array.from(leadMap.values()),
          nextCursor: null,
        };
        if (data.syncedAt && data.syncKey) {
          void writeIdbKey(IDB_BOOT_KEY, {
            savedAt: new Date().toISOString(),
            syncedAt: data.syncedAt,
            syncKey: data.syncKey,
            packBuiltAt: data.packBuiltAt || null,
            boot: assembledBoot,
          } satisfies CachedBootRecord);
        }
        setCachedBannerAt(null);
        setBoot(assembledBoot);
        setStatus('ready');
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : 'Network error while loading CRM data.');
          setStatus('error');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (status !== 'ready' || !boot) return;

    let unmount: (() => void) | undefined;
    let active = true;

    import('@/lib/client/crm-engine').then((mod) => {
      if (!active) return;
      unmount = mod.mountAmdariCrm(boot, {
        onNeedsSignIn: () => {
          void deleteIdbKey(IDB_BOOT_KEY);
          setBoot(null);
          setStatus('auth');
        },
        onSignOut: () => {
          void deleteIdbKey(IDB_BOOT_KEY);
          setBoot(null);
          setStatus('auth');
        },
      });
    });

    return () => {
      active = false;
      if (unmount) unmount();
    };
  }, [status, boot]);

  if (status === 'loading') {
    return (
      <div className="crm-auth">
        <div className="crm-auth-card" style={{ textAlign: 'center' }}>
          <div className="mark" style={{ margin: '0 auto 14px' }}>
            A
          </div>
          <h1 style={{ fontSize: '22px', color: '#fff', margin: '0 0 6px' }}>Amdari CRM</h1>
          <p style={{ margin: 0, color: '#A8BCC2', fontSize: '13.5px' }}>
            {loadingMsg}
          </p>
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="crm-auth">
        <div className="crm-auth-card" style={{ textAlign: 'center' }}>
          <div className="mark" style={{ margin: '0 auto 14px' }}>
            A
          </div>
          <h1 style={{ fontSize: '22px', color: '#fff', margin: '0 0 8px' }}>
            Could not load CRM data
          </h1>
          <p style={{ margin: '0 0 18px', color: '#FFB4AB', fontSize: '13.5px', lineHeight: 1.5 }}>
            {loadError || 'Temporary database or network issue. Your session is still active.'}
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="crm-sso-btn"
              style={{ width: 'auto', padding: '10px 20px', cursor: 'pointer', border: 0 }}
              onClick={() => window.location.reload()}
            >
              Retry
            </button>
            {fallbackCache?.boot?.leads ? (
              <button
                type="button"
                className="crm-sso-btn"
                style={{
                  width: 'auto',
                  padding: '10px 18px',
                  cursor: 'pointer',
                  border: '1px solid rgba(255,255,255,0.25)',
                  background: 'rgba(255,255,255,0.08)',
                }}
                onClick={() => {
                  setCachedBannerAt(fallbackCache.savedAt);
                  setBoot(fallbackCache.boot);
                  setStatus('ready');
                }}
              >
                Open cached snapshot ({new Date(fallbackCache.savedAt).toLocaleTimeString()})
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  if (status === 'auth') {
    return (
      <div className="crm-auth">
        <div className="crm-auth-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <svg viewBox="0 0 222 54" style={{ height: '34px', width: 'auto', display: 'block' }} role="img" aria-label="Amdari">
              <circle cx="24.5" cy="26" r="20.5" fill="#fff" />
              <path
                d="M15.5 35.5L24.5 15.5L33.5 35.5"
                fill="none"
                stroke="#1D6B75"
                strokeWidth="3.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <g
                fill="none"
                stroke="#fff"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M56 37.5V13.5L66 27L76 13.5V37.5" />
                <path d="M90 13.5H104C112 13.5 112 13.5 112 21.5V31.5C112 37.5 112 37.5 106 37.5H97M90 22V37.5" />
                <path d="M134 37.5L145.5 13.5L157 37.5" />
                <path d="M177 37.5V13.5H191C199 13.5 199 26.5 191 26.5H182M189 26.5L198 37.5" />
                <path d="M214 13.5V37.5" />
              </g>
            </svg>
          </div>

          <div
            style={{
              fontSize: '11px',
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: 'var(--gold2)',
              fontWeight: 700,
              marginBottom: '6px',
            }}
          >
            Sales Intelligence · One Ecosystem
          </div>
          <h1 style={{ fontSize: '25px', color: '#fff', margin: '0 0 10px' }}>
            Welcome to Amdari CRM
          </h1>
          <p style={{ margin: '0 0 22px', color: '#B5CDD3', fontSize: '14px', lineHeight: 1.55 }}>
            Sign in with your <strong style={{ color: '#fff' }}>Amdari Comms</strong> account to open
            your sales pipeline, Clarity sessions, and live Zapier leads.
          </p>

          {authError ? (
            <div className="crm-auth-err" role="alert">
              {authError}
            </div>
          ) : null}

          <a href="/api/auth/comms" className="crm-sso-btn">
            Sign in with Amdari Comms
          </a>

          <p
            style={{
              margin: '18px 0 0',
              fontSize: '12px',
              color: '#7FA3AC',
              textAlign: 'center',
              lineHeight: 1.5,
            }}
          >
            Same email and password you already use on Amdari Comms. No separate credentials needed.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div id="app">
        <aside className="rail">
          <div className="brand">
            <svg className="logo" viewBox="0 0 222 54" role="img" aria-label="Amdari">
              <circle cx="24.5" cy="26" r="20.5" fill="#fff" />
              <path
                d="M15.5 35.5L24.5 15.5L33.5 35.5"
                fill="none"
                stroke="#1D6B75"
                strokeWidth="3.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <g
                fill="none"
                stroke="#fff"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M56 37.5V13.5L66 27L76 13.5V37.5" />
                <path d="M90 13.5H104C112 13.5 112 13.5 112 21.5V31.5C112 37.5 112 37.5 106 37.5H97M90 22V37.5" />
                <path d="M134 37.5L145.5 13.5L157 37.5" />
                <path d="M177 37.5V13.5H191C199 13.5 199 26.5 191 26.5H182M189 26.5L198 37.5" />
                <path d="M214 13.5V37.5" />
              </g>
            </svg>
            <small>Sales intelligence</small>
          </div>
          <div className="navlbl">Workspace</div>
          <nav id="nav" style={{ display: 'grid', gap: '2px' }} />
          <div className="sp" />
          <div id="bil" className="bil" />
          <div className="foot">
            <div className="live">
              <span className="dot" />
              Live · <span id="dt" />
            </div>
            Zapier source of truth · Signed in via Amdari Comms.
          </div>
        </aside>
        <main>
          <div className="top">
            <button
              className="tbtn mbtn"
              aria-label="Open menu"
              onClick={() => document.body.classList.toggle('navopen')}
            >
              <svg className="ic" viewBox="0 0 24 24">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <div className="search">
              <svg className="ic" viewBox="0 0 24 24">
                <path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3" />
              </svg>
              <input
                id="gs"
                placeholder="Search any lead by name"
                onInput={(e) => {
                  const fn = (window as unknown as { gsearch?: (v: string) => void }).gsearch;
                  if (fn) fn((e.target as HTMLInputElement).value);
                }}
                autoComplete="off"
              />
              <kbd>Ctrl K</kbd>
              <div id="sres" />
            </div>
            <button
              className="tbtn"
              id="bell"
              title="Alerts"
              aria-label="Alerts"
              onClick={() => {
                const w = window as unknown as { go?: (p: string) => void };
                if (w.go) w.go('alerts');
              }}
            />
            <button
              className="tbtn"
              id="thm"
              title="Light or dark"
              aria-label="Switch light or dark"
              onClick={() => {
                const w = window as unknown as { theme?: () => void };
                if (w.theme) w.theme();
              }}
            />
            <div className="who" id="who" />
          </div>
          <div id="pg" />
        </main>
      </div>
      <div id="bi" hidden />
      <div id="layer" />
      {cachedBannerAt ? (
        <div
          style={{
            position: 'fixed',
            bottom: '14px',
            right: '14px',
            zIndex: 9999,
            background: '#1E293B',
            color: '#FDE68A',
            border: '1px solid rgba(253, 230, 138, 0.35)',
            borderRadius: '10px',
            padding: '8px 12px',
            fontSize: '12.5px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
          }}
        >
          <span>
            Cached snapshot ({new Date(cachedBannerAt).toLocaleString()}) — live sync failed
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              background: '#FDE68A',
              color: '#0F172A',
              border: 0,
              borderRadius: '6px',
              padding: '3px 9px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Retry sync
          </button>
          <button
            type="button"
            aria-label="Dismiss cache notice"
            onClick={() => setCachedBannerAt(null)}
            style={{
              background: 'transparent',
              color: '#CBD5E1',
              border: 0,
              cursor: 'pointer',
              fontSize: '14px',
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      ) : null}
      <div
        className="navscrim"
        onClick={() => document.body.classList.remove('navopen')}
      />
    </>
  );
}
