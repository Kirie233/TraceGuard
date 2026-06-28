import { createTranslator, applyTranslations } from "./i18n.js";
import { getBundledAdultDatabase, getSettings, getStoredAdultDatabase, saveSettings } from "./shared.js";
import { initAllCustomSelects } from "./custom-select.js";

const RECOMMENDED_REMOTE_SOURCES = [
  {
    name: "HaGeZi NSFW",
    url: "https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/nsfw-onlydomains.txt",
    noteKey: "sourcePrimary"
  }
];

const BACKUP_REMOTE_SOURCES = [
  {
    name: "HaGeZi GitHub raw",
    url: "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/nsfw-onlydomains.txt",
    noteKey: "sourceMirror"
  },
  {
    name: "HaGeZi GitLab mirror",
    url: "https://gitlab.com/hagezi/mirror/-/raw/main/dns-blocklists/wildcard/nsfw-onlydomains.txt",
    noteKey: "sourceMirror"
  },
  {
    name: "OISD NSFW",
    url: "https://nsfw.oisd.nl/",
    noteKey: "sourceSupplement"
  },
  {
    name: "StevenBlack porn-only",
    url: "https://raw.githubusercontent.com/StevenBlack/hosts/master/alternates/porn-only/hosts",
    noteKey: "sourceSupplement"
  }
];

const adultDomains = document.querySelector("#adultDomains");
const adultKeywords = document.querySelector("#adultKeywords");
const allowDomains = document.querySelector("#allowDomains");
const language = document.querySelector("#language");
const bundledDatabaseEnabled = document.querySelector("#bundledDatabaseEnabled");
const databaseStatus = document.querySelector("#databaseStatus");
const remoteDatabaseEnabled = document.querySelector("#remoteDatabaseEnabled");
const remoteDatabaseUrls = document.querySelector("#remoteDatabaseUrls");
const refreshDatabaseButton = document.querySelector("#refreshDatabaseButton");
const clearDatabaseButton = document.querySelector("#clearDatabaseButton");
const remoteDatabaseStatus = document.querySelector("#remoteDatabaseStatus");
const remoteDatabaseSourceResults = document.querySelector("#remoteDatabaseSourceResults");
const recommendedRemoteSources = document.querySelector("#recommendedRemoteSources");
const insertRecommendedSourcesButton = document.querySelector("#insertRecommendedSourcesButton");
const appendMirrorSourcesButton = document.querySelector("#appendMirrorSourcesButton");
const aiEnabled = document.querySelector("#aiEnabled");
const aiBaseUrl = document.querySelector("#aiBaseUrl");
const aiApiKey = document.querySelector("#aiApiKey");
const aiModel = document.querySelector("#aiModel");
const aiInputMode = document.querySelector("#aiInputMode");
const aiMaxRecords = document.querySelector("#aiMaxRecords");
const aiShowDetails = document.querySelector("#aiShowDetails");
const minConfidence = document.querySelector("#minConfidence");
const testAiButton = document.querySelector("#testAiButton");
const aiTestStatus = document.querySelector("#aiTestStatus");
const saveButton = document.querySelector("#saveButton");
const saveStatus = document.querySelector("#saveStatus");
let t = createTranslator("zh-CN");
let database;
let remoteDatabase;

load();
initTabs();

saveButton.addEventListener("click", save);
refreshDatabaseButton.addEventListener("click", refreshRemoteDatabase);
clearDatabaseButton.addEventListener("click", clearRemoteDatabase);
insertRecommendedSourcesButton.addEventListener("click", insertRecommendedSources);
appendMirrorSourcesButton.addEventListener("click", appendMirrorSources);
testAiButton.addEventListener("click", testAiConnection);
language.addEventListener("change", updateLanguage);

async function load() {
  const settings = await getSettings();
  try {
    database = await getBundledAdultDatabase();
  } catch {
    database = null;
  }
  remoteDatabase = await getStoredAdultDatabase();
  language.value = settings.language;
  updateLanguage();
  updateDatabaseStatus();
  adultDomains.value = settings.adultDomains.join("\n");
  adultKeywords.value = settings.adultKeywords.join("\n");
  allowDomains.value = settings.allowDomains.join("\n");
  bundledDatabaseEnabled.checked = settings.bundledDatabaseEnabled;
  remoteDatabaseEnabled.checked = settings.remoteDatabaseEnabled;
  remoteDatabaseUrls.value = settings.remoteDatabaseUrls.join("\n");
  aiEnabled.checked = settings.aiEnabled;
  aiBaseUrl.value = settings.aiBaseUrl;
  aiApiKey.value = settings.aiApiKey;
  aiModel.value = settings.aiModel;
  aiInputMode.value = settings.aiInputMode;
  aiMaxRecords.value = settings.aiMaxRecords;
  aiShowDetails.checked = settings.aiShowDetails;
  minConfidence.value = settings.minConfidence;

  initAllCustomSelects();
}

