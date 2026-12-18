// ===== Setup =====
const api = globalThis.browser ?? globalThis.chrome;

const hostEl = document.getElementById("host");
const toggleEl = document.getElementById("toggle");
const statusEl = document.getElementById("status");
const reloadEl = document.getElementById("reload");

let activeTab = null;
let currentHost = "";

// ===== Render =====
function render(status) {
  hostEl.textContent = status.host || "This page";
  if (!status.supported) {
    toggleEl.checked = false;
    toggleEl.disabled = true;
    statusEl.textContent = "Not available on this page.";
    return;
  }
  if (status.defaultExcluded) {
    toggleEl.checked = false;
    toggleEl.disabled = true;
    statusEl.textContent = "Excluded by default.";
    return;
  }
  toggleEl.checked = status.enabled;
  toggleEl.disabled = false;
  statusEl.textContent = status.enabled ? "Unveiling pages here." : "Paused on this site.";
}

// ===== Actions =====
async function load() {
  [activeTab] = await api.tabs.query({ active: true, currentWindow: true });
  let url = null;
  try {
    url = new URL(activeTab?.url ?? "");
  } catch {
    url = null;
  }
  if (!url || !/^https?:$/.test(url.protocol)) {
    render({ host: "", supported: false });
    return;
  }
  currentHost = url.hostname;
  render(await api.runtime.sendMessage({ type: "getStatus", host: currentHost }));
}

toggleEl.addEventListener("change", async () => {
  toggleEl.disabled = true;
  const status = await api.runtime.sendMessage({
    type: "setEnabled",
    host: currentHost,
    enabled: toggleEl.checked
  });
  render(status);
  reloadEl.hidden = false;
});

reloadEl.addEventListener("click", async () => {
  if (activeTab?.id !== undefined) await api.tabs.reload(activeTab.id);
  window.close();
});

// ===== Start =====
load();
