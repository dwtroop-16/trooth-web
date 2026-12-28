import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { buildVals } from "./viewModel.js";
import { loadData, submitSourceTip } from "./dataSource.js";
import { hasSupabase } from "./lib/flags.js";
import { SPEAKERS, FORECASTS, ACTUALS, SCORES, CATCOLORS, SUBJECTS } from "./data.js";
import { parsePath, pathFor, pathForClaims, parseClaimsQuery, normalizeDomain } from "./router.js";
import { domainForNiche, parseBoardQuery, parseNicheQuery, pathForBoard } from "./boardFilter.js";
import Header from "./components/Header.jsx";
import Home from "./components/Home.jsx";
import Models from "./components/Models.jsx";
import Footer from "./components/Footer.jsx";
import NotFound from "./components/NotFound.jsx";
import SampleBanner from "./components/SampleBanner.jsx";
import { css } from "./helpers.js";
import {
  initAnalytics,
  trackPageView,
  trackFilterUsed,
  trackSpeakerClicked,
  trackForecastExpanded,
} from "./analytics.js";
import {
  initGa4,
  trackGa4PageView,
  trackViewForecast,
  trackViewSpeaker,
  trackFilterApplied,
  trackSiteSearch,
} from "./ga4.js";

const Profile = lazy(() => import("./components/Profile.jsx"));
const PredictionDetail = lazy(() => import("./components/PredictionDetail.jsx"));
const Method = lazy(() => import("./components/Method.jsx"));
const Changelog = lazy(() => import("./components/Changelog.jsx"));
const Claims = lazy(() => import("./components/Claims.jsx"));
const LogModal = lazy(() => import("./components/LogModal.jsx"));
const AccountModal = lazy(() => import("./components/AccountModal.jsx"));
const Toast = lazy(() => import("./components/Toast.jsx"));

function filtersFromLocation() {
  const parsed = parsePath(window.location.pathname);
  const filters =
    parsed.view === "claims"
      ? parseClaimsQuery(window.location.search)
      : { q: "", domain: "All", grade: "All", speaker: "All", horizon: "All", subject: "All" };
  const home = parsed.view === "home" ? parseBoardQuery(window.location.search) : { board: "", domain: "" };
  const niche = parsed.view === "home" ? parseNicheQuery(window.location.search) : "";
  return { parsed, filters, home, niche };
}

function initialFromLocation() {
  const { parsed, filters, home, niche } = filtersFromLocation();
  const nicheDomain = domainForNiche(niche);
  return {
    view: parsed.view,
    speakerId: parsed.speakerId || null,
    forecastId: parsed.forecastId || null,
    board: home.board || (nicheDomain ? "score" : ""),
    niche: niche || "",
    cat: home.board ? home.domain : (nicheDomain || filters.domain || "All"),
    q: filters.q || "",
    claimStatus: filters.grade || "All",
    claimSpeaker: filters.speaker || "All",
    claimHorizon: filters.horizon || "All",
    claimSubject: filters.subject || "All",
    modal: false,
    toast: "",
    mClaim: "",
    mCat: "Finance",
    mUrl: "",
    submitting: false,
    accountModal: false,
    accountMode: "save",
    aEmail: "",
    aPassword: "",
    accountSubmitting: false,
  };
}

const BUNDLED = {
  speakers: SPEAKERS,
  forecasts: FORECASTS,
  actuals: ACTUALS,
  scores: SCORES,
  CATCOLORS,
  subjects: SUBJECTS,
  source: "live",
};

function SuspenseFallback() {
  return (
    <div style={css("padding:20px;font-family:Newsreader,serif;color:var(--muted);")}>Loading…</div>
  );
}

