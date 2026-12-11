/**
 * Web Audio API Notification Sound Engine & Notification Preferences
 * Uses zero external audio files. Follows browser autoplay policy gracefully.
 */

export type NotifSoundType = 'biasa' | 'penting';

export const NOTIF_SOUND_STORAGE_KEY = 'notifSound';
export const NOTIF_LOGIN_POPUP_STORAGE_KEY = 'notifLoginPopup';
export const NOTIF_BROWSER_STORAGE_KEY = 'notifBrowserEnabled';

export interface NotificationPreferences {
  soundEnabled: boolean;
  loginPopupEnabled: boolean;
  browserNotifEnabled: boolean;
  audioBlocked: boolean;
}

type PrefListener = () => void;

const listeners = new Set<PrefListener>();
let audioCtx: AudioContext | null = null;
let audioBlockedState = false;
let pendingBlockedSound: NotifSoundType | null = null;
let lastPlayedAtMs = 0;
let unlockListenerAttached = false;

function notifyPrefListeners() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeNotificationPrefs(listener: PrefListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function safeStorageGet(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function isNotifSoundEnabled(): boolean {
  return safeStorageGet(NOTIF_SOUND_STORAGE_KEY) !== 'off';
}

export function setNotifSoundEnabled(enabled: boolean): void {
  safeStorageSet(NOTIF_SOUND_STORAGE_KEY, enabled ? 'on' : 'off');
  if (!enabled) {
    audioBlockedState = false;
    pendingBlockedSound = null;
  }
  notifyPrefListeners();
}

export function isLoginSummaryPopupEnabled(): boolean {
  return safeStorageGet(NOTIF_LOGIN_POPUP_STORAGE_KEY) !== 'off';
}

export function setLoginSummaryPopupEnabled(enabled: boolean): void {
  safeStorageSet(NOTIF_LOGIN_POPUP_STORAGE_KEY, enabled ? 'on' : 'off');
  notifyPrefListeners();
}

export function isBrowserNotifEnabled(): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  return (
    safeStorageGet(NOTIF_BROWSER_STORAGE_KEY) === 'on' &&
    window.Notification.permission === 'granted'
  );
}

export function getBrowserNotifPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return window.Notification.permission;
}

export async function toggleBrowserNotifPreference(
  enable: boolean
): Promise<{ enabled: boolean; permission: NotificationPermission | 'unsupported' }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    safeStorageSet(NOTIF_BROWSER_STORAGE_KEY, 'off');
    notifyPrefListeners();
    return { enabled: false, permission: 'unsupported' };
  }

  if (!enable) {
    safeStorageSet(NOTIF_BROWSER_STORAGE_KEY, 'off');
    notifyPrefListeners();
    return { enabled: false, permission: window.Notification.permission };
  }

  if (window.Notification.permission === 'granted') {
    safeStorageSet(NOTIF_BROWSER_STORAGE_KEY, 'on');
    notifyPrefListeners();
    return { enabled: true, permission: 'granted' };
  }

  if (window.Notification.permission === 'denied') {
    safeStorageSet(NOTIF_BROWSER_STORAGE_KEY, 'off');
    notifyPrefListeners();
    return { enabled: false, permission: 'denied' };
  }

  try {
    const result = await window.Notification.requestPermission();
    const granted = result === 'granted';
    safeStorageSet(NOTIF_BROWSER_STORAGE_KEY, granted ? 'on' : 'off');
    notifyPrefListeners();
    return { enabled: granted, permission: result };
  } catch {
    safeStorageSet(NOTIF_BROWSER_STORAGE_KEY, 'off');
    notifyPrefListeners();
    return { enabled: false, permission: window.Notification.permission };
  }
}

export function sendBrowserNotificationIfEnabled(title: string, body: string): void {
  if (!isBrowserNotifEnabled()) return;
  try {
    new window.Notification(title, {
      body,
      tag: 'mhkn-qr-portal-notif',
    });
  } catch {
    // Ignore browser notification errors in restricted frames
  }
}

