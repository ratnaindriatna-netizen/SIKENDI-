import { useEffect, useState } from 'react';

/**
 * Authoritative Server-Synced Clock Store.
 *
 * Syncs once with `/api/server-time` (accounting for half RTT) so the WIB clock and
 * time-based greeting reflect server time rather than being altered by a tampered local clock.
 * Falls back smoothly to device UTC time converted to Asia/Jakarta (WIB) when offline.
 *
 * Uses a single shared 1-second timer across the entire React tree.
 */
let serverOffsetMs = 0;
let initialized = false;
let syncing = false;
let tickInterval: ReturnType<typeof setInterval> | null = null;
let resyncInterval: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

async function syncWithServerTime(): Promise<void> {
  if (syncing || typeof window === 'undefined' || typeof fetch === 'undefined') return;
  syncing = true;
  try {
    const t0 = Date.now();
    const res = await fetch('/api/server-time', {
      method: 'GET',
      cache: 'no-store',
    });
    const t1 = Date.now();
    if (!res.ok) return;
    const data = (await res.json()) as { ok?: boolean; epochMs?: number; utcIso?: string };
    const serverMs =
      typeof data.epochMs === 'number' && Number.isFinite(data.epochMs)
        ? data.epochMs
        : typeof data.utcIso === 'string'
        ? Date.parse(data.utcIso)
        : Number.NaN;
    if (!Number.isNaN(serverMs)) {
      const estimatedRttHalf = Math.max(0, (t1 - t0) / 2);
      serverOffsetMs = serverMs + estimatedRttHalf - t1;
      notifyListeners();
    }
  } catch {
    // Graceful fallback: keep current offset (0 = device UTC converted to WIB)
  } finally {
    syncing = false;
  }
}

function ensureClockRunning() {
  if (typeof window === 'undefined') return;
  if (!initialized) {
    initialized = true;
    void syncWithServerTime();
    window.addEventListener('focus', () => {
      void syncWithServerTime();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void syncWithServerTime();
      }
    });
  }
  if (!tickInterval) {
    tickInterval = setInterval(notifyListeners, 1000);
  }
  if (!resyncInterval) {
    resyncInterval = setInterval(() => {
      void syncWithServerTime();
    }, 5 * 60 * 1000);
  }
}

function cleanupIfIdle() {
  if (listeners.size > 0) return;
  if (tickInterval) {
    clearInterval(tickInterval);
    tickInterval = null;
  }
  if (resyncInterval) {
    clearInterval(resyncInterval);
    resyncInterval = null;
  }
}

/**
 * Returns the current authoritative UTC `Date` synchronized with the server.
 */
export function getServerSyncedNow(): Date {
  return new Date(Date.now() + serverOffsetMs);
}

/**
 * React hook that re-renders every second with the server-synchronized `Date`.
 */
export function useServerWibClock(): Date {
  const [now, setNow] = useState<Date>(() => getServerSyncedNow());

  useEffect(() => {
    const onTick = () => setNow(getServerSyncedNow());
    listeners.add(onTick);
    ensureClockRunning();
    onTick();
    return () => {
      listeners.delete(onTick);
      cleanupIfIdle();
    };
  }, []);

  return now;
}
