(() => {
  // ===== Patterns =====
  const ADBLOCK_RE =
    /ad[\s-]?block|ad[\s-]?blocker|ads? blocker|blocking ads|content blocker|bloqueur de pub|bloqueador de anúncios|bloqueador de anuncios|werbeblocker|blocco degli annunci|blokada reklam|reklam engelle|блокировщик рекламы|adblokker|pemblokir iklan/i;
  const ASK_RE =
    /disabl|turn(ed)? off|switch off|pause|deactivat|whitelist|allow ?list|allow ads|detected|désactiv|desactiv|desativ|deaktiv|disattiv|wyłącz|devre dışı|kapat|отключ|выключ|nonaktifkan|matikan/i;

  const COVER_RATIO = 0.95;
  const EDGE_SLACK = 4;
  const MAX_WALL_TEXT = 3000;
  const MAX_WALL_LINKS = 25;
  const BACKDROP_WINDOW_MS = 2000;
  const RESCAN_DELAYS = [300, 1500, 4000, 8000];
  const IS_TOP = window.top === window;
  const OBSERVE_OPTIONS = { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] };
  const api = globalThis.browser ?? globalThis.chrome;

  // ===== State =====
  const hidden = new WeakSet();
  let wallFound = false;
  let lastTextWall = -Infinity;
  let userInteracted = false;
  const pending = new Map();
  let frameRequested = false;

  for (const type of ["pointerdown", "keydown", "click"]) {
    window.addEventListener(type, () => (userInteracted = true), { capture: true, passive: true });
  }

  // ===== Detection =====
  const isVisible = (style) =>
    style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;

  const looksLikeContent = (el, text) =>
    text.length > MAX_WALL_TEXT ||
    el.querySelector("main, article, nav") !== null ||
    el.getElementsByTagName("a").length > MAX_WALL_LINKS;

  const asksToDisable = (text) => ADBLOCK_RE.test(text) && ASK_RE.test(text);

  const coversViewport = (el) => {
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.width < vw * COVER_RATIO || rect.height < vh * COVER_RATIO) return false;
    const topLeft = rect.top <= EDGE_SLACK && rect.left <= EDGE_SLACK;
    const bottomRight = vh - rect.bottom <= EDGE_SLACK && vw - rect.right <= EDGE_SLACK;
    return topLeft || bottomRight;
  };

  const isWall = (el) => {
    if (hidden.has(el) || el === document.body || el === document.documentElement) return false;
    const style = getComputedStyle(el);
    if (style.position !== "fixed" || !isVisible(style)) return false;
    const text = el.textContent ?? "";
    if (looksLikeContent(el, text)) return false;
    if (asksToDisable(text)) {
      lastTextWall = performance.now();
      return true;
    }
    const nearTextWall = performance.now() - lastTextWall < BACKDROP_WINDOW_MS;
    return IS_TOP && (!userInteracted || nearTextWall) && coversViewport(el);
  };

  // ===== Hiding =====
  const hide = (el) => {
    hidden.add(el);
    el.classList.add("uv-hidden");
    el.style.setProperty("display", "none", "important");
    wallFound = true;
    document.documentElement.setAttribute("data-uv-wall", "");
  };

  const keepHidden = (el) => {
    if (el.style.getPropertyPriority("display") !== "important" || el.style.display !== "none") {
      el.style.setProperty("display", "none", "important");
    }
    if (!el.classList.contains("uv-hidden")) el.classList.add("uv-hidden");
  };

  // ===== Unlock =====
  const LOCKED_OVERFLOW = /hidden|clip/;

  const unlockScroll = (el) => {
    if (!el) return;
    const style = getComputedStyle(el);
    const locked =
      LOCKED_OVERFLOW.test(style.overflow) || LOCKED_OVERFLOW.test(style.overflowY) || style.position === "fixed";
    if (!locked) return;
    el.classList.add("uv-scroll");
    el.style.setProperty("overflow", "auto", "important");
    el.style.setProperty("overflow-y", "auto", "important");
    if (style.position === "fixed") el.style.setProperty("position", "static", "important");
  };

  const unblur = () => {
    for (const el of document.body?.querySelectorAll("*") ?? []) {
      if (hidden.has(el)) continue;
      const filter = getComputedStyle(el).filter;
      if (filter.includes("blur")) el.classList.add("uv-unblur");
    }
  };

  const unlock = (withUnblur) => {
    if (!wallFound) return;
    unlockScroll(document.documentElement);
    unlockScroll(document.body);
    if (withUnblur) unblur();
  };

  // ===== Scanning =====
  const checkElement = (el) => {
    if (!isWall(el)) return false;
    hide(el);
    return true;
  };

  const scanRoot = (root) => {
    let found = false;
    for (const el of root.querySelectorAll("*")) {
      if (checkElement(el) || scanShadow(el)) found = true;
    }
    return found;
  };

  const scanShadow = (el) => {
    const shadow = getShadow(el);
    if (!shadow) return false;
    watchShadow(shadow);
    return scanRoot(shadow);
  };

  const checkTree = (root) => {
    if (checkElement(root)) return true;
    const inShadow = scanShadow(root);
    return scanRoot(root) || inShadow;
  };

  const fullScan = () => {
    if (!document.body) return;
    unlock(checkTree(document.body) || wallFound);
  };

  const flush = () => {
    frameRequested = false;
    let found = false;
    for (const [node, deep] of pending) {
      if (!node.isConnected) continue;
      if (hidden.has(node)) keepHidden(node);
      else if (node === document.body || node === document.documentElement) continue;
      else if (deep ? checkTree(node) : checkElement(node)) found = true;
    }
    pending.clear();
    unlock(found);
  };

  const queue = (node, deep) => {
    if (!(node instanceof Element)) return;
    if (!pending.get(node)) pending.set(node, deep);
    if (!frameRequested) {
      frameRequested = true;
      requestAnimationFrame(flush);
    }
  };

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === "childList") mutation.addedNodes.forEach((node) => queue(node, true));
      else queue(mutation.target, false);
    }
  });

  // ===== Shadow DOM =====
  const watchedRoots = new WeakSet();

  function getShadow(el) {
    try {
      return api?.dom?.openOrClosedShadowRoot?.(el) ?? el.openOrClosedShadowRoot ?? el.shadowRoot ?? null;
    } catch {
      return null;
    }
  }

  function watchShadow(root) {
    if (watchedRoots.has(root)) return;
    watchedRoots.add(root);
    observer.observe(root, OBSERVE_OPTIONS);
  }

  // ===== Start =====
  observer.observe(document, OBSERVE_OPTIONS);

  const start = () => {
    fullScan();
    for (const delay of RESCAN_DELAYS) setTimeout(fullScan, delay);
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