function initTabs() {
  const tabs = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".panel-card");

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      const tabTarget = tab.dataset.tab;

      // Update tab buttons
      for (const t of tabs) {
        t.classList.toggle("active", t === tab);
      }

      // Update panel visibility
      for (const panel of panels) {
        panel.classList.toggle("active", panel.id === `panel-${tabTarget}`);
      }
    });
  }
}

async function save() {
  saveButton.disabled = true;
  saveStatus.textContent = t("saving");

  await saveSettings({
    adultDomains: adultDomains.value,
    adultKeywords: adultKeywords.value,
    allowDomains: allowDomains.value,
    language: language.value,
    bundledDatabaseEnabled: bundledDatabaseEnabled.checked,
    remoteDatabaseEnabled: remoteDatabaseEnabled.checked,
    remoteDatabaseUrls: remoteDatabaseUrls.value,
    aiEnabled: aiEnabled.checked,
    aiBaseUrl: aiBaseUrl.value,
    aiApiKey: aiApiKey.value,
    aiModel: aiModel.value,
    aiReviewScope: "uncertain",
    aiInputMode: aiInputMode.value,
    aiMaxRecords: aiMaxRecords.value,
    aiShowDetails: aiShowDetails.checked,
    minConfidence: minConfidence.value
  });
  await notifySettingsChanged();

  saveButton.disabled = false;
  saveStatus.textContent = t("saved");
  setTimeout(() => {
    saveStatus.textContent = "";
  }, 1800);
}

async function notifySettingsChanged() {
  try {
    await chrome.runtime.sendMessage({ type: "settingsChanged" });
  } catch {
    // The storage change listener in the background worker is the fallback.
  }
}

async function refreshRemoteDatabase() {
  await save();
  refreshDatabaseButton.disabled = true;
  clearDatabaseButton.disabled = true;
  remoteDatabaseStatus.textContent = t("refreshingDatabase");
  renderRemoteSourceResults([]);

  const response = await chrome.runtime.sendMessage({
    type: "refreshRemoteDatabase",
    urls: remoteDatabaseUrls.value
  });

  refreshDatabaseButton.disabled = false;
  clearDatabaseButton.disabled = false;

  if (!response.ok) {
    remoteDatabaseStatus.textContent = response.error || t("refreshDatabaseFailed");
    renderRemoteSourceResults(response.sourceResults || []);
    return;
  }

  remoteDatabase = response.database;
  updateDatabaseStatus();
}

async function testAiConnection() {
  await save();
  testAiButton.disabled = true;
  aiTestStatus.textContent = t("testingAiConnection");

  const response = await chrome.runtime.sendMessage({
    type: "testAiConnection",
    settings: {
      aiBaseUrl: aiBaseUrl.value,
      aiApiKey: aiApiKey.value,
      aiModel: aiModel.value,
      aiInputMode: aiInputMode.value
    }
  });

  testAiButton.disabled = false;

  if (!response.ok) {
    aiTestStatus.textContent = t("aiConnectionFailed", {
      error: response.error || t("unknownError")
    });
    return;
  }

  const category = response.result?.category || "unknown";
  const confidence = Math.round(Number(response.result?.confidence || 0) * 100);
  aiTestStatus.textContent = t("aiConnectionOk", {
    ms: response.elapsedMs || 0,
    category,
    confidence
  });
}

async function clearRemoteDatabase() {
  refreshDatabaseButton.disabled = true;
  clearDatabaseButton.disabled = true;

  const response = await chrome.runtime.sendMessage({
    type: "clearRemoteDatabase"
  });

  refreshDatabaseButton.disabled = false;
  clearDatabaseButton.disabled = false;

  if (!response.ok) {
    remoteDatabaseStatus.textContent = response.error || t("clearDatabaseFailed");
    renderRemoteSourceResults([]);
    return;
  }

  remoteDatabase = null;
  updateDatabaseStatus();
}

