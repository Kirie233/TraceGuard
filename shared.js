export const DEFAULT_REMOTE_DATABASE_URL = "https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/nsfw-onlydomains.txt";
export const DEFAULT_REMOTE_DATABASE_URLS = [
  DEFAULT_REMOTE_DATABASE_URL
];
export const REMOTE_DATABASE_STORAGE_KEY = "remoteAdultDatabase";
const LEGACY_RECOMMENDED_REMOTE_DATABASE_URLS = new Set([
  "https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/nsfw-onlydomains.txt",
  "https://nsfw.oisd.nl/",
  "https://cdn.jsdelivr.net/gh/StevenBlack/hosts@master/alternates/porn-only/hosts",
  "https://raw.githubusercontent.com/StevenBlack/hosts/master/alternates/porn-only/hosts"
]);

export const DEFAULT_SETTINGS = {
  adultDomains: [],
  adultKeywords: [],
  allowDomains: [
    "plannedparenthood.org",
    "mayoclinic.org"
  ],
  bundledDatabaseEnabled: true,
  remoteDatabaseEnabled: true,
  remoteDatabaseUrl: DEFAULT_REMOTE_DATABASE_URL,
  remoteDatabaseUrls: DEFAULT_REMOTE_DATABASE_URLS,
  aiEnabled: false,
  aiBaseUrl: "https://api.deepseek.com",
  aiApiKey: "",
  aiModel: "deepseek-v4-flash",
  aiReviewScope: "uncertain",
  aiInputMode: "privacy",
  aiMaxRecords: 100,
  aiShowDetails: true,
  minConfidence: 0.8,
  language: "zh-CN"
};

export async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    adultDomains: normalizeDomainList(stored.adultDomains ?? DEFAULT_SETTINGS.adultDomains),
    adultKeywords: normalizeKeywordList(stored.adultKeywords ?? DEFAULT_SETTINGS.adultKeywords),
    allowDomains: normalizeDomainList(stored.allowDomains ?? DEFAULT_SETTINGS.allowDomains),
    bundledDatabaseEnabled: stored.bundledDatabaseEnabled ?? DEFAULT_SETTINGS.bundledDatabaseEnabled,
    remoteDatabaseEnabled: stored.remoteDatabaseEnabled ?? DEFAULT_SETTINGS.remoteDatabaseEnabled,
    remoteDatabaseUrl: String(stored.remoteDatabaseUrl || DEFAULT_SETTINGS.remoteDatabaseUrl).trim(),
    remoteDatabaseUrls: normalizeRemoteDatabaseUrls(
      stored.remoteDatabaseUrls ??
      stored.remoteDatabaseUrl ??
      DEFAULT_SETTINGS.remoteDatabaseUrls
    ),
    aiReviewScope: normalizeAiReviewScope(stored.aiReviewScope),
    aiInputMode: normalizeAiInputMode(stored.aiInputMode),
    aiMaxRecords: clampInt(stored.aiMaxRecords, 1, 1000, DEFAULT_SETTINGS.aiMaxRecords),
    aiShowDetails: stored.aiShowDetails ?? DEFAULT_SETTINGS.aiShowDetails,
    minConfidence: Number(stored.minConfidence ?? DEFAULT_SETTINGS.minConfidence),
    language: stored.language || DEFAULT_SETTINGS.language
  };
}

export async function saveSettings(settings) {
  await chrome.storage.local.set({
    adultDomains: normalizeDomainList(settings.adultDomains),
    adultKeywords: normalizeKeywordList(settings.adultKeywords),
    allowDomains: normalizeDomainList(settings.allowDomains),
    bundledDatabaseEnabled: Boolean(settings.bundledDatabaseEnabled),
    remoteDatabaseEnabled: Boolean(settings.remoteDatabaseEnabled),
    remoteDatabaseUrl: normalizeRemoteDatabaseUrls(settings.remoteDatabaseUrls ?? settings.remoteDatabaseUrl)[0] || DEFAULT_SETTINGS.remoteDatabaseUrl,
    remoteDatabaseUrls: normalizeRemoteDatabaseUrls(settings.remoteDatabaseUrls ?? settings.remoteDatabaseUrl),
    aiEnabled: Boolean(settings.aiEnabled),
    aiBaseUrl: String(settings.aiBaseUrl || "").trim(),
    aiApiKey: String(settings.aiApiKey || "").trim(),
    aiModel: String(settings.aiModel || "").trim(),
    aiReviewScope: normalizeAiReviewScope(settings.aiReviewScope),
    aiInputMode: normalizeAiInputMode(settings.aiInputMode),
    aiMaxRecords: clampInt(settings.aiMaxRecords, 1, 1000, DEFAULT_SETTINGS.aiMaxRecords),
    aiShowDetails: Boolean(settings.aiShowDetails),
    minConfidence: clamp(Number(settings.minConfidence), 0, 1),
    language: settings.language === "en" ? "en" : "zh-CN"
  });
}

