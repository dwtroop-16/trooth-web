import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  getGa4MeasurementId,
  isGa4Enabled,
  initGa4,
  trackGa4PageView,
  trackViewForecast,
  trackViewSpeaker,
  trackFilterApplied,
  trackSiteSearch,
  trackZeroResultSearch,
  trackAlertSignup,
  _resetGa4ForTests,
  _setGa4MeasurementIdForTests,
  _setGa4SearchDebounceMsForTests,
  _flushGa4SearchForTests,
  _ga4InitializedForTests,
} from "./ga4.js";

const SRC = dirname(fileURLToPath(import.meta.url));

const saved = {
  window: globalThis.window,
  document: globalThis.document,
  fetch: globalThis.fetch,
};

function installDom({ title = "Trooth", pathname = "/", search = "", href } = {}) {
  const scripts = [];
  const attrs = new WeakMap();
  const head = {
    children: scripts,
    appendChild(el) {
      scripts.push(el);
      el.parentNode = head;
      return el;
    },
    querySelector(sel) {
      const m = String(sel).match(/script\[data-ga4="([^"]+)"\]/);
      if (!m) return null;
      return scripts.find((s) => (attrs.get(s) || {})["data-ga4"] === m[1]) || null;
    },
  };
  const documentStub = {
    head,
    title,
    querySelector(sel) {
      return head.querySelector(sel);
    },
    createElement(tag) {
      const el = {
        tagName: String(tag).toUpperCase(),
        async: false,
        src: "",
        parentNode: null,
        setAttribute(name, value) {
          const next = { ...(attrs.get(el) || {}), [name]: String(value) };
          attrs.set(el, next);
        },
        getAttribute(name) {
          return (attrs.get(el) || {})[name] ?? null;
        },
      };
      return el;
    },
  };
  const location = {
    pathname,
    search,
    href: href || `https://trooth.app${pathname}${search}`,
  };
  const windowStub = {
    document: documentStub,
    location,
    dataLayer: undefined,
    gtag: undefined,
  };
  globalThis.document = documentStub;
  globalThis.window = windowStub;
  globalThis.location = location;
  return { scripts, documentStub, location, windowStub };
}

function uninstallDom() {
  if (saved.window === undefined) delete globalThis.window;
  else globalThis.window = saved.window;
  if (saved.document === undefined) delete globalThis.document;
  else globalThis.document = saved.document;
  if (saved.fetch === undefined) delete globalThis.fetch;
  else globalThis.fetch = saved.fetch;
  try {
    delete globalThis.location;
  } catch {
    /* ignore */
  }
  try {
    delete globalThis.dataLayer;
    delete globalThis.gtag;
  } catch {
    /* ignore */
  }
}

function dataLayerEntries() {
  return (globalThis.window?.dataLayer || []).map((entry) => Array.from(entry));
}

function eventCalls() {
  return dataLayerEntries().filter((entry) => entry[0] === "event");
}

beforeEach(() => {
  _resetGa4ForTests();
  globalThis.fetch = () => {
    throw new Error("GA4 must not call fetch");
  };
});

afterEach(() => {
  _resetGa4ForTests();
  uninstallDom();
});

test("GA4 is disabled and helpers no-op when VITE_GA4_MEASUREMENT_ID is unset", () => {
  assert.equal(getGa4MeasurementId(), "");
  assert.equal(isGa4Enabled(), false);
  assert.equal(initGa4(), false);
  assert.equal(_ga4InitializedForTests(), false);
  assert.doesNotThrow(() => trackGa4PageView({ page_path: "/" }));
  assert.doesNotThrow(() => trackViewForecast({ forecast_id: "f1" }));
  assert.doesNotThrow(() => trackViewSpeaker({ speaker_id: "s1" }));
  assert.doesNotThrow(() => trackFilterApplied({ filter_type: "domain", filter_value: "Sports" }));
  assert.doesNotThrow(() => trackSiteSearch({ search_term: "chiefs", result_count: 2 }));
  assert.doesNotThrow(() => trackZeroResultSearch({ query: "zzzz" }));
  assert.doesNotThrow(() => trackAlertSignup({ source: "footer" }));
  assert.equal(globalThis.dataLayer, undefined);
  assert.equal(globalThis.window?.dataLayer, undefined);
});

test("empty measurement id stays a no-op and injects no script", () => {
  const { scripts } = installDom();
  _setGa4MeasurementIdForTests("   ");
  assert.equal(isGa4Enabled(), false);
  assert.equal(initGa4(), false);
  trackGa4PageView({ page_path: "/", page_title: "Trooth" });
  trackSiteSearch({ search_term: "rain", result_count: 0 });
  _flushGa4SearchForTests();
  assert.equal(scripts.length, 0);
  assert.equal(globalThis.window.dataLayer, undefined);
});

test("init injects gtag.js and configures without an automatic page_view", () => {
  const { scripts } = installDom();
  _setGa4MeasurementIdForTests("G-TEST123456");
  assert.equal(initGa4(), true);
  assert.equal(initGa4(), true);
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, "https://www.googletagmanager.com/gtag/js?id=G-TEST123456");
  assert.equal(scripts[0].async, true);
  assert.ok(Array.isArray(globalThis.window.dataLayer));
  assert.equal(typeof globalThis.window.gtag, "function");

  const entries = dataLayerEntries();
  assert.equal(entries[0][0], "js");
  assert.equal(entries[1][0], "config");
  assert.equal(entries[1][1], "G-TEST123456");
  assert.equal(entries[1][2].send_page_view, false);
  assert.equal(eventCalls().length, 0);
});

