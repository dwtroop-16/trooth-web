/**
 * Google Analytics 4 for Trooth.
 *
 * Loads only when VITE_GA4_MEASUREMENT_ID is a non-empty measurement id
 * (for example G-XXXXXXXXXX). Otherwise every export is a safe no-op:
 * no script tag, no dataLayer, no network requests.
 *
 * Pageviews are sent explicitly so SPA route changes are counted once.
 * Never send email or other PII in event parameters.
 */

const GTAG_SRC = "https://www.googletagmanager.com/gtag/js";
const DEFAULT_SEARCH_DEBOUNCE_MS = 400;
const PII_KEY = /email|password|phone|user_id|userid/i;

/** @type {string | null} */
let testMeasurementId = null;
let initialized = false;
let lastPageKey = "";
let lastForecastId = "";
let lastSpeakerId = "";
let searchTimer = null;
let searchDebounceMs = DEFAULT_SEARCH_DEBOUNCE_MS;
/** @type {null | { term: string, count: number }} */
let pendingSearch = null;

function env() {
  return (typeof import.meta !== "undefined" && import.meta.env) || {};
}

/** Measurement id from Vite env, or "" when unset. */
export function getGa4MeasurementId() {
  if (testMeasurementId != null) return testMeasurementId;
  return String(env().VITE_GA4_MEASUREMENT_ID || "").trim();
}

export function isGa4Enabled() {
  return Boolean(getGa4MeasurementId());
}

