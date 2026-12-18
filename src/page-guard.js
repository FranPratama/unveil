(() => {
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
