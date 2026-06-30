// Sandbox Zero - Output Panel Module
(function () {
  "use strict";

  let container = null;
  let contentEl = null;
  let clearBtn = null;
  let entries = [];
  let entryCounter = 0;

  const MAX_ENTRIES = 500;

  // Check if user is at bottom of scroll
  function isAtBottom() {
    if (!contentEl) return false;
    const threshold = 12;
    const distanceFromBottom =
      contentEl.scrollHeight - contentEl.scrollTop - contentEl.clientHeight;
    return distanceFromBottom < threshold;
  }

  // Scroll to bottom
  function scrollToBottom() {
    if (contentEl) {
      contentEl.scrollTop = contentEl.scrollHeight;
    }
  }

  // Render a single entry to DOM
  function renderEntry(entry) {
    const el = document.createElement("div");
    el.className = "output-entry output-" + entry.type;
    el.dataset.id = String(entry.id);

    switch (entry.type) {
      case "stdout":
        el.textContent = entry.content;
        break;
      case "stderr":
        el.textContent = entry.content;
        break;
      case "system":
        const isWarning = entry.meta && entry.meta.level === "warning";
        el.className = "output-entry output-system " + (isWarning ? "output-system-warning" : "output-system-info");
        el.textContent = entry.content;
        break;
      case "result":
        el.textContent = ">>> " + entry.content;
        break;
      case "error":
        renderErrorCard(el, entry);
        break;
      case "image":
        const img = document.createElement("img");
        img.src = "data:image/png;base64," + entry.content;
        img.alt = entry.meta && entry.meta.alt ? entry.meta.alt : "Chart";
        img.className = "output-chart-img";
        el.appendChild(img);
        break;
      default:
        el.textContent = entry.content;
    }

    return el;
  }

  // Render an error card using details/summary
  function renderErrorCard(el, entry) {
    const errorType = entry.meta && entry.meta.type ? entry.meta.type : "Error";
    const errorMessage = entry.content;
    const traceback = entry.meta && entry.meta.original ? entry.meta.original : "";

    const details = document.createElement("details");
    details.className = "output-error-details";
    details.open = false;

    const summary = document.createElement("summary");
    summary.className = "output-error-summary";

    const icon = document.createElement("span");
    icon.className = "output-error-icon";
    icon.textContent = "X ";

    const typeSpan = document.createElement("span");
    typeSpan.className = "output-error-type";
    typeSpan.textContent = errorType + ": ";

    const messageSpan = document.createElement("span");
    messageSpan.className = "output-error-message";
    messageSpan.textContent = errorMessage;

    summary.appendChild(icon);
    summary.appendChild(typeSpan);
    summary.appendChild(messageSpan);

    details.appendChild(summary);

    if (traceback) {
      const pre = document.createElement("pre");
      pre.className = "traceback";
      pre.textContent = traceback;
      details.appendChild(pre);
    }

    el.appendChild(details);
  }

  // Core append function - manages entries array and DOM
  function appendEntry(type, content, meta) {
    if (!contentEl) return;

    // Hide empty state hint on first real output
    var emptyHint = contentEl.querySelector(".output-empty");
    if (emptyHint) {
      emptyHint.style.display = "none";
    }

    const entry = {
      id: ++entryCounter,
      type: type,
      content: content,
      timestamp: Date.now(),
      meta: meta || {},
    };

    entries.push(entry);

    // Trim old entries if over limit
    while (entries.length > MAX_ENTRIES) {
      const removed = entries.shift();
      const removedEl = contentEl.querySelector(
        '[data-id="' + String(removed.id) + '"]',
      );
      if (removedEl && removedEl.parentNode) {
        removedEl.parentNode.removeChild(removedEl);
      }
    }

    // If entries were trimmed, insert a system notice
    if (entries.length === MAX_ENTRIES) {
      const notice = document.createElement("div");
      notice.className = "output-entry output-system output-trim-notice";
      notice.textContent = "... (older entries trimmed to stay within " + MAX_ENTRIES + " items)";
      contentEl.insertBefore(notice, contentEl.firstChild);
    }

    const atBottom = isAtBottom();
    const domEl = renderEntry(entry);
    contentEl.appendChild(domEl);
    if (atBottom) {
      scrollToBottom();
    }
  }

  // Public shortcut methods
  function writeStdout(text) {
    appendEntry("stdout", text);
  }

  function writeStderr(text) {
    appendEntry("stderr", text);
  }

  function writeSystem(text, level) {
    appendEntry("system", text, { level: level || "info" });
  }

  function writeError(errorObj) {
    appendEntry("error", errorObj.message || "An error occurred", {
      type: errorObj.type || "Error",
      original: errorObj.original || "",
    });
  }

  function writeResult(value) {
    appendEntry("result", String(value));
  }

  function writeImage(base64Data, options) {
    if (!contentEl) return;
    options = options || {};
    appendEntry("image", base64Data, { alt: options.alt || "Chart" });
  }

  function getHistory() {
    // Return a shallow copy of entries (no references to internal objects)
    if (!Array.isArray(entries)) {
      return [];
    }
    return entries.map(function (entry) {
      return {
        id: entry.id,
        type: entry.type,
        content: entry.content,
        timestamp: entry.timestamp,
        meta: entry.meta ? Object.assign({}, entry.meta) : {},
      };
    });
  }

  // Clear all output
  function clear() {
    entries = [];
    if (contentEl) {
      contentEl.innerHTML = "";
      // Restore empty state hint
      var emptyHint = document.createElement("div");
      emptyHint.className = "output-empty";
      emptyHint.style.cssText = "display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; padding: 20px; text-align: center;";
      emptyHint.innerHTML =
        '<div style="color: var(--text-secondary); font-size: 13px;">Output will appear here</div>' +
        '<div style="color: var(--text-secondary); font-size: 12px; margin-top: 6px;">Press Ctrl+Enter to run your code</div>';
      contentEl.appendChild(emptyHint);
    }
  }

  // Clear button handler
  let clearBtnHandler = null;
  function handleClearClick(event) {
    event.preventDefault();
    clear();
  }

  // Initialize
  function init(el) {
    container = el;

    // Create toolbar with clear button if not already present
    let toolbar = container.querySelector("#output-toolbar");
    if (!toolbar) {
      toolbar = document.createElement("div");
      toolbar.id = "output-toolbar";

      const title = document.createElement("span");
      title.className = "output-toolbar-title";
      title.textContent = "Output";

      const btn = document.createElement("button");
      btn.id = "output-clear-btn";
      btn.className = "output-clear-btn";
      btn.title = "Clear output";
      btn.setAttribute("aria-label", "Clear output");

      const icon = document.createElement("i");
      icon.setAttribute("data-lucide", "trash-2");
      btn.appendChild(icon);

      toolbar.appendChild(title);
      toolbar.appendChild(btn);

      container.insertBefore(toolbar, container.firstChild);
    }

    // Create content area if not already present
    contentEl = container.querySelector("#output-content");
    if (!contentEl) {
      contentEl = document.createElement("div");
      contentEl.id = "output-content";
      container.appendChild(contentEl);
    }

    // Initialize empty state hint (only if content area is empty)
    if (contentEl && !contentEl.firstChild) {
      var emptyHint = document.createElement("div");
      emptyHint.className = "output-empty";
      emptyHint.style.cssText =
        "display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; padding: 20px; text-align: center;";
      emptyHint.innerHTML =
        '<div style="color: var(--text-secondary); font-size: 13px;">Output will appear here</div>' +
        '<div style="color: var(--text-secondary); font-size: 12px; margin-top: 6px;">Press Ctrl+Enter to run your code</div>';
      contentEl.appendChild(emptyHint);
    }

    // Bind clear button
    clearBtn = container.querySelector("#output-clear-btn");
    if (clearBtn) {
      clearBtnHandler = handleClearClick;
      clearBtn.addEventListener("click", clearBtnHandler);
    }

    // Initialize lucide icons on the new button element
    if (typeof window.lucide !== "undefined" && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons({ root: toolbar });
    }
  }

  // Cleanup: remove event listeners
  function destroy() {
    if (clearBtn && clearBtnHandler) {
      clearBtn.removeEventListener("click", clearBtnHandler);
    }
    clearBtn = null;
    clearBtnHandler = null;
    container = null;
    contentEl = null;
    entries = [];
    entryCounter = 0;
  }

  // Expose to window for module interop
  window.OutputModule = {
    init: init,
    writeStdout: writeStdout,
    writeStderr: writeStderr,
    writeSystem: writeSystem,
    writeError: writeError,
    writeResult: writeResult,
    writeImage: writeImage,
    getHistory: getHistory,
    clear: clear,
    destroy: destroy,
  };
})();