function updateLanguage() {
  t = createTranslator(language.value);
  document.documentElement.lang = language.value;
  document.title = t("optionTitle");
  applyTranslations(document, t);
  renderRecommendedSources();
  updateDatabaseStatus();
}

function insertRecommendedSources() {
  remoteDatabaseUrls.value = RECOMMENDED_REMOTE_SOURCES.map((source) => source.url).join("\n");
}

function appendMirrorSources() {
  appendRemoteSources(BACKUP_REMOTE_SOURCES);
}

function appendRemoteSources(sources) {
  const urls = new Set(remoteDatabaseUrls.value
    .split(/\r?\n/)
    .map((url) => url.trim())
    .filter(Boolean));

  for (const source of sources) {
    urls.add(source.url);
  }

  remoteDatabaseUrls.value = [...urls].join("\n");
  remoteDatabaseUrls.focus();
}

function updateDatabaseStatus() {
  if (database) {
    databaseStatus.textContent = t("databaseStatus", {
      count: database.domainCount || database.domains.length,
      preset: database.preset,
      version: database.version
    });
  }

  if (remoteDatabase) {
    const sourceResults = remoteDatabase.sourceResults || [];
    const successfulSources = sourceResults.filter((source) => source.ok).length;
    const failedSources = sourceResults.filter((source) => !source.ok).length;
    remoteDatabaseStatus.textContent = t("remoteDatabaseStatus", {
      count: remoteDatabase.domainCount || remoteDatabase.domains?.length || 0,
      preset: remoteDatabase.preset,
      version: remoteDatabase.version,
      successful: successfulSources,
      failed: failedSources
    });
    renderRemoteSourceResults(sourceResults);
  } else {
    remoteDatabaseStatus.textContent = t("remoteDatabaseHint");
    renderRemoteSourceResults([]);
  }
}

function renderRecommendedSources() {
  recommendedRemoteSources.replaceChildren(
    renderSourceGroup(t("recommendedSourcesGroup"), RECOMMENDED_REMOTE_SOURCES),
    renderSourceGroup(t("backupSourcesGroup"), BACKUP_REMOTE_SOURCES)
  );
}

function renderSourceGroup(title, sources) {
  const group = document.createElement("section");
  group.className = "recommended-source-group";

  const heading = document.createElement("h3");
  heading.textContent = title;

  const list = document.createElement("ul");
  list.className = "recommended-source-list";

  for (const source of sources) {
    const item = document.createElement("li");
    item.className = "recommended-source";
    item.style.cursor = "pointer";
    item.title = t("clickToUseSource");

    const name = document.createElement("strong");
    name.textContent = source.name;

    const note = document.createElement("span");
    note.className = "recommended-source-note";
    note.textContent = t(source.noteKey);

    const url = document.createElement("code");
    url.textContent = source.url;

    item.append(name, note, url);

    // 一键点击填入！
    item.addEventListener("click", () => {
      remoteDatabaseUrls.value = source.url;
      remoteDatabaseUrls.focus();
      remoteDatabaseUrls.select();
    });

    list.append(item);
  }

  group.append(heading, list);
  return group;
}

function renderRemoteSourceResults(sourceResults) {
  remoteDatabaseSourceResults.replaceChildren();

  for (const source of sourceResults || []) {
    const item = document.createElement("li");

    if (source.skipped) {
      item.className = "source-result source-result-skipped";
    } else {
      item.className = source.ok ? "source-result source-result-ok" : "source-result source-result-failed";
    }

    const status = document.createElement("span");
    status.className = "source-result-status";

    if (source.skipped) {
      status.textContent = t("sourceBackup");
    } else {
      status.textContent = source.ok ? t("sourceOk") : t("sourceFailed");
    }

    const detail = document.createElement("span");
    detail.className = "source-result-detail";

    if (source.skipped) {
      detail.textContent = t("sourceBackupResult", {
        url: source.url || ""
      });
    } else {
      detail.textContent = source.ok
        ? t("sourceDomainResult", {
          count: source.domainCount || 0,
          url: source.url || ""
        })
        : t("sourceErrorResult", {
          error: source.error || t("unknownError"),
          url: source.url || ""
        });
    }

    item.append(status, detail);
    remoteDatabaseSourceResults.append(item);
  }
}
