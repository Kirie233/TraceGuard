import {
  classifyByLocalLists,
  clearStoredAdultDatabase,
  getBundledAdultDatabase,
  getSettings,
  getStoredAdultDatabase,
  normalizeAiResult,
  parseAdultDatabaseText,
  saveStoredAdultDatabase,
  sanitizeForAi
} from "./shared.js";

const HISTORY_QUERY_LIMIT = 10000;
const MIN_TIME_WINDOW_MS = 1;
const HISTORY_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const SCAN_CACHE_TTL_MS = 30 * 1000;
const REMOTE_DATABASE_FETCH_TIMEOUT_MS = 15 * 1000;
const AI_BATCH_SIZE = 30;
const AI_REQUEST_TIMEOUT_MS = 30 * 1000;

let activeScanKey = "";
let activeScanPromise = null;
let lastScanCache = null;
let compiledScanDatabaseCache = null;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then(sendResponse)
    .catch((error) => {
      sendResponse({ ok: false, error: error.message || String(error) });
    });

  return true;
});

async function handleMessage(message) {
  if (message?.type === "scanHistory") {
    return scanHistory(message);
  }

  if (message?.type === "deleteHistory") {
    return deleteHistory(message.urls || []);
  }

  if (message?.type === "refreshRemoteDatabase") {
    return refreshRemoteDatabase(message.urls ?? message.url);
  }

  if (message?.type === "clearRemoteDatabase") {
    return clearRemoteDatabase();
  }

  if (message?.type === "testAiConnection") {
    return testAiConnection(message.settings);
  }

  if (message?.type === "settingsChanged") {
    clearScanCaches();
    return { ok: true };
  }

  throw new Error("Unknown message type");
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;

  const scanSettingKeys = new Set([
    "adultDomains",
    "adultKeywords",
    "allowDomains",
    "bundledDatabaseEnabled",
    "remoteDatabaseEnabled",
    "remoteAdultDatabase",
    "minConfidence"
  ]);

  if (Object.keys(changes).some((key) => scanSettingKeys.has(key))) {
    clearScanCaches();
  }
});

function clearScanCaches() {
  lastScanCache = null;
  compiledScanDatabaseCache = null;
}

async function scanHistory(message) {
  const settings = await getSettings();
  const scanKey = JSON.stringify({
    type: "scanHistory",
    days: Number(message.days ?? 7),
    bundledDatabaseEnabled: settings.bundledDatabaseEnabled,
    remoteDatabaseEnabled: settings.remoteDatabaseEnabled,
    adultDomains: settings.adultDomains,
    adultKeywords: settings.adultKeywords,
    allowDomains: settings.allowDomains,
    aiEnabled: settings.aiEnabled,
    aiBaseUrl: settings.aiBaseUrl,
    aiModel: settings.aiModel,
    aiReviewScope: settings.aiReviewScope,
    aiInputMode: settings.aiInputMode,
    aiMaxRecords: settings.aiMaxRecords,
    aiShowDetails: settings.aiShowDetails,
    minConfidence: settings.minConfidence
  });

  if (activeScanPromise && activeScanKey === scanKey) {
    return activeScanPromise;
  }

  if (lastScanCache &&
      lastScanCache.key === scanKey &&
      Date.now() - lastScanCache.createdAt < SCAN_CACHE_TTL_MS) {
    return lastScanCache.response;
  }

  activeScanKey = scanKey;
  activeScanPromise = runScanHistory(message, settings).then((response) => {
    lastScanCache = {
      key: scanKey,
      createdAt: Date.now(),
      response
    };
    return response;
  }).finally(() => {
    activeScanKey = "";
    activeScanPromise = null;
  });

  return activeScanPromise;
}

