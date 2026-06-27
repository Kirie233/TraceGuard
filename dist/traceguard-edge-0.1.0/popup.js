import { createTranslator, applyTranslations } from "./i18n.js";
import { getSettings } from "./shared.js";
import { initAllCustomSelects } from "./custom-select.js";

const scanButton = document.querySelector("#scanButton");
const selectAllButton = document.querySelector("#selectAllButton");
const deleteButton = document.querySelector("#deleteButton");
const optionsButton = document.querySelector("#optionsButton");
const statusText = document.querySelector("#status");
const summaryText = document.querySelector("#summaryText");
const resultsElement = document.querySelector("#results");
const aiReviewPanel = document.querySelector("#aiReviewPanel");
const rangeSelect = document.querySelector("#range");
const privacyBlurToggle = document.querySelector("#privacyBlurToggle");
const matchCountText = document.querySelector("#matchCount");
const popupContainer = document.querySelector(".popup");

let currentMatches = [];
let lastDatabaseDomains = 0;
let lastScanned = 0;
let lastDatabaseStatus = "unknown";
let lastMatchSources = {};
let lastAiReview = null;
let lastTimings = null;
let t = createTranslator("zh-CN");

init();

async function init() {
  const settings = await getSettings();
  t = createTranslator(settings.language);
  document.documentElement.lang = settings.language;
  document.title = t("appTitle");
  applyTranslations(document, t);

  scanButton.addEventListener("click", scan);
  selectAllButton.addEventListener("click", toggleSelectAllResults);
  deleteButton.addEventListener("click", deleteSelected);
  optionsButton.addEventListener("click", () => chrome.runtime.openOptionsPage());

  if (privacyBlurToggle) {
    privacyBlurToggle.addEventListener("change", (e) => {
      if (e.target.checked) {
        document.body.classList.add("privacy-blur-active");
      } else {
        document.body.classList.remove("privacy-blur-active");
      }
    });
    // Default enabled
    document.body.classList.add("privacy-blur-active");
  }

  initAllCustomSelects();
}

async function scan() {
  setBusy(true, t("scanningHistory"));
  resultsElement.textContent = "";
  aiReviewPanel.hidden = true;
  aiReviewPanel.textContent = "";
  currentMatches = [];
  matchCountText.textContent = "0";
  updateBulkActionState(0);

  const response = await chrome.runtime.sendMessage({
    type: "scanHistory",
    days: Number(rangeSelect.value)
  });

  if (!response.ok) {
    setBusy(false, t("scanFailed"));
    summaryText.textContent = response.error || t("unableToScan");
    return;
  }

  currentMatches = response.matches;
  lastDatabaseDomains = response.databaseDomains || 0;
  lastScanned = response.totalScanned || 0;
  lastDatabaseStatus = response.databaseStatus || "unknown";
  lastMatchSources = response.matchSources || {};
  lastAiReview = response.aiReview || null;
  lastTimings = response.timings || null;
  renderResults();
  renderAiReviewPanel();
  setBusy(false, t("ready"));
}

async function deleteSelected() {
  const selected = getSelectedMatches();
  if (selected.length === 0) return;

  const confirmed = confirm(t("confirmDelete", { count: selected.length }));
  if (!confirmed) return;

  // Visual feedback: slide selected elements left and fade
  const rows = [...resultsElement.querySelectorAll(".result")];
  const checkboxes = [...resultsElement.querySelectorAll("input[type='checkbox']")];
  const rowsToAnimate = rows.filter((_row, index) => checkboxes[index]?.checked);

  for (const row of rowsToAnimate) {
    row.classList.add("fade-out");
  }

  // Set loading state
  setBusy(true, t("deletingSelected"));

  // Wait for animation to finish (350ms matching the transition duration in CSS)
  await new Promise((resolve) => setTimeout(resolve, 350));

  const response = await chrome.runtime.sendMessage({
    type: "deleteHistory",
    urls: selected.map((match) => match.url)
  });

  if (!response.ok) {
    setBusy(false, t("deleteFailed"));
    summaryText.textContent = response.error || t("unableToDelete");
    // Remove anim classes on failure to restore state
    for (const row of rowsToAnimate) {
      row.classList.remove("fade-out");
    }
    return;
  }

  currentMatches = currentMatches.filter((match) => !selected.some((item) => item.url === match.url));
  renderResults();
  setBusy(false, t("deletedUrls", { count: response.deleted }));
}

