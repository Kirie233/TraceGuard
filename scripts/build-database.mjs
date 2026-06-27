import { gunzipSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const ALL_SOURCES = [
  {
    id: "ut1-adult",
    presets: ["full"],
    label: "UT1 adult",
    url: "https://dsi.ut-capitole.fr/blacklists/download/blacklists.tar.gz",
    type: "ut1-tar",
    tarPaths: [
      "blacklists/adult/domains",
      "blacklists/mixed_adult/domains"
    ]
  },
  {
    id: "oisd-nsfw",
    presets: ["balanced", "full"],
    label: "oisd NSFW",
    url: "https://nsfw.oisd.nl/",
    type: "text"
  },
  {
    id: "hagezi-nsfw",
    presets: ["lite", "balanced", "full"],
    label: "HaGeZi NSFW",
    url: "https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/nsfw-onlydomains.txt",
    fallbackUrl: "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/nsfw-onlydomains.txt",
    type: "text"
  }
];

const preset = getArgValue("--preset") || "lite";
const sourceIds = getArgValues("--source");
const sources = sourceIds.length > 0
  ? ALL_SOURCES.filter((source) => sourceIds.includes(source.id))
  : ALL_SOURCES.filter((source) => source.presets.includes(preset));

if (sources.length === 0) {
  throw new Error(`No sources selected for preset "${preset}".`);
}

const outFile = resolve("data/adult-domains.json");
const allDomains = new Set();
const sourceResults = [];

console.log(`Building database preset: ${preset}`);
console.log(`Selected sources: ${sources.map((source) => source.id).join(", ")}`);

for (const source of sources) {
  console.log(`Fetching ${source.label}...`);
  const startedSize = allDomains.size;

  try {
    const bytes = await fetchBytesWithFallback(source);
    const domains = source.type === "ut1-tar"
      ? parseUt1Tar(bytes, source.tarPaths)
      : parseDomainText(Buffer.from(bytes).toString("utf8"));

    for (const domain of domains) {
      allDomains.add(domain);
    }

    sourceResults.push({
      id: source.id,
      label: source.label,
      url: source.url,
      parsedDomains: domains.length,
      newDomains: allDomains.size - startedSize,
      ok: true
    });
  } catch (error) {
    sourceResults.push({
      id: source.id,
      label: source.label,
      url: source.url,
      parsedDomains: 0,
      newDomains: 0,
      ok: false,
      error: error.message || String(error)
    });
    console.warn(`Failed ${source.label}: ${error.message || error}`);
  }
}

const domains = [...allDomains].sort();
const database = {
  version: `adult-domains-${preset}-${new Date().toISOString().slice(0, 10)}`,
  generatedAt: new Date().toISOString(),
  category: "adult",
  preset,
  description: "Bundled adult / NSFW domain database generated from public blocklists.",
  sources: sourceResults,
  domainCount: domains.length,
  domains
};

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(database)}\n`, "utf8");

console.log(`Wrote ${domains.length} unique domains to ${outFile}`);
for (const result of sourceResults) {
  console.log(`${result.ok ? "OK" : "FAIL"} ${result.label}: parsed=${result.parsedDomains} new=${result.newDomains}`);
}

function getArgValue(name) {
  const prefix = `${name}=`;
  const arg = process.argv.find((value) => value.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : "";
}

function getArgValues(name) {
  return process.argv
    .filter((value) => value.startsWith(`${name}=`))
    .map((value) => value.slice(name.length + 1))
    .filter(Boolean);
}

async function fetchBytesWithFallback(source) {
  try {
    return await fetchBytes(source.url);
  } catch (error) {
    if (!source.fallbackUrl) throw error;
    console.warn(`Primary failed for ${source.label}, trying fallback...`);
    return fetchBytes(source.fallbackUrl);
  }
}

async function fetchBytes(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "selective-history-cleaner-build-script/0.1"
    }
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }

  return new Uint8Array(await response.arrayBuffer());
}

function parseUt1Tar(bytes, wantedPaths) {
  const tar = gunzipSync(bytes);
  const wanted = new Set(wantedPaths);
  const domains = new Set();
  let offset = 0;

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;

    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const path = prefix ? `${prefix}/${name}` : name;
    const sizeText = readTarString(header, 124, 12).trim();
    const size = Number.parseInt(sizeText || "0", 8);
    const contentStart = offset + 512;
    const contentEnd = contentStart + size;

    if (wanted.has(path)) {
      parseDomainTextInto(tar.subarray(contentStart, contentEnd).toString("utf8"), domains);
    }

    offset = contentStart + Math.ceil(size / 512) * 512;
  }

  return [...domains].sort();
}

function readTarString(buffer, start, length) {
  const slice = buffer.subarray(start, start + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? slice.length : end).toString("utf8");
}

function parseDomainText(text) {
  const domains = new Set();
  parseDomainTextInto(text, domains);
  return [...domains].sort();
}

function parseDomainTextInto(text, domains) {
  for (const line of text.split(/\r?\n/)) {
    const domain = extractDomain(line);
    if (domain) {
      domains.add(domain);
    }
  }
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

  text = text.replace(/^www\./, "").replace(/^\.+|\.+$/g, "");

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