async function runScanHistory(message, settings) {
  const timings = {};
  const scanStartedAt = performance.now();
  let stepStartedAt = scanStartedAt;
  const compiledDatabase = await getCompiledScanDatabase(settings);
  timings.databaseMs = Math.round(performance.now() - stepStartedAt);
  stepStartedAt = performance.now();
  const database = compiledDatabase.database;
  const effectiveSettings = compiledDatabase.effectiveSettings;
  const days = Number(message.days ?? 7);
  const targetCategory = "adult";
  const endTime = Date.now();
  const startTime = days > 0 ? endTime - days * 24 * 60 * 60 * 1000 : 0;
  const items = await collectHistoryItems(startTime, endTime);
  timings.historyMs = Math.round(performance.now() - stepStartedAt);
  stepStartedAt = performance.now();

  const resultsById = new Map();
  const localRecords = [];

  for (const item of items) {
    if (!item.url || item.url.startsWith("chrome")) continue;

    const localResult = classifyByLocalLists(item, effectiveSettings);
    resultsById.set(item.id, { item, classification: localResult });
    localRecords.push({ item, classification: localResult });
  }
  timings.localMatchMs = Math.round(performance.now() - stepStartedAt);
  stepStartedAt = performance.now();

  const aiReview = createAiReviewState(settings);
  if (settings.aiEnabled && settings.aiApiKey) {
    await runAiReview(localRecords, resultsById, settings, aiReview);
  }
  timings.aiMs = Math.round(performance.now() - stepStartedAt);
  stepStartedAt = performance.now();

  const matches = [...resultsById.values()]
    .filter(({ classification }) => {
      return classification.category === targetCategory &&
        classification.confidence >= settings.minConfidence;
    })
    .map(({ item, classification }) => ({
      id: item.id,
      url: item.url,
      title: item.title || item.url,
      lastVisitTime: item.lastVisitTime || 0,
      classification,
      selected: classification.source === "local_domain_list"
    }))
    .sort((a, b) => b.lastVisitTime - a.lastVisitTime);
  const matchSources = countMatchSources(matches);
  timings.resultMs = Math.round(performance.now() - stepStartedAt);
  timings.totalMs = Math.round(performance.now() - scanStartedAt);

  return {
    ok: true,
    totalScanned: items.length,
    databaseDomains: database.domainCount || database.domainSet?.size || 0,
    databaseStatus: database.status,
    databasePreset: database.preset,
    matchSources,
    timings,
    aiReview,
    matches
  };
}

function createAiReviewState(settings) {
  return {
    enabled: Boolean(settings.aiEnabled),
    configured: Boolean(settings.aiApiKey),
    scope: "uncertain",
    inputMode: settings.aiInputMode,
    maxRecords: settings.aiMaxRecords,
    candidateCount: 0,
    reviewed: 0,
    adult: 0,
    unknown: 0,
    filtered: 0,
    failed: 0,
    batches: 0,
    errors: [],
    details: []
  };
}

async function runAiReview(localRecords, resultsById, settings, aiReview) {
  const candidates = selectAiCandidates(localRecords, settings).slice(0, settings.aiMaxRecords);
  aiReview.candidateCount = candidates.length;
  if (candidates.length === 0) return;

  for (let index = 0; index < candidates.length; index += AI_BATCH_SIZE) {
    const batch = candidates.slice(index, index + AI_BATCH_SIZE);
    aiReview.batches += 1;

    try {
      const { records, results } = await classifyWithUserApi(batch.map(({ item }) => item), settings);
      const resultsByAiId = new Map(results.map((result) => [String(result.id), result]));

      for (const candidate of batch) {
        const record = records.find((item) => String(item.id) === String(candidate.item.id));
        const aiResult = resultsByAiId.get(String(candidate.item.id)) || createMissingAiResult(candidate.item.id);
        const existing = resultsById.get(aiResult.id);
        const shouldApply = existing && shouldApplyAiResult(existing.classification, aiResult, settings);
        const enteredResults = shouldApply || existing?.classification?.category === "adult";

        aiReview.reviewed += 1;
        if (aiResult.category === "adult") {
          aiReview.adult += 1;
        } else {
          aiReview.unknown += 1;
        }

        if (!enteredResults) {
          aiReview.filtered += 1;
        }

        if (shouldApply) {
          existing.classification = aiResult;
        }

        if (settings.aiShowDetails) {
          aiReview.details.push(createAiReviewDetail(candidate.item, record, aiResult, enteredResults));
        }
      }
    } catch (error) {
      aiReview.failed += batch.length;
      aiReview.errors.push(error.message || String(error));
      if (settings.aiShowDetails) {
        for (const candidate of batch) {
          aiReview.details.push(createAiFailureDetail(candidate.item, error));
        }
      }
    }
  }
}

function selectAiCandidates(records) {
  return records.filter(({ classification }) => classification.category === "unknown");
}

function shouldApplyAiResult(existingClassification, aiResult, settings) {
  if (aiResult.category !== "adult") return false;
  if (aiResult.confidence < settings.minConfidence) return false;
  if (existingClassification.category === "allowed") return false;
  return existingClassification.category === "unknown";
}