function hasDom() {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function looksLikeEmail(value) {
  return typeof value === "string" && value.includes("@");
}

function scrubParams(params) {
  if (!params || typeof params !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    if (PII_KEY.test(k)) continue;
    if (looksLikeEmail(v)) continue;
    out[k] = v;
  }
  return out;
}

function sanitizeSearchTerm(raw) {
  const term = String(raw || "").trim();
  if (!term || looksLikeEmail(term)) return "";
  return term;
}

function gtag() {
  if (!hasDom()) return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push(arguments);
}

function ensureGtag() {
  if (!hasDom()) return false;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") window.gtag = gtag;
  return true;
}

function sendEvent(name, params = {}) {
  if (!name || !isGa4Enabled()) return;
  if (!initialized) initGa4();
  if (!initialized || !ensureGtag()) return;
  try {
    window.gtag("event", name, scrubParams(params));
  } catch (err) {
    console.warn("Trooth GA4: event failed.", err);
  }
}

function injectScript(id) {
  if (!hasDom() || !document.head) return;
  const already =
    (typeof document.querySelector === "function" && document.querySelector(`script[data-ga4="${id}"]`)) ||
    (typeof document.head.querySelector === "function" && document.head.querySelector(`script[data-ga4="${id}"]`));
  if (already) return;
  const script = document.createElement("script");
  script.async = true;
  script.src = `${GTAG_SRC}?id=${encodeURIComponent(id)}`;
  if (typeof script.setAttribute === "function") script.setAttribute("data-ga4", id);
  document.head.appendChild(script);
}

/**
 * Inject gtag.js and configure GA4 once. Safe to call repeatedly.
 * Returns true when GA4 is active.
 */
export function initGa4() {
  if (!isGa4Enabled()) return false;
  if (!hasDom()) return false;
  const id = getGa4MeasurementId();
  if (initialized) return true;

  injectScript(id);
  ensureGtag();
  window.gtag("js", new Date());
  window.gtag("config", id, { send_page_view: false });
  initialized = true;
  return true;
}

function currentPagePath() {
  if (!hasDom() || !window.location) return "/";
  return `${window.location.pathname || "/"}${window.location.search || ""}`;
}

function currentPageLocation() {
  if (!hasDom() || !window.location) return "";
  return window.location.href || currentPagePath();
}

function currentPageTitle() {
  if (!hasDom()) return "";
  return document.title || "";
}

/**
 * Send a GA4 page_view. Dedupes consecutive identical path+title so
 * React StrictMode remounts do not double-count the initial pageview.
 */
export function trackGa4PageView({ page_path, page_location, page_title } = {}) {
  if (!isGa4Enabled()) return;
  const path = page_path || currentPagePath();
  const location = page_location || currentPageLocation();
  const title = page_title != null ? page_title : currentPageTitle();
  const key = `${path}|${title}`;
  if (key === lastPageKey) return;
  lastPageKey = key;
  if (!String(path).startsWith("/claim/")) lastForecastId = "";
  if (!String(path).startsWith("/person/")) lastSpeakerId = "";
  sendEvent("page_view", {
    page_path: path,
    page_location: location,
    page_title: title,
  });
}

function displayDomain(raw) {
  const s = String(raw || "").trim();
  if (!s) return undefined;
  if (/^financ/i.test(s)) return "Finance";
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

export function trackViewForecast({
  forecast_id,
  speaker_id,
  domain,
  category,
} = {}) {
  if (!forecast_id) return;
  if (forecast_id === lastForecastId) return;
  lastForecastId = forecast_id;
  const domainLabel = displayDomain(domain);
  const categoryLabel = displayDomain(category) || domainLabel;
  sendEvent("view_forecast", {
    forecast_id,
    speaker_id: speaker_id || undefined,
    domain: domainLabel,
    category: categoryLabel,
  });
}

export function trackViewSpeaker({ speaker_id, speaker_name } = {}) {
  if (!speaker_id) return;
  if (speaker_id === lastSpeakerId) return;
  lastSpeakerId = speaker_id;
  sendEvent("view_speaker", {
    speaker_id,
    speaker_name: speaker_name || undefined,
  });
}

export function trackFilterApplied({ filter_type, filter_value } = {}) {
  if (!filter_type) return;
  sendEvent("filter_applied", {
    filter_type,
    filter_value: filter_value == null ? "" : String(filter_value),
  });
}

function emitSearch(term, resultCount) {
  sendEvent("site_search", {
    search_term: term,
    result_count: Number(resultCount) || 0,
  });
  if ((Number(resultCount) || 0) === 0) {
    sendEvent("zero_result_search", {
      query: term,
      search_term: term,
    });
  }
}

/**
 * Debounced site search. Fires site_search, and zero_result_search when
 * result_count is 0. Empty terms cancel a pending timer and send nothing.
 */
export function trackSiteSearch({ search_term, result_count } = {}) {
  if (!isGa4Enabled()) return;
  const term = sanitizeSearchTerm(search_term);
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  pendingSearch = null;
  if (!term) return;
  const count = Number(result_count) || 0;
  pendingSearch = { term, count };
  searchTimer = setTimeout(() => {
    searchTimer = null;
    const pending = pendingSearch;
    pendingSearch = null;
    if (pending) emitSearch(pending.term, pending.count);
  }, searchDebounceMs);
}

/** Immediate zero-result helper (still gated + PII-safe). Prefer trackSiteSearch. */
export function trackZeroResultSearch({ query, search_term } = {}) {
  const term = sanitizeSearchTerm(search_term || query);
  if (!term) return;
  sendEvent("zero_result_search", {
    query: term,
    search_term: term,
  });
}

/**
 * Alert / notification sign-up. Never pass email or other PII.
 * No alert sign-up form exists in the app yet; call this when one is added.
 */
export function trackAlertSignup({ source, domain, category } = {}) {
  sendEvent("alert_signup", {
    source: source || undefined,
    domain: domain || undefined,
    category: category || undefined,
  });
}

/** Test helper: reset module state between tests. */
export function _resetGa4ForTests() {
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  pendingSearch = null;
  testMeasurementId = null;
  initialized = false;
  lastPageKey = "";
  lastForecastId = "";
  lastSpeakerId = "";
  searchDebounceMs = DEFAULT_SEARCH_DEBOUNCE_MS;
}

/** Test helper: override the measurement id ("" disables GA4). */
export function _setGa4MeasurementIdForTests(id) {
  testMeasurementId = id == null ? "" : String(id).trim();
}

/** Test helper: shorten debounce for unit tests. */
export function _setGa4SearchDebounceMsForTests(ms) {
  searchDebounceMs = Number(ms) || 0;
}

/** Test helper: flush a pending debounced search immediately. */
export function _flushGa4SearchForTests() {
  if (!pendingSearch) return;
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  const pending = pendingSearch;
  pendingSearch = null;
  emitSearch(pending.term, pending.count);
}

export function _ga4InitializedForTests() {
  return initialized;
}