export function normalizeAiReviewScope(value) {
  return "uncertain";
}

export function normalizeAiInputMode(value) {
  const allowed = new Set(["privacy", "full"]);
  return allowed.has(value) ? value : DEFAULT_SETTINGS.aiInputMode;
}

export function normalizeDomainList(value) {
  const items = Array.isArray(value) ? value : String(value || "").split(/\r?\n/);
  return [...new Set(items.map(normalizeDomain).filter(Boolean))].sort();
}

export function normalizeKeywordList(value) {
  const items = Array.isArray(value) ? value : String(value || "").split(/\r?\n/);
  return [...new Set(items
    .map((item) => String(item || "").trim().toLowerCase())
    .filter((item) => item && !item.startsWith("#")))]
    .sort();
}

export function normalizeUrlList(value) {
  const items = Array.isArray(value) ? value : String(value || "").split(/\r?\n/);
  const urls = items
    .map((item) => String(item || "").trim())
    .filter((item) => item && !item.startsWith("#"));

  return [...new Set(urls)];
}

function normalizeRemoteDatabaseUrls(value) {
  const urls = normalizeUrlList(value);
  if (urls.length > 1 && urls.every((url) => LEGACY_RECOMMENDED_REMOTE_DATABASE_URLS.has(url))) {
    return DEFAULT_REMOTE_DATABASE_URLS;
  }
  return urls;
}

export async function getStoredAdultDatabase() {
  const stored = await chrome.storage.local.get(REMOTE_DATABASE_STORAGE_KEY);
  const database = stored[REMOTE_DATABASE_STORAGE_KEY];

  if (!database || !Array.isArray(database.domains)) {
    return null;
  }

  if (database.normalized === true) {
    return {
      version: String(database.version || "unknown"),
      category: String(database.category || "adult"),
      preset: String(database.preset || "remote-cache"),
      generatedAt: String(database.generatedAt || ""),
      sourceUrl: String(database.sourceUrl || ""),
      sources: Array.isArray(database.sources) ? database.sources : [],
      sourceResults: Array.isArray(database.sourceResults) ? database.sourceResults : [],
      domainCount: Number(database.domainCount || database.domains.length),
      normalized: true,
      domains: database.domains
    };
  }

  return normalizeAdultDatabase(database, {
    preset: "remote-cache",
    sourceUrl: database.sourceUrl || "",
    sourceResults: database.sourceResults || []
  });
}

export async function saveStoredAdultDatabase(database) {
  const normalized = normalizeAdultDatabase(database, {
    preset: "remote-cache",
    sourceUrl: database.sourceUrl || "",
    sourceResults: database.sourceResults || []
  });
  await chrome.storage.local.set({
    [REMOTE_DATABASE_STORAGE_KEY]: normalized
  });
  return normalized;
}

export async function clearStoredAdultDatabase() {
  await chrome.storage.local.remove(REMOTE_DATABASE_STORAGE_KEY);
}