function createMissingAiResult(id) {
  return normalizeAiResult({
    id,
    category: "unknown",
    confidence: 0,
    reason: "AI response missing"
  });
}

function createAiReviewDetail(item, aiInput, aiResult, enteredResults) {
  return {
    id: item.id,
    url: item.url,
    title: item.title || item.url,
    aiInput,
    category: aiResult.category,
    confidence: aiResult.confidence,
    reason: aiResult.reason,
    enteredResults
  };
}

function createAiFailureDetail(item, error) {
  return {
    id: item.id,
    url: item.url,
    title: item.title || item.url,
    aiInput: null,
    category: "failed",
    confidence: 0,
    reason: error.message || String(error),
    enteredResults: false
  };
}

function countMatchSources(matches) {
  const counts = {};

  for (const match of matches) {
    const source = match.classification?.source || "unknown";
    counts[source] = (counts[source] || 0) + 1;
  }

  return counts;
}

async function collectHistoryItems(startTime, endTime) {
  const itemsById = new Map();
  const ranges = createHistoryRanges(startTime, endTime);

  while (ranges.length > 0) {
    const range = ranges.pop();
    const items = await chrome.history.search({
      text: "",
      startTime: range.startTime,
      endTime: range.endTime,
      maxResults: HISTORY_QUERY_LIMIT
    });

    if (items.length >= HISTORY_QUERY_LIMIT && range.endTime - range.startTime > MIN_TIME_WINDOW_MS) {
      const middle = range.startTime + Math.floor((range.endTime - range.startTime) / 2);
      if (middle <= range.startTime || middle >= range.endTime) {
        for (const item of items) {
          itemsById.set(item.id, item);
        }
        continue;
      }

      ranges.push(
        { startTime: range.startTime, endTime: middle },
        { startTime: middle, endTime: range.endTime }
      );
      continue;
    }

    for (const item of items) {
      itemsById.set(item.id, item);
    }
  }

  return [...itemsById.values()];
}

function createHistoryRanges(startTime, endTime) {
  const ranges = [];
  let windowEnd = endTime;

  while (windowEnd > startTime) {
    const windowStart = Math.max(startTime, windowEnd - HISTORY_WINDOW_MS);
    ranges.push({ startTime: windowStart, endTime: windowEnd });
    windowEnd = windowStart;
  }

  return ranges;
}

function appendItems(target, items) {
  for (const item of items || []) {
    target.push(item);
  }
}

function addItems(target, items) {
  for (const item of items || []) {
    target.add(item);
  }
}

async function getCompiledScanDatabase(settings) {
  const bundledDatabase = settings.bundledDatabaseEnabled ? await getBundledAdultDatabaseSafe() : null;
  const remoteDatabase = settings.remoteDatabaseEnabled ? await getStoredAdultDatabase() : null;
  const cacheKey = JSON.stringify({
    bundledEnabled: settings.bundledDatabaseEnabled,
    bundledVersion: bundledDatabase?.version || "",
    remoteEnabled: settings.remoteDatabaseEnabled,
    remoteVersion: remoteDatabase?.version || "",
    remoteGeneratedAt: remoteDatabase?.generatedAt || "",
    remoteDomainCount: remoteDatabase?.domainCount || 0,
    adultDomains: settings.adultDomains,
    adultKeywords: settings.adultKeywords,
    allowDomains: settings.allowDomains
  });

  if (compiledScanDatabaseCache?.key === cacheKey) {
    return compiledScanDatabaseCache.value;
  }

  const domainSet = new Set();
  const sources = [];
  const statuses = [];
  let preset = "";

  if (!settings.bundledDatabaseEnabled) {
    statuses.push("bundled_disabled");
  } else if (bundledDatabase) {
    addItems(domainSet, bundledDatabase.domains);
    appendItems(sources, bundledDatabase.sources);
    statuses.push("bundled_enabled");
    preset = bundledDatabase.preset;
  } else {
    statuses.push("bundled_failed");
  }

  if (settings.remoteDatabaseEnabled) {
    if (remoteDatabase) {
      addItems(domainSet, remoteDatabase.domains);
      appendItems(sources, remoteDatabase.sources);
      statuses.push("remote_enabled");
      preset = preset ? `${preset}+${remoteDatabase.preset}` : remoteDatabase.preset;
    } else {
      statuses.push("remote_missing");
    }
  }

  for (const domain of settings.adultDomains) {
    domainSet.add(domain);
  }

  const database = {
    status: domainSet.size > 0 ? "enabled" : statuses.join(","),
    preset: preset || "none",
    sources,
    domainCount: domainSet.size,
    domainSet
  };
  const value = {
    database,
    effectiveSettings: {
      ...settings,
      adultDomainSet: domainSet,
      adultKeywordSet: new Set(settings.adultKeywords),
      allowDomainSet: new Set(settings.allowDomains)
    }
  };

  compiledScanDatabaseCache = {
    key: cacheKey,
    value
  };
  return value;
}