export function getNotificationPreferences(): NotificationPreferences {
  return {
    soundEnabled: isNotifSoundEnabled(),
    loginPopupEnabled: isLoginSummaryPopupEnabled(),
    browserNotifEnabled: isBrowserNotifEnabled(),
    audioBlocked: audioBlockedState,
  };
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function ensureAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new Ctor();
  }
  return audioCtx;
}

function synthesizeChime(ctx: AudioContext, type: NotifSoundType): void {
  const notes =
    type === 'penting'
      ? [880, 880, 1174.7] // tegas: Expired / H-1
      : [659.25, 880]; // biasa: dokumen baru / review
  const gap = type === 'penting' ? 0.18 : 0.14;

  notes.forEach((freq, i) => {
    const t0 = ctx.currentTime + i * gap;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.55);
  });
}

function attachFirstGestureUnlock(): void {
  if (unlockListenerAttached || typeof window === 'undefined') return;
  unlockListenerAttached = true;

  const onFirstGesture = () => {
    unlockListenerAttached = false;
    window.removeEventListener('pointerdown', onFirstGesture, true);
    window.removeEventListener('keydown', onFirstGesture, true);
    void unlockNotifAudio(true);
  };

  window.addEventListener('pointerdown', onFirstGesture, true);
  window.addEventListener('keydown', onFirstGesture, true);
}

/**
 * Unlocks the Web Audio API AudioContext during a user gesture (e.g. clicking Login or the audio nudge).
 * Optionally plays any pending blocked notification sound once unlocked.
 */
export async function unlockNotifAudio(playPending = false): Promise<boolean> {
  if (!isNotifSoundEnabled()) {
    audioBlockedState = false;
    pendingBlockedSound = null;
    notifyPrefListeners();
    return false;
  }
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state === 'running') {
      const queued = pendingBlockedSound;
      audioBlockedState = false;
      pendingBlockedSound = null;
      notifyPrefListeners();
      if (playPending && queued) {
        lastPlayedAtMs = Date.now();
        synthesizeChime(ctx, queued);
      }
      return true;
    }
  } catch {
    // Ignore browser block silently
  }
  return false;
}

/**
 * Plays a gentle Web Audio notification chime once per event.
 * - Debounces simultaneous triggers so bursts play only 1 chime.
 * - Detects browser autoplay block cleanly without throwing errors.
 */
export function playNotifSound(
  type: NotifSoundType,
  options?: { force?: boolean }
): { played: boolean; blocked: boolean } {
  if (!isNotifSoundEnabled()) {
    return { played: false, blocked: false };
  }

  const now = Date.now();
  if (!options?.force && now - lastPlayedAtMs < 900) {
    return { played: false, blocked: false };
  }

  try {
    const ctx = ensureAudioContext();
    if (!ctx) {
      return { played: false, blocked: false };
    }

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Autoplay blocked before user interaction
      });
    }

    // Re-check immediately; if browser still keeps context suspended, flag cleanly for one-click unlock
    if (ctx.state !== 'running') {
      audioBlockedState = true;
      pendingBlockedSound =
        pendingBlockedSound === 'penting' || type === 'penting' ? 'penting' : 'biasa';
      attachFirstGestureUnlock();
      notifyPrefListeners();
      return { played: false, blocked: true };
    }

    lastPlayedAtMs = now;
    audioBlockedState = false;
    pendingBlockedSound = null;
    synthesizeChime(ctx, type);
    return { played: true, blocked: false };
  } catch {
    return { played: false, blocked: false };
  }
}

/**
 * Per-user seen notification IDs persisted in localStorage so unread dots clear once opened.
 */
export function loadSeenNotificationIds(userId: string): string[] {
  const raw = safeStorageGet(`mhkn_seen_notifs_${userId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveSeenNotificationIds(userId: string, ids: string[]): void {
  const deduped = Array.from(new Set(ids)).slice(-300);
  safeStorageSet(`mhkn_seen_notifs_${userId}`, JSON.stringify(deduped));
}