function renderResults() {
  resultsElement.textContent = "";
  matchCountText.textContent = currentMatches.length;

  if (currentMatches.length === 0) {
    summaryText.textContent = getEmptySummary();
    deleteButton.disabled = true;
    updateBulkActionState(0);
    
    // Render an elegant empty state
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
        <polyline points="22 4 12 14.01 9 11.01"/>
      </svg>
      <div style="font-weight: 600; font-size: 13px;">${t("ready")}</div>
    `;
    resultsElement.append(empty);
    return;
  }

  for (const match of currentMatches) {
    const row = document.createElement("article");
    row.className = "result";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = Boolean(match.selected);
    checkbox.addEventListener("change", updateDeleteState);

    const content = document.createElement("div");
    content.className = "result-content";

    const title = document.createElement("div");
    title.className = "result-title";
    title.textContent = match.title || match.url;
    title.title = match.title || match.url;

    const url = document.createElement("div");
    url.className = "result-url";
    url.textContent = match.url;
    url.title = match.url;

    const metaRow = document.createElement("div");
    metaRow.className = "result-meta-row";

    const timeSpan = document.createElement("span");
    timeSpan.className = "result-time";
    timeSpan.textContent = formatDate(match.lastVisitTime);
    metaRow.append(timeSpan);

    const sourceClass = match.classification.source.replace(/_/g, "-");
    const sourceBadge = document.createElement("span");
    sourceBadge.className = `badge badge-${sourceClass}`;
    sourceBadge.textContent = translateSource(match.classification.source);
    metaRow.append(sourceBadge);

    if (match.classification.confidence && match.classification.confidence < 1) {
      const confidenceSpan = document.createElement("span");
      confidenceSpan.className = "confidence-indicator";
      confidenceSpan.textContent = `${Math.round(match.classification.confidence * 100)}%`;
      metaRow.append(confidenceSpan);
    }

    const reasonSpan = document.createElement("span");
    reasonSpan.className = "result-reason";
    reasonSpan.textContent = translateReason(match.classification.reason);
    metaRow.append(reasonSpan);

    const matchedDetail = document.createElement("div");
    matchedDetail.className = "result-url";
    matchedDetail.textContent = formatMatchedDetail(match.classification);

    content.append(title, url, metaRow, matchedDetail);
    row.append(checkbox, content);
    resultsElement.append(row);
  }

  updateDeleteState();
}

function renderAiReviewPanel() {
  aiReviewPanel.textContent = "";

  if (!lastAiReview?.enabled) {
    aiReviewPanel.hidden = true;
    return;
  }

  const details = Array.isArray(lastAiReview.details) ? lastAiReview.details : [];
  const wrapper = document.createElement("details");
  wrapper.className = "ai-review-details";
  wrapper.open = false;

  const summary = document.createElement("summary");
  summary.textContent = t("aiReviewSummary", {
    reviewed: lastAiReview.reviewed || 0,
    candidates: lastAiReview.candidateCount || 0,
    adult: lastAiReview.adult || 0,
    unknown: lastAiReview.unknown || 0,
    failed: lastAiReview.failed || 0
  });
  wrapper.append(summary);

  if (!lastAiReview.configured) {
    const notice = document.createElement("p");
    notice.className = "ai-review-notice";
    notice.textContent = t("aiNotConfigured");
    wrapper.append(notice);
  }

  if (lastAiReview.errors?.length) {
    const errors = document.createElement("ul");
    errors.className = "ai-review-errors";
    for (const error of lastAiReview.errors) {
      const item = document.createElement("li");
      item.textContent = error;
      errors.append(item);
    }
    wrapper.append(errors);
  }

  if (details.length) {
    const list = document.createElement("div");
    list.className = "ai-review-list";

    for (const detail of details) {
      list.append(renderAiReviewDetail(detail));
    }

    wrapper.append(list);
  }

  aiReviewPanel.append(wrapper);
  aiReviewPanel.hidden = false;
}

function renderAiReviewDetail(detail) {
  const item = document.createElement("article");
  item.className = "ai-review-item";

  const title = document.createElement("div");
  title.className = "ai-review-title";
  title.textContent = detail.title || detail.url;
  title.title = detail.title || detail.url;

  const url = document.createElement("div");
  url.className = "ai-review-url";
  url.textContent = detail.url || "";
  url.title = detail.url || "";

  const meta = document.createElement("div");
  meta.className = "ai-review-meta";

  const category = document.createElement("span");
  category.className = `badge badge-ai-review-${detail.category}`;
  category.textContent = translateAiCategory(detail.category);
  meta.append(category);

  const confidence = document.createElement("span");
  confidence.textContent = `${Math.round(Number(detail.confidence || 0) * 100)}%`;
  meta.append(confidence);

  const entered = document.createElement("span");
  entered.textContent = detail.enteredResults ? t("enteredCleanupResults") : t("notEnteredCleanupResults");
  meta.append(entered);

  const reason = document.createElement("div");
  reason.className = "ai-review-reason";
  reason.textContent = detail.reason || "";

  const input = document.createElement("code");
  input.className = "ai-review-input";
  input.textContent = detail.aiInput ? JSON.stringify(detail.aiInput) : t("none");

  item.append(title, url, meta, reason, input);
  return item;
}

function getSelectedMatches() {
  const checkboxes = [...resultsElement.querySelectorAll("input[type='checkbox']")];
  return currentMatches.filter((_match, index) => checkboxes[index]?.checked);
}

function updateDeleteState() {
  const selectedCount = getSelectedMatches().length;
  summaryText.textContent = t("summary", {
    matches: currentMatches.length,
    selected: selectedCount,
    domains: lastDatabaseDomains,
    scanned: lastScanned,
    sources: formatMatchSources(lastMatchSources)
  }) + formatTimingSuffix(lastTimings);
  updateBulkActionState(selectedCount);
}

function updateBulkActionState(selectedCount = getSelectedMatches().length) {
  const hasMatches = currentMatches.length > 0;
  const allSelected = hasMatches && selectedCount === currentMatches.length;

  selectAllButton.disabled = !hasMatches;
  selectAllButton.textContent = allSelected ? t("clearSelection") : t("selectAllResults");
  deleteButton.disabled = selectedCount === 0;
}

function toggleSelectAllResults() {
  const checkboxes = [...resultsElement.querySelectorAll("input[type='checkbox']")];
  if (checkboxes.length === 0) return;

  const shouldSelect = getSelectedMatches().length !== currentMatches.length;
  for (const checkbox of checkboxes) {
    checkbox.checked = shouldSelect;
  }

  updateDeleteState();
}

function getEmptySummary() {
  if (lastDatabaseStatus === "disabled") {
    return t("databaseDisabled", { scanned: lastScanned });
  }

  if (lastDatabaseStatus === "failed") {
    return t("databaseFailed", { scanned: lastScanned });
  }

  return t("noMatches", {
    count: lastDatabaseDomains,
    scanned: lastScanned
  }) + formatTimingSuffix(lastTimings);
}

function formatTimingSuffix(timings) {
  if (!timings) return "";

  return ` ${t("scanTimings", {
    total: timings.totalMs || 0,
    history: timings.historyMs || 0,
    local: timings.localMatchMs || 0,
    ai: timings.aiMs || 0
  })}`;
}

function setBusy(isBusy, status) {
  scanButton.disabled = isBusy;
  selectAllButton.disabled = isBusy || currentMatches.length === 0;
  deleteButton.disabled = isBusy || getSelectedMatches().length === 0;
  statusText.textContent = status;
  if (popupContainer) {
    if (isBusy) {
      popupContainer.classList.add("is-busy");
    } else {
      popupContainer.classList.remove("is-busy");
    }
  }
}

function formatDate(value) {
  if (!value) return t("unknownTime");
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function translateSource(source) {
  const keys = {
    local_allowlist: "localAllowlist",
    local_domain_list: "localDomainList",
    local_keyword: "localKeyword",
    domain_heuristic: "domainHeuristic",
    heuristic: "heuristic",
    ai: "ai",
    local: "local"
  };
  return t(keys[source] || source);
}

function translateAiCategory(category) {
  const keys = {
    adult: "aiCategoryAdult",
    unknown: "aiCategoryUnknown",
    failed: "aiCategoryFailed"
  };
  return t(keys[category] || category);
}

function translateReason(reason) {
  const matchedKeyword = /^Matched keyword (.+)$/.exec(reason || "");
  if (matchedKeyword) {
    return t("reasonMatchedKeyword", { keyword: matchedKeyword[1] });
  }

  const matched = /^Matched (.+)$/.exec(reason || "");
  if (matched) {
    return t("reasonMatched", { domain: matched[1] });
  }

  const domainTerm = /^Domain contains high-risk term (.+)$/.exec(reason || "");
  if (domainTerm) {
    return t("reasonDomainHeuristicTerm", { term: domainTerm[1] });
  }

  const heuristicTerm = /^URL or title contains high-risk term (.+)$/.exec(reason || "");
  if (heuristicTerm) {
    return t("reasonHeuristicTerm", { term: heuristicTerm[1] });
  }

  const keys = {
    "Matched local allowlist": "reasonAllowlist",
    "Domain contains high-risk terms": "reasonDomainHeuristic",
    "URL or title contains high-risk terms": "reasonHeuristic",
    "AI review": "reasonAi",
    invalid_url: "reasonInvalidUrl",
    no_local_match: "reasonNoLocalMatch"
  };

  return keys[reason] ? t(keys[reason]) : reason;
}

function formatMatchedDetail(classification) {
  const matched = classification?.matched;
  if (!matched?.value) {
    return inferMatchedDetailFromReason(classification?.reason);
  }

  if (matched.type === "domain") {
    return t("matchedDomain", { value: matched.value });
  }

  if (matched.type === "domain_keyword") {
    return t("matchedDomainKeyword", {
      value: matched.value,
      context: matched.context || ""
    });
  }

  if (matched.type === "keyword") {
    return t("matchedKeyword", { value: matched.value });
  }

  if (matched.type === "ai_reason") {
    return t("matchedAiReason", { value: matched.value });
  }

  return t("matchedValue", { value: matched.value });
}

function inferMatchedDetailFromReason(reason) {
  const matchedKeyword = /^Matched keyword (.+)$/.exec(reason || "");
  if (matchedKeyword) {
    return t("matchedKeyword", { value: matchedKeyword[1] });
  }

  const matchedDomain = /^Matched (.+)$/.exec(reason || "");
  if (matchedDomain) {
    return t("matchedDomain", { value: matchedDomain[1] });
  }

  const domainTerm = /^Domain contains high-risk term (.+)$/.exec(reason || "");
  if (domainTerm) {
    return t("matchedDomainKeyword", {
      value: domainTerm[1],
      context: ""
    });
  }

  const heuristicTerm = /^URL or title contains high-risk term (.+)$/.exec(reason || "");
  if (heuristicTerm) {
    return t("matchedKeyword", { value: heuristicTerm[1] });
  }

  return t("matchedLegacy");
}

function formatMatchSources(sources) {
  const parts = [];
  const domainMatches = Number(sources.local_domain_list || 0);
  const keywordMatches = Number(sources.local_keyword || 0);
  const domainHeuristicMatches = Number(sources.domain_heuristic || 0);
  const heuristicMatches = Number(sources.heuristic || 0);
  const aiMatches = Number(sources.ai || 0);

  if (domainMatches > 0) parts.push(t("sourceDomainCount", { count: domainMatches }));
  if (keywordMatches > 0) parts.push(t("sourceKeywordCount", { count: keywordMatches }));
  if (domainHeuristicMatches > 0) parts.push(t("sourceDomainHeuristicCount", { count: domainHeuristicMatches }));
  if (heuristicMatches > 0) parts.push(t("sourceHeuristicCount", { count: heuristicMatches }));
  if (aiMatches > 0) parts.push(t("sourceAiCount", { count: aiMatches }));

  return parts.length > 0 ? parts.join(", ") : t("none");
}