async function getBundledAdultDatabaseSafe() {
  try {
    return await getBundledAdultDatabase();
  } catch {
    return null;
  }
}

async function refreshRemoteDatabase(value) {
  lastScanCache = null;
  compiledScanDatabaseCache = null;
  const urls = normalizeRefreshUrls(value);
  if (urls.length === 0) {
    throw new Error("At least one remote database URL is required");
  }

  const domains = [];
  const sources = [];
  const sourceResults = [];
  const successfulMirrorGroups = new Set();

  for (const url of urls) {
    const mirrorGroup = getRemoteSourceMirrorGroup(url);
    if (mirrorGroup && successfulMirrorGroups.has(mirrorGroup)) {
      sourceResults.push({
        url,
        ok: true,
        skipped: true,
        domainCount: 0
      });
      continue;
    }

    const result = await fetchRemoteDatabaseSource(url);
    sourceResults.push(result.sourceResult);

    if (result.ok) {
      if (mirrorGroup) {
        successfulMirrorGroups.add(mirrorGroup);
      }
      appendItems(domains, result.database.domains);
      appendItems(
        sources,
        result.database.sources.length
          ? result.database.sources
          : [{ id: "remote", label: "Remote database", url: result.url }]
      );
    }
  }

  const uniqueDomains = [...new Set(domains)].sort();

  if (!uniqueDomains.length) {
    return {
      ok: false,
      error: "Remote databases did not contain any valid domains",
      sourceResults
    };
  }

  const stored = await saveStoredAdultDatabase({
    version: `remote-${new Date().toISOString().slice(0, 10)}`,
    generatedAt: new Date().toISOString(),
    category: "adult",
    preset: "remote-cache",
    sourceUrl: urls.join("\n"),
    sources,
    sourceResults,
    domains: uniqueDomains
  });

  return {
    ok: true,
    database: summarizeDatabase(stored)
  };
}

function getRemoteSourceMirrorGroup(url) {
  const text = String(url || "").toLowerCase();
  if (text.includes("hagezi/dns-blocklists") || text.includes("hagezi/mirror")) {
    return "hagezi-nsfw";
  }

  return "";
}

