(() => {
  // ===== Fake detectors =====
  class FakeDetector {
    onDetected() {
      return this;
    }
    onNotDetected(callback) {
      if (typeof callback === "function") setTimeout(callback, 1);
      return this;
    }
    on(detected, callback) {
      return detected ? this : this.onNotDetected(callback);
    }
    check() {
      return true;
    }
    emitEvent() {
      return this;
    }
    clearEvent() {
      return this;
    }
    setOption() {
      return this;
    }
  }

  const lockGlobal = (name, value) => {
    try {
      Object.defineProperty(window, name, { configurable: true, get: () => value, set() {} });
    } catch {}
  };

  for (const name of ["fuckAdBlock", "blockAdBlock", "sniffAdBlock"]) lockGlobal(name, new FakeDetector());
  for (const name of ["FuckAdBlock", "BlockAdBlock", "SniffAdBlock"]) {
    lockGlobal(name, function Detector() {
      return new FakeDetector();
    });
  }
  lockGlobal("canRunAds", true);
  lockGlobal("canShowAds", true);
  lockGlobal("isAdBlockActive", false);

  // ===== Bait elements =====
  const BAIT_RE =
    /(^|[\s_-])(adsbox|ad-?banner|adbanner|pub_\d+x\d+|text-?ad|textads|banner[-_]ad|ad-placement|adsbygoogle|sponsor-?ad)($|[\s_-])/i;

  const isBait = (el) =>
    el instanceof HTMLElement &&
    el.childElementCount === 0 &&
    BAIT_RE.test(`${el.id} ${el.getAttribute("class") ?? ""}`) &&
    !el.textContent.trim();

  const wrapGetter = (proto, prop, fake) => {
    const descriptor = Object.getOwnPropertyDescriptor(proto, prop);
    if (!descriptor?.get) return;
    Object.defineProperty(proto, prop, {
      ...descriptor,
      get() {
        const value = descriptor.get.call(this);
        return fake(this, value);
      }
    });
  };

  for (const prop of ["offsetHeight", "offsetWidth"]) {
    wrapGetter(HTMLElement.prototype, prop, (el, value) => (value === 0 && isBait(el) ? 1 : value));
  }
  for (const prop of ["clientHeight", "clientWidth"]) {
    wrapGetter(Element.prototype, prop, (el, value) => (value === 0 && isBait(el) ? 1 : value));
  }
  wrapGetter(HTMLElement.prototype, "offsetParent", (el, value) =>
    value === null && isBait(el) ? document.body : value
  );

  const nativeRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const rect = nativeRect.call(this);
    if (rect.width === 0 && rect.height === 0 && isBait(this)) return new DOMRect(rect.x, rect.y, 1, 1);
    return rect;
  };

  const VISIBLE_STYLE = { display: "block", visibility: "visible" };
  const nativeGetComputedStyle = window.getComputedStyle;
  window.getComputedStyle = function getComputedStyle(el, pseudo) {
    const style = nativeGetComputedStyle.call(window, el, pseudo);
    if (pseudo || !isBait(el) || (style.display !== "none" && style.visibility !== "hidden")) return style;
    return new Proxy(style, {
      get(target, prop) {
        if (prop in VISIBLE_STYLE) return VISIBLE_STYLE[prop];
        if (prop === "getPropertyValue") {
          return (name) => VISIBLE_STYLE[name] ?? target.getPropertyValue(name);
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  };

  // ===== Unblocked events =====
  const UNBLOCKED_EVENTS = new Set(["contextmenu", "copy", "cut", "selectstart"]);

  const nativePreventDefault = Event.prototype.preventDefault;
  Event.prototype.preventDefault = function preventDefault() {
    if (UNBLOCKED_EVENTS.has(this.type)) return;
    return nativePreventDefault.call(this);
  };

  const returnValue = Object.getOwnPropertyDescriptor(Event.prototype, "returnValue");
  if (returnValue?.set) {
    Object.defineProperty(Event.prototype, "returnValue", {
      ...returnValue,
      set(value) {
        if (value === false && UNBLOCKED_EVENTS.has(this.type)) return;
        returnValue.set.call(this, value);
      }
    });
  }

  // ===== Protected nodes =====
  const wallFound = () => document.documentElement?.hasAttribute("data-uv-wall") ?? false;

  const isProtected = (node) =>
    wallFound() && (node === document.documentElement || node === document.head || node === document.body);

  // ===== Removal guards =====
  const nativeRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function removeChild(child) {
    if (isProtected(child)) return child;
    return nativeRemoveChild.call(this, child);
  };

  const nativeReplaceChild = Node.prototype.replaceChild;
  Node.prototype.replaceChild = function replaceChild(newChild, oldChild) {
    if (isProtected(oldChild)) return oldChild;
    return nativeReplaceChild.call(this, newChild, oldChild);
  };

  const nativeRemove = Element.prototype.remove;
  Element.prototype.remove = function remove() {
    if (isProtected(this)) return;
    return nativeRemove.call(this);
  };

  // ===== innerHTML guard =====
  const innerHTML = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
  if (innerHTML?.set) {
    Object.defineProperty(Element.prototype, "innerHTML", {
      configurable: true,
      enumerable: innerHTML.enumerable,
      get: innerHTML.get,
      set(value) {
        if (isProtected(this) && document.readyState !== "loading") return;
        innerHTML.set.call(this, value);
      }
    });
  }

  // ===== Right-click and selection =====
  const BLOCKING_HANDLERS = ["oncontextmenu", "onselectstart", "ondragstart", "oncopy", "oncut", "onmousedown"];
  const BLOCKING_EVENTS = "contextmenu selectstart dragstart copy cut";

  const restoreInteraction = () => {
    for (const target of [document, document.body]) {
      if (!target) continue;
      for (const handler of BLOCKING_HANDLERS) target[handler] = null;
    }
    const selector = BLOCKING_HANDLERS.map((handler) => `[${handler}]`).join(",");
    for (const el of document.querySelectorAll(selector)) {
      for (const handler of BLOCKING_HANDLERS) {
        if (handler !== "onmousedown" || el.tagName === "IMG") el.removeAttribute(handler);
      }
    }
    const jq = window.jQuery;
    if (typeof jq === "function" && typeof jq.fn?.off === "function") {
      jq(document).off(BLOCKING_EVENTS);
      jq(document.body).off(BLOCKING_EVENTS);
    }
  };

  // ===== Start =====
  window.addEventListener("load", () => {
    restoreInteraction();
    setTimeout(restoreInteraction, 1500);
  });
})();
