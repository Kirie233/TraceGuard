import assert from "node:assert/strict";
import {
  classifyByLocalLists,
  getDomainCandidates,
  getUrlDomainCandidates,
  normalizeDomain,
  normalizeAiInputMode,
  normalizeAiReviewScope,
  normalizeUrlList,
  parseAdultDatabaseText,
  sanitizeForAi
} from "../shared.js";

const settings = {
  adultDomains: [],
  adultKeywords: [],
  allowDomains: [],
  adultDomainSet: new Set(["example-nsfw.com", "target-nsfw.test"]),
  adultKeywordSet: new Set(),
  allowDomainSet: new Set(),
  minConfidence: 0.8
};

assert.equal(normalizeDomain("https://www.Example-NSFW.com./path"), "example-nsfw.com");
assert.deepEqual(normalizeUrlList("https://a.example/list.txt\n# comment\nhttps://b.example/list.txt\nhttps://a.example/list.txt"), [
  "https://a.example/list.txt",
  "https://b.example/list.txt"
]);
assert.equal(normalizeAiReviewScope("all"), "uncertain");
assert.equal(normalizeAiReviewScope("non_allowed"), "uncertain");
assert.equal(normalizeAiReviewScope("bad"), "uncertain");
assert.equal(normalizeAiInputMode("full"), "full");
assert.equal(normalizeAiInputMode("bad"), "privacy");
assert.deepEqual(getDomainCandidates("a.b.example-nsfw.com"), [
  "a.b.example-nsfw.com",
  "b.example-nsfw.com",
  "example-nsfw.com"
]);

assert.deepEqual(getUrlDomainCandidates(new URL("https://www.example-nsfw.com/video")), [
  "example-nsfw.com"
]);

assert.ok(getUrlDomainCandidates(new URL("https://search.example/?q=https%3A%2F%2Ftarget-nsfw.test%2Fwatch")).includes("target-nsfw.test"));

const direct = classifyByLocalLists({
  id: "1",
  url: "https://sub.example-nsfw.com/watch",
  title: ""
}, settings);
assert.equal(direct.category, "adult");
assert.equal(direct.source, "local_domain_list");
assert.equal(direct.confidence, 1);
assert.deepEqual(direct.matched, {
  type: "domain",
  value: "example-nsfw.com"
});

const embedded = classifyByLocalLists({
  id: "2",
  url: "https://search.example/?q=https%3A%2F%2Ftarget-nsfw.test%2Fwatch",
  title: ""
}, settings);
assert.equal(embedded.category, "adult");
assert.equal(embedded.source, "local_domain_list");
assert.equal(embedded.confidence, 1);

const customParentDomain = classifyByLocalLists({
  id: "2b",
  url: "https://sub.laowang.vip/watch",
  title: ""
}, {
  ...settings,
  adultDomainSet: new Set(["laowang.vip"])
});
assert.equal(customParentDomain.category, "adult");
assert.equal(customParentDomain.source, "local_domain_list");
assert.deepEqual(customParentDomain.matched, {
  type: "domain",
  value: "laowang.vip"
});

const keyword = classifyByLocalLists({
  id: "3",
  url: "https://example.com/watch",
  title: "laowang latest mirror"
}, {
  ...settings,
  adultKeywordSet: new Set(["laowang"])
});
assert.equal(keyword.category, "adult");
assert.equal(keyword.source, "local_keyword");
assert.equal(keyword.confidence, 1);
assert.deepEqual(keyword.matched, {
  type: "keyword",
  value: "laowang"
});

const remoteText = [
  "# comment",
  "0.0.0.0 www.laowang.vip",
  "||sub.target-nsfw.test^",
  "*.mirror-nsfw.example"
].join("\n");
const parsedRemote = parseAdultDatabaseText(remoteText, "https://mirror.example/nsfw.txt");
assert.ok(parsedRemote.domains.includes("laowang.vip"));
assert.ok(parsedRemote.domains.includes("sub.target-nsfw.test"));
assert.ok(parsedRemote.domains.includes("mirror-nsfw.example"));
assert.equal(parsedRemote.sourceUrl, "https://mirror.example/nsfw.txt");

const hageziWildcard = parseAdultDatabaseText([
  "*.laowang.vip",
  "||laowang.co^",
  "0.0.0.0 www.laowang859iut.xyz"
].join("\n"));
assert.ok(hageziWildcard.domains.includes("laowang.vip"));
assert.ok(hageziWildcard.domains.includes("laowang.co"));
assert.ok(hageziWildcard.domains.includes("laowang859iut.xyz"));

const normalUrlCandidates = getUrlDomainCandidates(new URL("https://sub.example.com/watch/path"));
assert.deepEqual(normalUrlCandidates, ["sub.example.com", "example.com"]);
const embeddedUrlCandidates = getUrlDomainCandidates(new URL("https://redirect.example/go?u=https%3A%2F%2Fsub.laowang.vip%2Fwatch"));
assert.ok(embeddedUrlCandidates.includes("redirect.example"));
assert.ok(embeddedUrlCandidates.includes("laowang.vip"));

const aiPrivacy = sanitizeForAi({
  id: "4",
  url: "https://example.com/watch/some-video?token=secret",
  title: "Example title",
  visitCount: 12
}, "privacy");
assert.equal(aiPrivacy.hostname, "example.com");
assert.equal(aiPrivacy.url, undefined);

const aiFull = sanitizeForAi({
  id: "5",
  url: "https://example.com/watch/some-video?token=secret",
  title: "Example title",
  lastVisitTime: 123,
  visitCount: 12,
  typedCount: 1
}, "full");
assert.equal(aiFull.url, "https://example.com/watch/some-video?token=secret");
assert.equal(aiFull.visitCount, 12);

console.log("shared tests ok");
