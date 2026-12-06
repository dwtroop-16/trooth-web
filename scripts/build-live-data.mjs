#!/usr/bin/env node
/**
 * Build live site bundle from Trooth ingest + scorer + actuals (read-only sources).
 * Does not invent forecasts, actuals, or grades. Does not scrape.
 */
import { avatarFor } from "../src/avatar.js";
import { existsSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { publicChangelogDay } from "../src/changelogPublic.js";
import { buildKickoffStatusIndex, withKickoffStatus } from "../src/kickoffStatus.js";
import { loadScorerBoardFiles } from "../src/boardProvenance.js";
import { countRemovalStubs, xFieldsFromIngest } from "../src/xSource.js";
import { actualFilesToRead, cliActualCredit } from "../src/nwsCli.js";
import { nceiAccessed, nceiActualCredit } from "../src/nceiActual.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SITE = join(__dirname, "..");
const ROOT = "/workspace/trooth";

// Every upstream day dump (YYYY-MM-DD.jsonl) is wired in automatically so a new
// Ingest day cannot be silently dropped from the board. .bak / suffixed files are ignored.
const DAY_JSONL = /^\d{4}-\d{2}-\d{2}\.jsonl$/;
const FORECAST_FILES = readdirSync(join(ROOT, "ingest/forecasts"))
  .filter((f) => DAY_JSONL.test(f))
  .sort()
  .map((f) => `ingest/forecasts/${f}`);
const ACTUAL_FILES = [
  "data/actuals/nws-knyc.jsonl",
  "data/actuals/nfl-2025-week1.jsonl",
  "data/actuals/nfl-2025-titles.jsonl",
  "data/actuals/nfl-2025-w2w4.jsonl",
  "data/actuals/nfl-2025-w5w14.jsonl",
  "data/actuals/nfl-2025-w15playoffs.jsonl",
  "data/actuals/nfl-2025-v190-titles-mvp.jsonl",
  "data/actuals/nfl-2025-reg1-05o.jsonl",
  "data/actuals/nfl-2025-reg2-05o.jsonl",
  "data/actuals/nfl-2025-reg3-05o.jsonl",
  "data/actuals/nfl-2025-reg4-05o.jsonl",
  "data/actuals/nfl-2025-reg5-05o.jsonl",
  "data/actuals/nfl-2025-reg6-05o.jsonl",
  "data/actuals/nfl-2025-reg7-05o.jsonl",
  "data/actuals/nfl-2025-reg8-05o.jsonl",
  "data/actuals/nfl-2025-reg10-05o.jsonl",
  "data/actuals/nfl-2025-reg12-05o.jsonl",
  "data/actuals/nfl-2025-reg13-05o.jsonl",
  "data/actuals/nfl-2025-reg14-05o.jsonl",
  "data/actuals/nfl-2025-reg16-05o.jsonl",
  "data/actuals/nfl-2025-reg18-05o.jsonl",
  "data/actuals/nfl-2025-post1-05o.jsonl",
  "data/actuals/nfl-2025-post2-05o.jsonl",
  "data/actuals/nfl-2025-post4-05o.jsonl",
  "data/actuals/ncaa-fbs-2025-titles.jsonl",
  "data/actuals/ncaa-fbs-2025-w1.jsonl",
  "data/actuals/ncaa-fbs-2025-05l-addon.jsonl",
  "data/actuals/ncaa-fbs-2025-reg1-remainder.jsonl",
  "data/actuals/ncaa-fbs-2025-reg2.jsonl",
  "data/actuals/ncaa-fbs-2025-reg4.jsonl",
  "data/actuals/ncaa-fbs-2025-reg6.jsonl",
  "data/actuals/ncaa-fbs-2025-reg8.jsonl",
  "data/actuals/ncaa-fbs-2025-reg9.jsonl",
  "data/actuals/ncaa-fbs-2025-reg10.jsonl",
  "data/actuals/ncaa-fbs-2025-reg13.jsonl",
  "data/actuals/ncaa-fbs-2025-cfp1-cfp4.jsonl",
  "data/actuals/fbs-2026-typed.jsonl",
  "data/actuals/nfl-2026-typed.jsonl",
  "data/actuals/fred-macro-2025.jsonl",
  "data/actuals/politics-2024-president.jsonl",
  "data/actuals/nfl-2025-w2.jsonl",
  "data/actuals/fbs-2025-untyped-american.jsonl",
  "data/actuals/fbs-2025-untyped-big-12.jsonl",
  "data/actuals/fbs-2025-untyped-big-ten.jsonl",
  "data/actuals/fbs-2025-untyped-conference-usa.jsonl",
  "data/actuals/fbs-2025-untyped-independent.jsonl",
  "data/actuals/fbs-2025-untyped-mac.jsonl",
  "data/actuals/fbs-2025-untyped-sec.jsonl",
];
const SCORES_FILE = "scorer/results/scores.jsonl";
const SPEAKERS_REG = "speakers-v1.json";
// Game catalogs (v1.1.0) carry kickoff_status verified|pending (schema-v1.md v1.3.2). Read for
// kickoff status only (2026 and 2025 catalogs); a pending game's horizon_end placeholder never reaches the bundle.
const KICKOFF_CATALOG_FILES = [
  "games-2026-fbs.json",
  "games-2026-nfl.json",
  "games-2025-fbs.json",
  "games-2025-nfl.json",
];
const SUBJECTS_FILES = [
  "subjects-v1.json",
  "games-2025-nfl.json",
  "games-2026-nfl.json",
];


function readJsonl(path) {
  const text = readFileSync(path, "utf8");
  const rows = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    rows.push(JSON.parse(t));
  }
  return rows;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function kebabCase(name) {
  return String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function initialsFromName(name) {
  const parts = String(name || "")
    .replace(/\(.*?\)/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  const first = parts[0][0] || "";
  const last = parts[parts.length - 1][0] || "";
  return (first + last).toUpperCase();
}

/** America/New_York calendar date from ISO horizon_end (UTC). */
function nyDateFromIso(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // en-CA yields YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function computeMatchKey(forecast, subjectsById) {
  const domain = forecast.domain;
  const subjectId = forecast.subject?.id || "";
  const unit = forecast.claim?.unit == null ? "" : String(forecast.claim.unit);
  const sub = subjectsById[subjectId];
  let token;
  const kind = sub?.horizon_token;
  if (kind === "event_id" || domain === "sports" || domain === "politics") {
    // sports/politics event_id: token = subject.id
    token = subjectId;
  } else if (kind === "station_local_date" || domain === "weather") {
    token = nyDateFromIso(forecast.horizon_end);
  } else if (kind === "ny_session_date" || domain === "finance") {
    token = nyDateFromIso(forecast.horizon_end);
  } else {
    token = subjectId || nyDateFromIso(forecast.horizon_end);
  }
  if (!token) token = subjectId || "";
  return `${domain}|${subjectId}|${token}|${unit}`;
}

function loadSubjectCatalog() {
  const byId = {};
  for (const rel of SUBJECTS_FILES) {
    const path = join(ROOT, rel);
    try {
      const data = readJson(path);
      const list = data.subjects || [];
      for (const s of list) {
        if (s && s.id) byId[s.id] = s;
      }
    } catch (err) {
      // Optional catalogs (e.g. missing FBS) — skip quietly.
      console.warn(`skip subjects file ${rel}: ${err.message}`);
    }
  }
  return byId;
}

function siteSubject(s) {
  return {
    id: s.id,
    label: s.label || s.id,
    domain: s.domain,
    unit: s.unit == null ? "" : s.unit,
  };
}

function mapScore(row) {
  return {
    schema_version: row.schema_version || "1.1.0",
    id: row.id,
    forecast_id: row.forecast_id,
    actual_id: row.actual_id ?? null,
    match_key: row.match_key,
    status: row.status,
    hit: row.hit ?? null,
    error: row.error == null ? null : Number(row.error),
    abs_error: row.abs_error == null ? null : Number(row.abs_error),
    ape: row.ape == null ? null : Number(row.ape),
    brier: row.brier == null ? null : Number(row.brier),
    scored_at: row.scored_at,
    actual_value: row.actual_value ?? null,
    comparison_method: row.comparison_method ?? null,
    winner_slug: row.winner_slug ?? null,
  };
}

// Legal 05b condition 5 / 09-attribution-footers: KNYC observation actuals (api.weather.gov)
// must credit "National Weather Service" on the card, not the "NWS" abbreviation.
function actualSourceName(row, fileRel = "") {
  const ncei = nceiActualCredit(fileRel, row);
  if (ncei) return ncei;
  const cli = cliActualCredit(fileRel, row);
  if (cli) return cli;
  const url = row.source?.url || "";
  if (/^https:\/\/api\.weather\.gov\//.test(url)) return "National Weather Service";
  return row.source?.name || "Official print";
}

function retentionFields(src) {
  if (!src || !src.retention_note) return {};
  return {
    observation_ref: src.observation_ref ?? null,
    observation_ref_display: src.observation_ref_display ?? "plain_text_no_link",
    retrieved_at: src.retrieved_at ?? null,
    retention_note: src.retention_note,
  };
}

function mapActual(row, fileRel = "") {
  const ncei = nceiActualCredit(fileRel, row);
  return {
    schema_version: row.schema_version || "1.1.0",
    id: row.id,
    match_key: row.match_key,
    domain: row.domain,
    value: row.value,
    unit: row.unit,
    observed_at: row.observed_at,
    source: {
      name: actualSourceName(row, fileRel),
      url: row.source?.url || "/method",
      // Legal 05b Clarification 2026-10-02: aged-out KNYC observations keep the endpoint link
      // and carry the stored timestamped URL (plain text, never linked) plus a retention note.
      ...retentionFields(row.source),
      ...(ncei && row.source?.source_id ? { source_id: row.source.source_id } : {}),
    },
    status: row.status,
    ...(ncei ? { accessed: nceiAccessed(row).value || null, revisable: row.revisable === true || row.revisable === "true" } : {}),
    ...(ncei && row.note ? { note: row.note } : {}),
  };
}

function build() {
  const subjectsById = loadSubjectCatalog();
  const registry = readJson(join(ROOT, SPEAKERS_REG));
  const regByName = Object.fromEntries(
    (registry.speakers || []).map((s) => [s.name, s])
  );

  const forecastsRaw = [];
  for (const rel of FORECAST_FILES) {
    forecastsRaw.push(...readJsonl(join(ROOT, rel)));
  }

  const scoresRaw = readJsonl(join(ROOT, SCORES_FILE));
  const scoreByForecast = Object.fromEntries(scoresRaw.map((s) => [s.forecast_id, s]));

  let cliOnDisk = [];
  try {
    cliOnDisk = readdirSync(join(ROOT, "data/actuals"))
      .filter((name) => /^nws-(?:cli|ncei)-.*\.jsonl$/.test(name))
      .sort()
      .map((name) => `data/actuals/${name}`);
  } catch {
    cliOnDisk = [];
  }
  const actualRels = actualFilesToRead(ACTUAL_FILES, {
    cliNames: cliOnDisk,
    existing: (rel) => existsSync(join(ROOT, rel)),
  });
  const actualsRaw = [];
  for (const rel of actualRels) {
    for (const row of readJsonl(join(ROOT, rel))) actualsRaw.push({ row, fileRel: rel });
  }
  // Keep all unique actual ids (scores join by actual_id). Same match_key can
  // appear in early week dumps and later typed 05o files with different ids.
  const actualById = new Map();
  for (const item of actualsRaw) {
    const a = item.row;
    if (!a?.id) continue;
    const prev = actualById.get(a.id);
    if (!prev || (a.status === "resolved" && prev.row.status !== "resolved")) {
      actualById.set(a.id, item);
    }
  }

  // Speakers: unique by speaker.name
  const speakerMeta = new Map(); // name -> { counts by domain, org, accounts }
  for (const f of forecastsRaw) {
    const name = f.speaker?.name;
    if (!name) continue;
    let meta = speakerMeta.get(name);
    if (!meta) {
      meta = {
        name,
        org: f.speaker?.org || "",
        domainCounts: Object.create(null),
        accounts: new Set(),
      };
      speakerMeta.set(name, meta);
    }
    if (f.speaker?.org) meta.org = f.speaker.org;
    const d = f.domain || "sports";
    meta.domainCounts[d] = (meta.domainCounts[d] || 0) + 1;
    const st = f.source?.type;
    const acct = f.source?.account;
    if (acct && (st === "x" || st === "outlet")) {
      meta.accounts.add(st === "x" ? `x:${acct}` : `outlet:${acct}`);
    }
  }

  const speakers = [];
  const speakerIdByName = new Map();
  const sortedNames = [...speakerMeta.keys()].sort((a, b) => a.localeCompare(b));
  for (const name of sortedNames) {
    const meta = speakerMeta.get(name);
    const reg = regByName[name];
    const id = reg?.id || kebabCase(name);
    const domainCounts = meta.domainCounts;
    let domain = reg?.domain || "sports";
    let best = -1;
    for (const [d, n] of Object.entries(domainCounts)) {
      if (n > best) {
        best = n;
        domain = d;
      }
    }
    const avatar = avatarFor(id);
    speakers.push({
      id,
      name,
      org: meta.org || reg?.org || "",
      ...(reg?.show ? { show: reg.show } : {}),
      accounts: [...meta.accounts].sort(),
      domain,
      avatar,
      initials: initialsFromName(name),
      bio: "",
    });
    speakerIdByName.set(name, id);
  }

  const kickoffIndex = buildKickoffStatusIndex(
    KICKOFF_CATALOG_FILES.map((rel) => readJson(join(ROOT, rel))),
    (msg) => console.warn(`kickoff status: ${msg}`)
  );

  const forecasts = [];
  const usedSubjectIds = new Set();
  for (const f of forecastsRaw) {
    const score = scoreByForecast[f.id];
    const match_key =
      (score && score.match_key) || computeMatchKey(f, subjectsById);
    const speaker_id = speakerIdByName.get(f.speaker?.name) || kebabCase(f.speaker?.name);
    const subject = {
      id: f.subject?.id,
      label: f.subject?.label || f.subject?.id,
    };
    if (subject.id) usedSubjectIds.add(subject.id);
    const xFields = xFieldsFromIngest(f);
    forecasts.push(withKickoffStatus({
      schema_version: f.schema_version || "1.1.0",
      id: f.id,
      speaker_id,
      captured_at: f.captured_at,
      published_at: f.published_at,
      source: {
        type: f.source?.type,
        url: f.source?.url,
        account: f.source?.account ?? null,
        // Cite-only hosts (Legal 05bh/05bi/05ay): article title and date, from Ingest data only.
        ...(f.source?.title !== undefined ? { title: f.source.title } : {}),
        ...(f.source?.published_at ? { published_at: f.source.published_at } : {}),
      },
      speaker: {
        name: f.speaker?.name,
        org: f.speaker?.org || "",
      },
      domain: f.domain,
      subject,
      horizon_end: f.horizon_end,
      claim: {
        text: f.claim?.text,
        type: f.claim?.type,
        value: f.claim?.value,
        unit: f.claim?.unit == null ? "" : f.claim.unit,
        probability: f.claim?.probability ?? null,
        band: f.claim?.band ?? null,
      },
      scorable: !!f.scorable,
      unscorable_reason: f.unscorable_reason ?? null,
      match_key,
      ...(xFields || {}),
    }, kickoffIndex));
  }

  const SUBJECTS = {};
  for (const sid of usedSubjectIds) {
    const cat = subjectsById[sid];
    if (cat) {
      SUBJECTS[sid] = siteSubject(cat);
    } else {
      const fromF = forecasts.find((x) => x.subject.id === sid);
      SUBJECTS[sid] = {
        id: sid,
        label: fromF?.subject?.label || sid,
        domain: fromF?.domain || "sports",
        unit: fromF?.claim?.unit ?? "",
      };
    }
  }

  const ACTUALS = [...actualById.values()].map((item) => mapActual(item.row, item.fileRel));
  const SCORES = scoresRaw.map(mapScore);

  const statusCounts = {};
  for (const s of SCORES) {
    statusCounts[s.status] = (statusCounts[s.status] || 0) + 1;
  }
  const resolvedActuals = ACTUALS.filter((a) => a.status === "resolved").length;

  const bundle = {
    generated_at: new Date().toISOString(),
    source: "live",
    SPEAKERS: speakers,
    FORECASTS: forecasts,
    ACTUALS,
    SCORES,
    SUBJECTS,
  };

  const genDir = join(SITE, "src/generated");
  mkdirSync(genDir, { recursive: true });
  const outPath = join(genDir, "liveBundle.json");
  writeFileSync(outPath, JSON.stringify(bundle, null, 2) + "\n");

  const dataJs = `// Auto-generated by scripts/build-live-data.mjs — do not edit by hand.
// Live Trooth bundle (ingest + scorer + official actuals). source: "live".

import live from "./generated/liveBundle.json" with { type: "json" };

export const DOMAINS = ["Finance", "Sports", "Weather", "Politics"];

export const CATCOLORS = {
  Finance: { color: "#1F6F5C", tint: "#E3EFEA" },
  Sports: { color: "#B4571F", tint: "#F6E9DE" },
  Weather: { color: "#2E6BA6", tint: "#E1EBF4" },
  Politics: { color: "#9A3B5A", tint: "#F4E4EA" },
};

// Official-print allowlist (schema v1.1.0). Politics: SOS / FEC / congress.gov only.
export const OFFICIAL_PRINT = {
  finance: { name: "FRED", url: "https://fred.stlouisfed.org/series/SP500" },
  weather: { name: "NWS", url: "https://api.weather.gov/stations/KNYC/observations" },
  sports: { name: "NFL official box score", url: "https://www.nfl.com/scores/" },
  politics: { name: "FEC certified canvass", url: "https://www.fec.gov/" },
};

export const SUBJECTS = live.SUBJECTS;
export const SPEAKERS = live.SPEAKERS;
export const FORECASTS = live.FORECASTS;
export const ACTUALS = live.ACTUALS;
export const SCORES = live.SCORES;
export const DATA_SOURCE = live.source || "live";
export const GENERATED_AT = live.generated_at || null;
`;
  writeFileSync(join(SITE, "src/data.js"), dataJs);

  // Team labels for profile division/team boards (browser-safe; no /workspace/trooth fetch)
  const nflTeams = readJson(join(ROOT, "nfl-team-ids-v1.json"));
  const fbsTeams = readJson(join(ROOT, "ncaa-fbs-team-ids-v1.json"));
  const teamLabels = { nfl: {}, fbs: {} };
  for (const [slug, meta] of Object.entries(nflTeams.teams || {})) {
    teamLabels.nfl[slug] = (meta && meta.label) || slug;
  }
  for (const [slug, meta] of Object.entries(fbsTeams.teams || {})) {
    teamLabels.fbs[slug] = (meta && meta.label) || slug;
  }
  // Rubric v1.3.10 boards from Scorer: exact-score people board, winner pick record, models board.
  // Kept in their own file so exact-score rankings, winner picks and models never mix.
  // This script only reads scorer board files and writes src/generated/boards.json.
  // It does not write scorer/results. TROOTH_BOARD_DIR selects the input directory
  // (default scorer/results; the unpublished min-3 preview is scorer/preview-2026-11-06-min3).
  // There is no fallback: rubric must be 1.3.10 and min_resolved must be 3, or the build throws.
  // Join key is speaker_id (pagemap v1.2.0). Until Scorer emits it, fall back to name + org and warn.
  const regList = registry.speakers || [];
  const idByNameOrg = new Map(speakers.map((sp) => [sp.name + "|" + (sp.org || ""), sp.id]));
  const idByName = new Map(speakers.map((sp) => [sp.name, sp.id]));
  for (const r of regList) {
    if (!idByNameOrg.has(r.name + "|" + (r.org || ""))) idByNameOrg.set(r.name + "|" + (r.org || ""), r.id);
    if (!idByName.has(r.name)) idByName.set(r.name, r.id);
  }
  const fallbackNames = new Set();
  const unjoinedNames = new Set();
  const joinRow = (row) => {
    if (row.speaker_id) return row;
    const id = idByNameOrg.get(row.speaker + "|" + (row.org || "")) || idByName.get(row.speaker) || null;
    (id ? fallbackNames : unjoinedNames).add(`${row.speaker} (${row.org || "no org"})`);
    return { ...row, speaker_id: id, speaker_id_fallback: true };
  };
  const boardDirRel = process.env.TROOTH_BOARD_DIR || "scorer/results";
  const loadedBoards = loadScorerBoardFiles(join(ROOT, boardDirRel), boardDirRel);
  const boardsOut = {};
  for (const item of loadedBoards.files) {
    const v = item.board[item.key];
    boardsOut[item.key] = Array.isArray(v)
      ? v.map(joinRow)
      : Object.fromEntries(Object.entries(v || {}).map(([k, rows]) => [k, (rows || []).map(joinRow)]));
  }
  boardsOut.rubric = loadedBoards.rubric;
  boardsOut.min_resolved = loadedBoards.min_resolved;
  boardsOut.provenance = loadedBoards.provenance;
  if (fallbackNames.size || unjoinedNames.size) {
    console.warn(
      `WARNING: ${fallbackNames.size + unjoinedNames.size} Scorer board speakers have speaker_id null; ` +
        `name + org fallback joined ${fallbackNames.size}, ${unjoinedNames.size} unjoined.\n` +
        `  fallback: ${[...fallbackNames].sort().join("; ")}\n  unjoined: ${[...unjoinedNames].sort().join("; ")}`,
    );
  }
  writeFileSync(join(SITE, "src/generated/boards.json"), JSON.stringify(boardsOut, null, 2) + "\n");
  // speakers-v1.json 1.5.0: kind person | model | outlet_feed. Only person ranks on people boards.
  const speakerKinds = Object.fromEntries(regList.map((r) => [r.id, r.kind || "person"]));
  writeFileSync(join(SITE, "src/generated/speakerKinds.json"), JSON.stringify(speakerKinds, null, 2) + "\n");

  writeFileSync(join(SITE, "src/generated/teamLabels.json"), JSON.stringify(teamLabels, null, 2) + "\n");

  // X removal stubs (ingest/x-removed/*.jsonl). Missing directory writes a zero count.
  // Does not change forecasts, scores, or boards.
  let xLines = [];
  try {
    const xDir = join(ROOT, "ingest/x-removed");
    for (const name of readdirSync(xDir).filter((f) => f.endsWith(".jsonl")).sort()) {
      xLines.push(readFileSync(join(xDir, name), "utf8"));
    }
  } catch {
    xLines = [];
  }
  writeFileSync(join(SITE, "src/generated/xRemoved.json"), JSON.stringify(countRemovalStubs(xLines.join("\n")), null, 2) + "\n");

  // Changelog days into site working copy
  const changelogSrc = join(ROOT, "changelog");
  const changelogDst = join(SITE, "src/changelog");
  mkdirSync(changelogDst, { recursive: true });
  const days = readdirSync(changelogSrc)
    .map((f) => f.match(/^(\d{4}-\d{2}-\d{2})\.json$/))
    .filter(Boolean)
    .map((m) => m[1])
    .sort();
  // Public sections only (corrections / voids / retractions, whitelisted fields). errors[],
  // skipped[], note_* and other internal fields never reach the shipped bundle.
  for (const d of days) {
    const day = JSON.parse(readFileSync(join(changelogSrc, d + ".json"), "utf8"));
    writeFileSync(join(changelogDst, d + ".json"), JSON.stringify(publicChangelogDay(day), null, 2) + "\n");
  }

  const sas = SCORES.find(
    (s) =>
      s.status === "hit" &&
      s.match_key === "sports|nfl-2025-super-bowl-champion|nfl-2025-super-bowl-champion|enum"
  );
  const sasForecast = sas && forecasts.find((f) => f.id === sas.forecast_id);

  const summary = {
    forecasts: forecasts.length,
    speakers: speakers.length,
    actuals: ACTUALS.length,
    actuals_resolved: resolvedActuals,
    scores: SCORES.length,
    scores_by_status: statusCounts,
    subjects: Object.keys(SUBJECTS).length,
    sas_seattle_hit: !!sas,
    sas_forecast_id: sas?.forecast_id || null,
    sas_speaker_id: sasForecast?.speaker_id || null,
    out: outPath,
    changelogs: days,
  };
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

build();