export default function App() {
  const [state, setStateRaw] = useState(initialFromLocation);
  const [data, setData] = useState(BUNDLED);
  const [session, setSession] = useState(null);
  const toastTimer = useRef(null);
  const authReady = useRef(false);

  useEffect(() => {
    let alive = true;
    loadData()
      .then((d) => { if (alive && d.source === "supabase") setData(d); })
      .catch((err) => console.error("Trooth: live data load failed, using bundled data.", err));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onPop = () => {
      const { parsed, filters, home, niche } = filtersFromLocation();
      const nicheDomain = domainForNiche(niche);
      setStateRaw((prev) => ({
        ...prev,
        view: parsed.view,
        speakerId: parsed.speakerId || null,
        forecastId: parsed.forecastId || null,
        board: parsed.view === "home" ? (home.board || (nicheDomain ? "score" : "")) : "",
        niche: parsed.view === "home" ? niche : "",
        cat: parsed.view === "claims" ? filters.domain : parsed.view === "home" && home.board ? home.domain : parsed.view === "home" && nicheDomain ? nicheDomain : prev.cat,
        q: parsed.view === "claims" ? filters.q : prev.q,
        claimStatus: parsed.view === "claims" ? filters.grade : prev.claimStatus,
        claimSpeaker: parsed.view === "claims" ? filters.speaker : prev.claimSpeaker,
        claimHorizon: parsed.view === "claims" ? filters.horizon : prev.claimHorizon,
        claimSubject: parsed.view === "claims" ? filters.subject : prev.claimSubject,
      }));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await initAnalytics();
      if (cancelled) return;
      trackPageView({
        path: window.location.pathname,
        view: state.view,
        speaker_id: state.speakerId || undefined,
        forecast_id: state.forecastId || undefined,
        domain: state.cat !== "All" ? state.cat : undefined,
        search: window.location.search,
      });
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [state.view, state.speakerId, state.forecastId]);

  const setState = (patch) => setStateRaw((prev) => ({ ...prev, ...patch }));
  const scrollTop = () => window.scrollTo({ top: 0 });

  const navigate = (path, patch = {}) => {
    const [pathname, search = ""] = path.split("?");
    const full = search ? `${pathname}?${search}` : pathname;
    const current = window.location.pathname + window.location.search;
    if (current !== full) window.history.pushState({}, "", full);
    const parsed = parsePath(pathname);
    const claimsFilters = parsed.view === "claims" ? parseClaimsQuery(search ? `?${search}` : "") : null;
    const home = parsed.view === "home" ? parseBoardQuery(search ? `?${search}` : "") : null;
    const niche = parsed.view === "home" ? parseNicheQuery(search ? `?${search}` : "") : "";
    const nicheDomain = domainForNiche(niche);
    setState({
      view: parsed.view,
      speakerId: parsed.speakerId || null,
      forecastId: parsed.forecastId || null,
      board: home ? home.board : "",
      niche,
      ...(home?.board ? { cat: home.domain } : nicheDomain ? { cat: nicheDomain, board: "score" } : {}),
      ...(claimsFilters
        ? {
            cat: claimsFilters.domain,
            q: claimsFilters.q,
            claimStatus: claimsFilters.grade,
            claimSpeaker: claimsFilters.speaker,
            claimHorizon: claimsFilters.horizon,
            claimSubject: claimsFilters.subject,
          }
        : {}),
      ...patch,
    });
    scrollTop();
  };

  const claimsPathFromState = (s) =>
    pathForClaims({
      q: s.q,
      domain: s.cat,
      grade: s.claimStatus,
      speaker: s.claimSpeaker,
      horizon: s.claimHorizon,
      subject: s.claimSubject,
    });

  const setClaimsFilter = (patch, { push = false, replace = false } = {}) => {
    setStateRaw((prev) => {
      const next = { ...prev, ...patch };
      if (Object.prototype.hasOwnProperty.call(patch, "claimStatus") && patch.claimStatus !== prev.claimStatus) {
        trackFilterUsed({
          filter_type: "grade",
          filter_value: patch.claimStatus,
          view: "claims",
          previous_value: prev.claimStatus,
        });
        trackFilterApplied({ filter_type: "grade", filter_value: patch.claimStatus });
      }
      if (Object.prototype.hasOwnProperty.call(patch, "claimSpeaker") && patch.claimSpeaker !== prev.claimSpeaker) {
        trackFilterUsed({
          filter_type: "speaker",
          filter_value: patch.claimSpeaker,
          view: "claims",
          previous_value: prev.claimSpeaker,
        });
        trackFilterApplied({ filter_type: "speaker", filter_value: patch.claimSpeaker });
      }
      if (Object.prototype.hasOwnProperty.call(patch, "claimHorizon") && patch.claimHorizon !== prev.claimHorizon) {
        trackFilterUsed({
          filter_type: "horizon",
          filter_value: patch.claimHorizon,
          view: "claims",
          previous_value: prev.claimHorizon,
        });
        trackFilterApplied({ filter_type: "horizon", filter_value: patch.claimHorizon });
      }
      if (next.view === "claims") {
        const full = claimsPathFromState(next);
        const current = window.location.pathname + window.location.search;
        if (full !== current) {
          if (replace || !push) window.history.replaceState({}, "", full);
          else window.history.pushState({}, "", full);
        }
      }
      return next;
    });
  };

  const openSpeaker = (id, meta = {}) => {
    trackSpeakerClicked({
      speaker_id: id,
      domain: meta.domain,
      rank: meta.rank,
      entry: meta.entry || "card",
      hit_rate: meta.hit_rate,
      n_resolved: meta.n_resolved,
    });
    const speaker = (data.speakers || []).find((s) => s.id === id);
    trackViewSpeaker({ speaker_id: id, speaker_name: speaker?.name });
    navigate(pathFor("profile", id));
  };
  const openClaim = (id, meta = {}) => {
    trackForecastExpanded({
      forecast_id: id,
      speaker_id: meta.speaker_id,
      domain: meta.domain,
      status: meta.status,
      entry: meta.entry || "card",
    });
    const forecast = (data.forecasts || []).find((f) => f.id === id);
    trackViewForecast({
      forecast_id: id,
      speaker_id: meta.speaker_id || forecast?.speaker_id,
      domain: meta.domain || forecast?.domain,
      category: meta.domain || forecast?.domain,
    });
    navigate(pathFor("prediction", id));
  };
  const goHome = () => navigate(pathFor("home"));
  const openBoard = ({ board, domain }) => navigate(pathForBoard({ board, domain }));
  const openSubject = (id) => goClaims({ subject: id, domain: "All", grade: "All", speaker: "All", horizon: "All", q: "" });
  const goMethod = () => navigate(pathFor("method"));
  const goModels = () => navigate(pathFor("models"));
  const goChangelog = () => navigate(pathFor("changelog"));
  const setCat = (c) => {
    const cat = normalizeDomain(c);
    setStateRaw((prev) => {
      if (prev.cat !== cat) {
        trackFilterUsed({
          filter_type: "domain",
          filter_value: cat,
          view: prev.view === "claims" ? "claims" : "home",
          previous_value: prev.cat,
        });
        trackFilterApplied({ filter_type: "domain", filter_value: cat });
      }
      if (prev.view === "claims") {
        const next = { ...prev, cat };
        const full = claimsPathFromState(next);
        const current = window.location.pathname + window.location.search;
        if (full !== current) window.history.pushState({}, "", full);
        return next;
      }
      if (prev.view === "home" && prev.board) {
        const board = prev.board === "pick" && cat !== "Sports" ? "score" : prev.board;
        const full = pathForBoard({ board, domain: cat });
        if (window.location.pathname + window.location.search !== full) window.history.pushState({}, "", full);
        return { ...prev, cat: board === "pick" ? "Sports" : cat, board, niche: "" };
      }
      return { ...prev, cat, niche: "" };
    });
  };
  const openNiche = (nicheId) => {
    setStateRaw((prev) => {
      const domain = domainForNiche(nicheId) || (prev.cat !== "All" ? prev.cat : "Sports");
      const board = prev.board === "pick" && domain === "Sports" ? "pick" : "score";
      const full = pathForBoard({ board, domain, niche: nicheId });
      if (window.location.pathname + window.location.search !== full) window.history.pushState({}, "", full);
      return { ...prev, niche: nicheId || "", board, cat: domain };
    });
  };
  const goClaims = (opts = {}) => {
    // onClick may pass a SyntheticEvent; treat only plain option objects as filters.
    if (!opts || typeof opts !== "object" || typeof opts.preventDefault === "function" || opts.nativeEvent) {
      opts = {};
    }
    const q = opts.q !== undefined ? opts.q : "";
    const domain = opts.domain !== undefined ? opts.domain : "All";
    const grade = opts.grade !== undefined ? opts.grade : "All";
    const speaker = opts.speaker !== undefined ? opts.speaker : "All";
    const horizon = opts.horizon !== undefined ? opts.horizon : "All";
    const subject = opts.subject !== undefined ? opts.subject : "All";
    navigate(
      pathForClaims({ q, domain, grade, speaker, horizon, subject }),
      {
        cat: normalizeDomain(domain),
        q: (q || "").trim(),
        claimStatus: grade || "All",
        claimSpeaker: speaker || "All",
        claimHorizon: horizon || "All",
        claimSubject: subject || "All",
      }
    );
  };

  const flashToast = (text) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setState({ toast: text });
    toastTimer.current = setTimeout(() => setState({ toast: "" }), 2800);
  };

  const loadAuth = async () => {
    if (authReady.current || !hasSupabase) return session;
    authReady.current = true;
    const auth = await import("./lib/supabase.js");
    const sess = await auth.ensureSession();
    setSession(sess);
    auth.onAuthChange((s) => setSession(s));
    return sess;
  };

  const user = session?.user || null;
  const isRegistered = !!user && user.is_anonymous === false;

  const submit = async () => {
    const url = (state.mUrl || "").trim();
    const note = (state.mClaim || "").trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      flashToast("Paste a public source URL (http or https). Tips are not scored.");
      return;
    }
    if (!hasSupabase) {
      flashToast("Tip not stored — no backend. This is not official ingest and is never scored.");
      return;
    }
    const sess = await loadAuth();
    const u = sess?.user;
    if (!u) {
      flashToast("Couldn't verify your session — try refreshing the page.");
      return;
    }
    setState({ submitting: true });
    try {
      await submitSourceTip({
        sourceUrl: url,
        note,
        domain: normalizeDomain(state.mCat).toLowerCase(),
        userId: u.id,
      });
      setState({ modal: false, mClaim: "", mCat: "Finance", mUrl: "" });
      flashToast("Tip queued for Ingest. It is not a forecast and will not be graded.");
    } catch (err) {
      console.error("Trooth: failed to save source tip.", err);
      flashToast("Couldn't save that tip — check your connection and try again.");
    } finally {
      setState({ submitting: false });
    }
  };

  const openAccountModal = () => {
    loadAuth();
    setState({ accountModal: true, accountMode: "save", aEmail: "", aPassword: "" });
  };
  const openTipModal = () => {
    loadAuth();
    setState({ modal: true });
  };
  const closeAccountModal = () => setState({ accountModal: false });
  const setAccountMode = (mode) => setState({ accountMode: mode });

  const validateAccountForm = () => {
    const email = (state.aEmail || "").trim();
    if (!email || !email.includes("@")) {
      flashToast("Enter a valid email address.");
      return null;
    }
    if ((state.aPassword || "").length < 6) {
      flashToast("Password needs to be at least 6 characters.");
      return null;
    }
    return { email, password: state.aPassword };
  };

  const saveAccount = async () => {
    if (!hasSupabase) { flashToast("Can't save an account — the site isn't connected to a backend."); return; }
    const creds = validateAccountForm();
    if (!creds) return;
    setState({ accountSubmitting: true });
    try {
      const auth = await import("./lib/supabase.js");
      const { user: updated } = await auth.upgradeGuest(creds);
      setState({ accountModal: false, aEmail: "", aPassword: "" });
      flashToast(
        updated?.email_confirmed_at
          ? "Account saved — you're all set."
          : "Almost there — check your email to confirm the account."
      );
    } catch (err) {
      console.error("Trooth: failed to save account.", err);
      flashToast(err?.message || "Couldn't save that account — try again.");
    } finally {
      setState({ accountSubmitting: false });
    }
  };

  const loginAccount = async () => {
    if (!hasSupabase) { flashToast("Can't log in — the site isn't connected to a backend."); return; }
    const creds = validateAccountForm();
    if (!creds) return;
    setState({ accountSubmitting: true });
    try {
      const auth = await import("./lib/supabase.js");
      await auth.signIn(creds);
      setState({ accountModal: false, aEmail: "", aPassword: "" });
      flashToast("Signed in.");
    } catch (err) {
      console.error("Trooth: failed to log in.", err);
      flashToast(err?.message || "Couldn't log in — check your email and password.");
    } finally {
      setState({ accountSubmitting: false });
    }
  };

  const logoutAccount = async () => {
    setState({ accountSubmitting: true });
    try {
      const auth = await import("./lib/supabase.js");
      await auth.signOut();
      const sess = await auth.ensureSession();
      setSession(sess);
      setState({ accountModal: false });
      flashToast("Signed out.");
    } catch (err) {
      console.error("Trooth: failed to sign out.", err);
      flashToast("Couldn't sign out — try again.");
    } finally {
      setState({ accountSubmitting: false });
    }
  };

  const account = {
    isRegistered,
    label: isRegistered ? (user.email || "Account") : "Guest",
    userEmail: user?.email || "",
    open: openAccountModal,
    close: closeAccountModal,
    mode: state.accountMode,
    setMode: setAccountMode,
    email: state.aEmail,
    onEmail: (e) => setState({ aEmail: e.target.value }),
    password: state.aPassword,
    onPassword: (e) => setState({ aPassword: e.target.value }),
    save: saveAccount,
    login: loginAccount,
    logout: logoutAccount,
    submitting: state.accountSubmitting,
  };

  const setStateWithClaimsQ = (patch) => {
    // Prefer replaceState while typing q on /claims
    if (state.view === "claims" && Object.prototype.hasOwnProperty.call(patch, "q")) {
      setClaimsFilter(patch, { replace: true });
      return;
    }
    setState(patch);
  };

  const vals = buildVals(
    state,
    {
      setState: setStateWithClaimsQ,
      setClaimsFilter,
      openSpeaker,
      openClaim,
      goHome,
      setCat,
      goMethod,
      goChangelog,
      goClaims,
      goModels,
      openBoard,
      openNiche,
      followLink: navigate,
      openSubject,
      submit,
      account,
      openModal: openTipModal,
    },
    data
  );

  useEffect(() => {
    initGa4();
  }, []);

  useEffect(() => {
    if (state.view === "prediction" && state.forecastId) {
      const forecast = (data.forecasts || []).find((f) => f.id === state.forecastId);
      trackViewForecast({
        forecast_id: state.forecastId,
        speaker_id: forecast?.speaker_id,
        domain: forecast?.domain,
        category: forecast?.domain,
      });
    }
    if (state.view === "profile" && state.speakerId) {
      const speaker = (data.speakers || []).find((s) => s.id === state.speakerId);
      trackViewSpeaker({
        speaker_id: state.speakerId,
        speaker_name: speaker?.name,
      });
    }
  }, [state.view, state.forecastId, state.speakerId, data]);

  const gaSearchClaimCount = (vals.matchingClaims || []).length;
  const gaSearchSuggestionCount = (vals.searchSuggestions || []).length;
  useEffect(() => {
    const q = (state.q || "").trim();
    if (!q) return;
    trackSiteSearch({
      search_term: q,
      result_count: Math.max(gaSearchClaimCount, gaSearchSuggestionCount),
    });
  }, [state.q, gaSearchClaimCount, gaSearchSuggestionCount]);

  useEffect(() => {
    let title = "Trooth";
    if (vals.isNotFound) title = "Not found · Trooth";
    else if (vals.isClaims) title = "Claims · Trooth";
    else if (vals.isModels) title = "Computer models · Trooth";
    else if (vals.isMethod) title = "Method · Trooth";
    else if (vals.isChangelog) title = "Changelog · Trooth";
    else if (vals.isClaims && vals.claimSubject && vals.claimSubject !== "All" && vals.subjectLabel) title = "Who called it? " + vals.subjectLabel + " · Trooth";
    else if (vals.isProfile && vals.p) title = vals.p.name + " · Trooth";
    else if (vals.isPrediction && vals.d) {
      const claim = String(vals.d.claimText || "");
      title = (claim.length > 48 ? claim.slice(0, 48) : claim) + " · Trooth";
    }
    document.title = title;
    trackGa4PageView({
      page_path: window.location.pathname + window.location.search,
      page_location: window.location.href,
      page_title: title,
    });
  }, [vals.isHome, vals.isClaims, vals.isModels, vals.isMethod, vals.isChangelog, vals.isNotFound, vals.isProfile, vals.isPrediction, vals.claimSubject, vals.subjectLabel, vals.p, vals.d, state.view, state.speakerId, state.forecastId, state.q, state.cat, state.claimStatus, state.claimSpeaker, state.claimHorizon, state.board, state.niche]);

  return (
    <div style={css("min-height:100vh;background:var(--paper);font-family:Archivo,sans-serif;color:var(--ink);display:flex;flex-direction:column;")}>
      <Header vals={vals} />
      {(data.source === "static" || data.source === "sample") && <SampleBanner onMethod={goMethod} />}
      <div style={css("flex:1;")}>
        {vals.isHome && <Home vals={vals} openClaim={openClaim} />}
        {vals.isNotFound && <NotFound goHome={goHome} />}
        {vals.isModels && <Models vals={vals} openClaim={openClaim} />}
        <Suspense fallback={<SuspenseFallback />}>
          {vals.isProfile && <Profile vals={vals} openClaim={openClaim} />}
          {vals.isPrediction && <PredictionDetail vals={vals} />}
          {vals.isMethod && <Method goHome={goHome} goChangelog={goChangelog} xRemovedNote={vals.xRemovedNote} />}
          {vals.isChangelog && <Changelog goHome={goHome} xRemovedNote={vals.xRemovedNote} />}
          {vals.isClaims && <Claims vals={vals} openClaim={openClaim} />}
          {vals.modal && <LogModal vals={vals} />}
          {vals.accountModal && <AccountModal vals={vals} />}
          {vals.toast && <Toast text={vals.toast} />}
        </Suspense>
      </div>
      <Footer vals={vals} />
    </div>
  );
}