test("SPA page_view tracks route changes once and does not double-count", () => {
  installDom({ title: "Trooth", pathname: "/" });
  _setGa4MeasurementIdForTests("G-TEST123456");
  initGa4();

  trackGa4PageView({
    page_path: "/",
    page_location: "https://trooth.app/",
    page_title: "Trooth",
  });
  trackGa4PageView({
    page_path: "/",
    page_location: "https://trooth.app/",
    page_title: "Trooth",
  });
  trackGa4PageView({
    page_path: "/claims",
    page_location: "https://trooth.app/claims",
    page_title: "Claims · Trooth",
  });

  const views = eventCalls().filter((entry) => entry[1] === "page_view");
  assert.equal(views.length, 2);
  assert.deepEqual(views[0][2], {
    page_path: "/",
    page_location: "https://trooth.app/",
    page_title: "Trooth",
  });
  assert.equal(views[1][2].page_path, "/claims");
  assert.equal(views[1][2].page_title, "Claims · Trooth");
});

test("custom event helpers send CRO parameters and drop PII", () => {
  installDom();
  _setGa4MeasurementIdForTests("G-TEST123456");
  initGa4();

  trackViewForecast({
    forecast_id: "fct_01ABC",
    speaker_id: "cbs-pete-prisco",
    domain: "sports",
    category: "sports",
  });
  trackViewForecast({
    forecast_id: "fct_01ABC",
    speaker_id: "cbs-pete-prisco",
  });
  trackViewSpeaker({ speaker_id: "cbs-pete-prisco", speaker_name: "Pete Prisco" });
  trackFilterApplied({ filter_type: "grade", filter_value: "Hit" });
  trackAlertSignup({
    source: "footer",
    domain: "Sports",
    email: "person@example.com",
  });
  trackZeroResultSearch({ query: "no-such-speaker", search_term: "no-such-speaker" });
  trackZeroResultSearch({ query: "hidden@example.com" });

  const names = eventCalls().map((entry) => entry[1]);
  assert.deepEqual(names, [
    "view_forecast",
    "view_speaker",
    "filter_applied",
    "alert_signup",
    "zero_result_search",
  ]);

  const forecast = eventCalls().find((entry) => entry[1] === "view_forecast")[2];
  assert.equal(forecast.forecast_id, "fct_01ABC");
  assert.equal(forecast.speaker_id, "cbs-pete-prisco");
  assert.equal(forecast.domain, "Sports");
  assert.equal(forecast.category, "Sports");

  const speaker = eventCalls().find((entry) => entry[1] === "view_speaker")[2];
  assert.equal(speaker.speaker_id, "cbs-pete-prisco");
  assert.equal(speaker.speaker_name, "Pete Prisco");

  const filter = eventCalls().find((entry) => entry[1] === "filter_applied")[2];
  assert.equal(filter.filter_type, "grade");
  assert.equal(filter.filter_value, "Hit");

  const signup = eventCalls().find((entry) => entry[1] === "alert_signup")[2];
  assert.equal(signup.source, "footer");
  assert.equal(signup.email, undefined);

  const zero = eventCalls().find((entry) => entry[1] === "zero_result_search")[2];
  assert.equal(zero.query, "no-such-speaker");
  assert.equal(zero.search_term, "no-such-speaker");
});

test("site_search is debounced and emits zero_result_search for empty results", () => {
  installDom();
  _setGa4MeasurementIdForTests("G-TEST123456");
  _setGa4SearchDebounceMsForTests(30);
  initGa4();

  trackSiteSearch({ search_term: "ch", result_count: 4 });
  trackSiteSearch({ search_term: "chi", result_count: 3 });
  trackSiteSearch({ search_term: "chiefs", result_count: 2 });
  assert.equal(eventCalls().length, 0);
  _flushGa4SearchForTests();

  let searches = eventCalls().filter((entry) => entry[1] === "site_search");
  assert.equal(searches.length, 1);
  assert.equal(searches[0][2].search_term, "chiefs");
  assert.equal(searches[0][2].result_count, 2);
  assert.equal(eventCalls().filter((entry) => entry[1] === "zero_result_search").length, 0);

  trackSiteSearch({ search_term: "zzzz-no-match", result_count: 0 });
  _flushGa4SearchForTests();
  searches = eventCalls().filter((entry) => entry[1] === "site_search");
  const zeros = eventCalls().filter((entry) => entry[1] === "zero_result_search");
  assert.equal(searches.length, 2);
  assert.equal(zeros.length, 1);
  assert.equal(zeros[0][2].query, "zzzz-no-match");
  assert.equal(zeros[0][2].search_term, "zzzz-no-match");
});

test("app surfaces import and trigger the GA4 helpers", () => {
  const app = readFileSync(join(SRC, "App.jsx"), "utf8");
  assert.match(app, /initGa4/);
  assert.match(app, /trackGa4PageView/);
  assert.match(app, /trackViewForecast/);
  assert.match(app, /trackViewSpeaker/);
  assert.match(app, /trackFilterApplied/);
  assert.match(app, /trackSiteSearch/);
});