async function fetchRemoteDatabaseSource(url) {
  const validatedUrl = validateRemoteDatabaseUrl(url);
  if (!validatedUrl.ok) {
    return {
      ok: false,
      url,
      database: null,
      sourceResult: {
        url,
        ok: false,
        error: validatedUrl.error,
        domainCount: 0
      }
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, REMOTE_DATABASE_FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(validatedUrl.url, {
      cache: "no-store",
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const text = await response.text();
    const database = parseAdultDatabaseText(text, validatedUrl.url);
    const domainCount = database.domainCount || database.domains.length;

    if (!domainCount) {
      throw new Error("No valid domains parsed");
    }

    return {
      ok: true,
      url: validatedUrl.url,
      database,
      sourceResult: {
        url: validatedUrl.url,
        ok: true,
        domainCount
      }
    };
  } catch (error) {
    return {
      ok: false,
      url,
      database: null,
      sourceResult: {
        url,
        ok: false,
        error: getFetchErrorMessage(error),
        domainCount: 0
      }
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

function validateRemoteDatabaseUrl(value) {
  const text = String(value || "").trim();
  let url;

  try {
    url = new URL(text);
  } catch {
    return {
      ok: false,
      error: "Invalid URL"
    };
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return {
      ok: false,
      error: "Only HTTP(S) URLs are supported"
    };
  }

  return {
    ok: true,
    url: url.href
  };
}

function getFetchErrorMessage(error) {
  if (error?.name === "AbortError") {
    return `Timeout after ${Math.round(REMOTE_DATABASE_FETCH_TIMEOUT_MS / 1000)}s`;
  }

  return error?.message || String(error);
}

function normalizeRefreshUrls(value) {
  const items = Array.isArray(value) ? value : String(value || "").split(/\r?\n/);
  return [...new Set(items
    .map((item) => String(item || "").trim())
    .filter((item) => item && !item.startsWith("#")))];
}

async function clearRemoteDatabase() {
  lastScanCache = null;
  compiledScanDatabaseCache = null;
  await clearStoredAdultDatabase();
  return {
    ok: true
  };
}

function summarizeDatabase(database) {
  return {
    version: database.version,
    preset: database.preset,
    generatedAt: database.generatedAt,
    sourceUrl: database.sourceUrl,
    sourceResults: database.sourceResults || [],
    domainCount: database.domainCount || database.domains.length
  };
}

async function testAiConnection(settingsPatch = {}) {
  const storedSettings = await getSettings();
  const settings = {
    ...storedSettings,
    ...settingsPatch
  };

  if (!settings.aiBaseUrl) {
    throw new Error("AI Base URL is required");
  }

  if (!settings.aiApiKey) {
    throw new Error("AI API key is required");
  }

  if (!settings.aiModel) {
    throw new Error("AI model is required");
  }

  const sample = {
    id: "ai-test",
    url: "https://example.com/watch/sample",
    title: "Connection test sample",
    lastVisitTime: Date.now(),
    visitCount: 1,
    typedCount: 0
  };
  const startedAt = Date.now();
  const { records, results } = await classifyWithUserApi([sample], settings);

  return {
    ok: true,
    elapsedMs: Date.now() - startedAt,
    requestRecord: records[0] || null,
    result: results[0] || null
  };
}

async function classifyWithUserApi(items, settings) {
  const records = items.map((item) => sanitizeForAi(item, settings.aiInputMode)).filter(Boolean);
  if (records.length === 0) {
    return {
      records,
      results: []
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, AI_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(getChatCompletionsUrl(settings.aiBaseUrl), {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        "authorization": `Bearer ${settings.aiApiKey}`
      },
      body: JSON.stringify({
        model: settings.aiModel,
        temperature: 0,
        messages: [
          {
            role: "system",
            content: [
              "You classify browser history records.",
              "Return JSON only, with no markdown.",
              "Return an array. Each item must include id, category, confidence, reason.",
              "Categories: adult, unknown.",
              "Use adult only for explicit pornographic or NSFW sexual content.",
              "Use unknown when confidence is below 0.7.",
              "Keep each reason concise."
            ].join(" ")
          },
          {
            role: "user",
            content: JSON.stringify(records)
          }
        ]
      })
    });

    if (!response.ok) {
      throw new Error(`AI API failed: ${response.status} ${await getErrorResponseText(response)}`);
    }

    const data = await response.json();
    const text = data?.choices?.[0]?.message?.content || "[]";
    const parsed = parseAiJson(text);
    return {
      records,
      results: Array.isArray(parsed) ? parsed.map(normalizeAiResult) : []
    };
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error(`AI API timeout after ${Math.round(AI_REQUEST_TIMEOUT_MS / 1000)}s`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

function getChatCompletionsUrl(baseUrl) {
  const normalized = String(baseUrl || "").trim().replace(/\/$/, "");
  if (normalized.endsWith("/chat/completions")) {
    return normalized;
  }
  return `${normalized}/chat/completions`;
}

async function getErrorResponseText(response) {
  try {
    const text = await response.text();
    return text ? `- ${text.slice(0, 300)}` : "";
  } catch {
    return "";
  }
}

function parseAiJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    const match = String(text || "").match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (match) {
      return JSON.parse(match[1]);
    }

    const arrayStart = String(text || "").indexOf("[");
    const arrayEnd = String(text || "").lastIndexOf("]");
    if (arrayStart >= 0 && arrayEnd > arrayStart) {
      return JSON.parse(String(text).slice(arrayStart, arrayEnd + 1));
    }

    throw new Error("AI response was not valid JSON");
  }
}

async function deleteHistory(urls) {
  const uniqueUrls = [...new Set(urls.filter(Boolean))];
  lastScanCache = null;

  for (const url of uniqueUrls) {
    await chrome.history.deleteUrl({ url });
  }

  return {
    ok: true,
    deleted: uniqueUrls.length
  };
}
