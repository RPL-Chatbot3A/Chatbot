export const GUEST_QUERY_LIMIT = 5;

const GUEST_ID_KEY = "aura_guest_id";
const GUEST_COUNT_KEY = "aura_guest_query_count";
const GUEST_MESSAGES_KEY = "aura_guest_messages";

function readCookie(name) {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function writeCookie(name, value, days = 30) {
  if (typeof document === "undefined") return;
  const maxAge = days * 24 * 60 * 60;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

function generateGuestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `guest_${crypto.randomUUID()}`;
  }
  const rand = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `guest_${rand}_aurafst`;
}

export function getOrCreateGuestId() {
  let id = null;
  try {
    id = localStorage.getItem(GUEST_ID_KEY);
  } catch {
    // ignore storage errors
  }

  if (!id || id.length < 16) {
    id = readCookie(GUEST_ID_KEY);
  }

  if (!id || id.length < 16) {
    id = generateGuestId();
  }

  try {
    localStorage.setItem(GUEST_ID_KEY, id);
  } catch {
    // ignore storage errors
  }
  writeCookie(GUEST_ID_KEY, id);
  return id;
}

export function getGuestQueryCount() {
  try {
    const raw = localStorage.getItem(GUEST_COUNT_KEY);
    const parsed = Number.parseInt(raw || "0", 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function setGuestQueryCount(count) {
  const safe = Math.max(0, Number.parseInt(String(count || 0), 10) || 0);
  try {
    localStorage.setItem(GUEST_COUNT_KEY, String(safe));
  } catch {
    // ignore
  }
  return safe;
}

export function getGuestMessages() {
  try {
    const raw = localStorage.getItem(GUEST_MESSAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGuestMessages(messages) {
  try {
    localStorage.setItem(
      GUEST_MESSAGES_KEY,
      JSON.stringify(Array.isArray(messages) ? messages : [])
    );
  } catch {
    // ignore
  }
}

export function clearGuestChatState() {
  try {
    localStorage.removeItem(GUEST_MESSAGES_KEY);
    localStorage.removeItem(GUEST_COUNT_KEY);
  } catch {
    // ignore
  }
}