export function normalizeDomain(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text || text.startsWith("#")) return "";

  try {
    const withScheme = /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`;
    return cleanHostname(new URL(withScheme).hostname);
  } catch {
    return cleanHostname(text);
  }
}

function cleanHostname(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/^\.+|\.+$/g, "");
}

export function getDomainCandidates(hostname) {
  const host = normalizeDomain(hostname);
  const parts = host.split(".").filter(Boolean);
  const candidates = [];

  for (let i = 0; i < parts.length - 1; i += 1) {
    candidates.push(parts.slice(i).join("."));
  }

  return candidates;
}

export function getUrlDomainCandidates(url) {
  const candidates = new Set(getDomainCandidates(url.hostname));
  const embeddedSource = `${url.pathname || ""}${url.search || ""}${url.hash || ""}`;

  if (shouldExtractEmbeddedDomains(embeddedSource)) {
    for (const domain of extractEmbeddedDomains(embeddedSource)) {
      for (const candidate of getDomainCandidates(domain)) {
        candidates.add(candidate);
      }
    }
  }

  return [...candidates];
}

function shouldExtractEmbeddedDomains(value) {
  return /(?:https?:\/\/|https?%3a%2f%2f|%2e)/i.test(value);
}

export function classifyByLocalLists(item, settings) {
  const url = safeUrl(item.url);
  if (!url) return unknownResult(item, "invalid_url");

  const candidates = getUrlDomainCandidates(url);
  const allowSet = settings.allowDomainSet || new Set(settings.allowDomains);

  if (candidates.some((domain) => allowSet.has(domain))) {
    return {
      id: item.id,
      category: "allowed",
      confidence: 1,
      source: "local_allowlist",
      reason: "Matched local allowlist"
    };
  }

  const adultSet = settings.adultDomainSet || new Set(settings.adultDomains || []);
  const matchedAdultDomain = candidates.find((domain) => adultSet.has(domain));

  if (matchedAdultDomain) {
    return {
      id: item.id,
      category: "adult",
      confidence: 1,
      source: "local_domain_list",
      matched: {
        type: "domain",
        value: matchedAdultDomain
      },
      reason: `Matched ${matchedAdultDomain}`
    };
  }

  const matchedKeyword = matchCustomKeyword(item, settings.adultKeywordSet || new Set(settings.adultKeywords || []));
  if (matchedKeyword) {
    return {
      id: item.id,
      category: "adult",
      confidence: 1,
      source: "local_keyword",
      matched: {
        type: "keyword",
        value: matchedKeyword
      },
      reason: `Matched keyword ${matchedKeyword}`
    };
  }

  const domainMatch = heuristicAdultDomainMatch(candidates);
  if (domainMatch.score >= 0.7) {
    return {
      id: item.id,
      category: "adult",
      confidence: domainMatch.score,
      source: "domain_heuristic",
      matched: {
        type: "domain_keyword",
        value: domainMatch.term,
        context: domainMatch.domain
      },
      reason: `Domain contains high-risk term ${domainMatch.term}`
    };
  }

  const heuristicMatch = heuristicAdultMatch(item);
  if (heuristicMatch.score >= 0.7) {
    return {
      id: item.id,
      category: "adult",
      confidence: heuristicMatch.score,
      source: "heuristic",
      matched: {
        type: "keyword",
        value: heuristicMatch.term
      },
      reason: `URL or title contains high-risk term ${heuristicMatch.term}`
    };
  }

  return unknownResult(item, "no_local_match");
}

function matchCustomKeyword(item, keywordSet) {
  if (!keywordSet?.size) return "";

  const text = normalizeSearchText(`${item.url || ""} ${item.title || ""}`);
  for (const keyword of keywordSet) {
    if (keyword && text.includes(keyword)) {
      return keyword;
    }
  }

  return "";
}

let bundledAdultDatabasePromise;

export async function getBundledAdultDatabase() {
  if (bundledAdultDatabasePromise) {
    return bundledAdultDatabasePromise;
  }

  bundledAdultDatabasePromise = loadBundledAdultDatabase();
  return bundledAdultDatabasePromise;
}

async function loadBundledAdultDatabase() {
  const response = await fetch(chrome.runtime.getURL("data/adult-domains.json"));
  if (!response.ok) {
    throw new Error(`Unable to load bundled database: ${response.status}`);
  }

  const data = await response.json();
  return normalizeAdultDatabase(data, {
    preset: "bundled"
  });
}

export function parseAdultDatabaseText(text, sourceUrl = "") {
  const source = String(sourceUrl || "");

  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed?.domains)) {
      return normalizeAdultDatabase({
        ...parsed,
        sourceUrl: source || parsed.sourceUrl || "",
        domains: parsed.domains
      }, {
        preset: parsed.preset || "remote-json",
        sourceUrl: source || parsed.sourceUrl || ""
      });
    }
  } catch {
    // Fall through to plain blocklist parsing.
  }

  const domains = new Set();
  for (const line of String(text || "").split(/\r?\n/)) {
    const domain = extractDomain(line);
    if (domain) {
      domains.add(domain);
    }
  }

  return normalizeAdultDatabase({
    version: `remote-${new Date().toISOString().slice(0, 10)}`,
    generatedAt: new Date().toISOString(),
    category: "adult",
    preset: "remote-text",
    sourceUrl: source,
    sources: source ? [{ id: "remote", label: "Remote database", url: source }] : [],
    domains: [...domains]
  }, {
    preset: "remote-text",
    sourceUrl: source
  });
}

function normalizeAdultDatabase(data, fallback = {}) {
  const domains = normalizeDomainList(Array.isArray(data.domains) ? data.domains : []);

  return {
    version: String(data.version || fallback.version || "unknown"),
    category: String(data.category || "adult"),
    preset: String(data.preset || fallback.preset || "custom"),
    generatedAt: String(data.generatedAt || fallback.generatedAt || ""),
    sourceUrl: String(data.sourceUrl || fallback.sourceUrl || ""),
    sources: Array.isArray(data.sources) ? data.sources : [],
    sourceResults: Array.isArray(data.sourceResults) ? data.sourceResults : fallback.sourceResults || [],
    domainCount: domains.length,
    normalized: true,
    domains
  };
}

function extractDomain(line) {
  let text = String(line || "").trim().toLowerCase();
  if (!text || text.startsWith("#") || text.startsWith("!") || text.startsWith("[") || text.startsWith("@@")) {
    return "";
  }

  text = text.split(/\s+#/)[0].trim();
  text = text.replace(/^0\.0\.0\.0\s+/, "");
  text = text.replace(/^127\.0\.0\.1\s+/, "");
  text = text.replace(/^::1\s+/, "");
  text = text.replace(/^address=\//, "").replace(/\/.*$/, "");
  text = text.replace(/^server=\//, "").replace(/\/.*$/, "");
  text = text.replace(/^local=\//, "").replace(/\/.*$/, "");
  text = text.replace(/^\|\|/, "").replace(/\^.*$/, "");
  text = text.replace(/^\*\./, "");
  text = text.replace(/^[*.|]+/, "").replace(/[*/|^]+$/, "");

  if (text.includes(" ")) {
    const parts = text.split(/\s+/).filter(Boolean);
    text = parts[parts.length - 1] || "";
  }

  if (/^[a-z][a-z0-9+.-]*:\/\//.test(text)) {
    try {
      text = new URL(text).hostname;
    } catch {
      return "";
    }
  }

  text = normalizeDomain(text);

  if (!isValidDomain(text)) {
    return "";
  }

  return text;
}

function isValidDomain(domain) {
  if (!domain || domain.length > 253 || !domain.includes(".")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(domain)) return false;

  return domain.split(".").every((label) => {
    return label.length > 0 &&
      label.length <= 63 &&
      /^[a-z0-9-]+$/.test(label) &&
      !label.startsWith("-") &&
      !label.endsWith("-");
  });
}

export function mergeDomainLists(...lists) {
  return normalizeDomainList(lists.flat());
}

export function sanitizeForAi(item, inputMode = "privacy") {
  const url = safeUrl(item.url);
  if (!url) return null;

  const record = {
    id: item.id,
    hostname: normalizeDomain(url.hostname),
    path_tokens: url.pathname
      .split(/[\/._\-+%]+/)
      .map((token) => token.trim().toLowerCase())
      .filter((token) => token.length >= 3)
      .slice(0, 12),
    title: String(item.title || "").slice(0, 160)
  };

  if (normalizeAiInputMode(inputMode) === "full") {
    return {
      ...record,
      url: item.url,
      title: String(item.title || ""),
      lastVisitTime: item.lastVisitTime || 0,
      visitCount: item.visitCount || 0,
      typedCount: item.typedCount || 0
    };
  }

  return record;
}

export function normalizeAiResult(result) {
  const allowed = new Set([
    "adult",
    "unknown"
  ]);
  const category = allowed.has(result?.category) ? result.category : "unknown";
  const confidence = clamp(Number(result?.confidence), 0, 1);

  return {
    id: String(result?.id || ""),
    category: confidence >= 0.7 ? category : "unknown",
    confidence,
    source: "ai",
    matched: {
      type: "ai_reason",
      value: String(result?.reason || "AI review").slice(0, 180)
    },
    reason: String(result?.reason || "AI review").slice(0, 180)
  };
}

function heuristicAdultDomainMatch(candidates) {
  const riskyTerms = [
    "porn",
    "porno",
    "xxx",
    "xnxx",
    "xvideos",
    "xhamster",
    "redtube",
    "youporn",
    "spankbang",
    "eporner",
    "missav",
    "jav",
    "hentai",
    "onlyfans",
    "fansly",
    "nsfw",
    "adult",
    "erotic",
    "camgirl",
    "sex",
    "sexy"
  ];

  for (const domain of candidates) {
    const labels = domain.split(".");

    for (const label of labels) {
      const term = riskyTerms.find((item) => hasDomainTerm(label, item));
      if (term) {
        return {
          score: 0.9,
          term,
          domain
        };
      }
    }
  }

  return {
    score: 0,
    term: "",
    domain: ""
  };
}

function hasDomainTerm(label, term) {
  if (label === term) return true;
  if (label.startsWith(`${term}-`) || label.endsWith(`-${term}`)) return true;
  if (label.startsWith(`${term}_`) || label.endsWith(`_${term}`)) return true;
  return label.includes(term) && term.length >= 4;
}

function heuristicAdultMatch(item) {
  const text = normalizeSearchText(`${item.url || ""} ${item.title || ""}`);
  const exactTerms = [
    "porn",
    "porno",
    "pornhub",
    "xvideos",
    "xnxx",
    "xhamster",
    "xhamsterlive",
    "redtube",
    "youporn",
    "tube8",
    "spankbang",
    "eporner",
    "missav",
    "javbus",
    "javdb",
    "javlibrary",
    "onlyfans",
    "fansly",
    "nsfw",
    "hentai",
    "rule34",
    "sex",
    "xxx",
    "成人",
    "色情",
    "成人视频",
    "黄片",
    "黄网",
    "性爱",
    "做爱",
    "裸聊",
    "裸女",
    "女优",
    "番号",
    "里番",
    "本子",
    "无码",
    "有码",
    "素人",
    "エロ",
    "アダルト",
    "ポルノ"
  ];
  const weightedTerms = [
    { term: "adult", score: 0.45 },
    { term: "erotic", score: 0.45 },
    { term: "camgirl", score: 0.45 },
    { term: "webcam sex", score: 0.55 },
    { term: "live sex", score: 0.55 },
    { term: "成人网站", score: 0.55 },
    { term: "成人视频", score: 0.55 },
    { term: "福利姬", score: 0.5 },
    { term: "擦边", score: 0.35 }
  ];
  let score = 0;
  let matchedTerm = "";

  for (const term of exactTerms) {
    if (hasSearchTerm(text, term)) {
      score = Math.max(score, 0.9);
      matchedTerm ||= term;
    }
  }

  for (const { term, score: termScore } of weightedTerms) {
    if (hasSearchTerm(text, term)) {
      score += termScore;
      matchedTerm ||= term;
    }
  }

  return {
    score: clamp(score, 0, 0.95),
    term: matchedTerm
  };
}

function normalizeSearchText(value) {
  const text = String(value || "").toLowerCase();

  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function extractEmbeddedDomains(value) {
  const text = normalizeSearchText(value);
  const matches = text.match(/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}\b/gi) || [];
  return [...new Set(matches.map(normalizeDomain).filter(Boolean))];
}

function hasSearchTerm(text, term) {
  const escaped = escapeRegExp(term.toLowerCase());

  if (/^[a-z0-9]+(?:[ ._-][a-z0-9]+)*$/.test(term)) {
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(text);
  }

  return text.includes(term.toLowerCase());
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function unknownResult(item, reason) {
  return {
    id: item.id,
    category: "unknown",
    confidence: 0,
    source: "local",
    reason
  };
}

function safeUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.round(clamp(number, min, max));
}
