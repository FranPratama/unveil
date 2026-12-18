/*
// ===== Setup =====
const api = globalThis.browser ?? globalThis.chrome;
const VALID_HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

const excludesEl = document.getElementById("excludes");
const saveEl = document.getElementById("save");
const savedEl = document.getElementById("saved");

// ===== Parse =====
function parseHosts(text) {
  const hosts = text
    .split(/\s+/)
    .map((line) => line.trim().toLowerCase().replace(/^www\./, ""))
    .filter((host) => VALID_HOST.test(host));
  return [...new Set(hosts)];
}

// ===== Load and save =====
async function load() {
  const { customExcludes = [] } = await api.storage.sync.get("customExcludes");
  excludesEl.value = customExcludes.join("\n");
}

saveEl.addEventListener("click", async () => {
  const customExcludes = parseHosts(excludesEl.value);
  await api.storage.sync.set({ customExcludes });
  excludesEl.value = customExcludes.join("\n");
  savedEl.hidden = false;
  setTimeout(() => (savedEl.hidden = true), 1500);
});

// ===== Start =====
load();
*/
