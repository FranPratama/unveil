// ===== Setup =====
const api = globalThis.browser ?? globalThis.chrome;

const DEFAULT_EXCLUDED_HOSTS = [
  "google.com",
  "youtube.com",
  "gmail.com",
  "facebook.com",
  "instagram.com",
  "whatsapp.com",
  "x.com",
  "twitter.com",
  "reddit.com",
  "linkedin.com",
  "github.com",
  "gitlab.com",
  "stackoverflow.com",
  "wikipedia.org",
  "amazon.com",
  "ebay.com",
  "netflix.com",
  "twitch.tv",
  "discord.com",
  "microsoft.com",
  "live.com",
  "office.com",
  "apple.com",
  "icloud.com",
  "paypal.com",
  "binance.com",
  "coinbase.com",
  "kraken.com",
  "greasyfork.org"
];

const SCRIPT_IDS = ["uv-guard", "uv-cleaner"];
const VALID_HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

// ===== Hosts =====
function normalizeHost(host) {
  return String(host).toLowerCase().replace(/^www\./, "");
}

function coversHost(parent, host) {
  return host === parent || host.endsWith("." + parent);
}

function hostPatterns(host) {
  return [`*://${host}/*`, `*://*.${host}/*`];
}

async function getDisabledHosts() {
  const { disabledHosts = [] } = await api.storage.sync.get("disabledHosts");
  return disabledHosts.filter((host) => VALID_HOST.test(host));
}

// async function getCustomExcludes() {
//   const { customExcludes = [] } = await api.storage.sync.get("customExcludes");
//   return customExcludes.filter((host) => VALID_HOST.test(host));
// }

// ===== Registration =====
async function registerScripts() {
  const disabled = await getDisabledHosts();
  // const custom = await getCustomExcludes();
  const excludeMatches = [...DEFAULT_EXCLUDED_HOSTS, ...disabled].flatMap(hostPatterns);
  // const excludeMatches = [...DEFAULT_EXCLUDED_HOSTS, ...custom, ...disabled].flatMap(hostPatterns);
  const existing = await api.scripting.getRegisteredContentScripts({ ids: SCRIPT_IDS });
  if (existing.length) {
    await api.scripting.unregisterContentScripts({ ids: existing.map((script) => script.id) });
  }
  await api.scripting.registerContentScripts([
    {
      id: "uv-guard",
      js: ["src/page-guard.js"],
      matches: ["<all_urls>"],
      excludeMatches,
      allFrames: true,
      runAt: "document_start",
      world: "MAIN"
    },
    {
      id: "uv-cleaner",
      js: ["src/cleaner.js"],
      css: ["src/cleaner.css"],
      matches: ["<all_urls>"],
      excludeMatches,
      allFrames: true,
      runAt: "document_start"
    }
  ]);
}

let syncQueue = Promise.resolve();

function syncScripts() {
  syncQueue = syncQueue.then(registerScripts).catch((error) => console.error("Unveil:", error));
  return syncQueue;
}

// ===== Messages =====
async function getStatus(rawHost) {
  const host = normalizeHost(rawHost);
  if (!VALID_HOST.test(host)) return { host, supported: false };
  const disabled = await getDisabledHosts();
  return {
    host,
    supported: true,
    defaultExcluded: DEFAULT_EXCLUDED_HOSTS.some((parent) => coversHost(parent, host)),
    enabled: !disabled.some((parent) => coversHost(parent, host))
  };
}

async function setEnabled(rawHost, enabled) {
  const host = normalizeHost(rawHost);
  if (!VALID_HOST.test(host)) return getStatus(host);
  const disabled = (await getDisabledHosts()).filter((parent) => !coversHost(parent, host));
  if (!enabled) disabled.push(host);
  await api.storage.sync.set({ disabledHosts: disabled });
  await syncScripts();
  return getStatus(host);
}

async function handleMessage(message) {
  if (message?.type === "getStatus") return getStatus(message.host);
  if (message?.type === "setEnabled") return setEnabled(message.host, message.enabled);
  throw new Error("Unknown message");
}

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message).then(sendResponse, (error) => sendResponse({ error: String(error) }));
  return true;
});

// ===== Lifecycle =====
api.runtime.onInstalled.addListener(syncScripts);
api.runtime.onStartup.addListener(syncScripts);
api.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.disabledHosts) syncScripts();
  // if (area === "sync" && changes.customExcludes) syncScripts();
});
