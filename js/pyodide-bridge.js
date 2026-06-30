// Sandbox Zero - Pyodide Web Worker Bridge (main thread)
// Wraps Worker IPC with the same API surface as the original PyodideModule
// so files/app/scenes/packages need no modifications.

"use strict";

(function () {
  const WORKER_SCRIPT = "js/pyodide-worker.js";
  const CDN_URL = 'https://cdn.jsdelivr.net/pyodide/v0.25.0/full/';
  const LOCAL_URL = './public/pyodide/';

  let worker = null;
  let ready = false;
  let loading = false;
  let pythonVersion = null;
  let pendingRequests = Object.create(null); // id -> { resolve, reject, stdout, stderr, onImage, buffer: { stdout, stderr } }
  let requestCounter = 0;
  let initAttempts = 0;
  let initResolve = null;
  let initReject = null;
  let initInProgress = false;   // 防重入：防止 init() 被多次调用
  let initFailed = false;        // 防双显：worker 已报错时，catch 不再重复提示

  // Preserve stdout/stderr/onImage hooks already set by app.js,
  // and provide safe noops for anything missing.
  window._pyodideHooks = window._pyodideHooks || {};
  window._pyodideHooks.stdout = window._pyodideHooks.stdout || function () {};
  window._pyodideHooks.stderr = window._pyodideHooks.stderr || function () {};
  window._pyodideHooks.onImage = window._pyodideHooks.onImage || function () {};

  // --------------------------------------------------------------------------
  // UI status helpers
  // --------------------------------------------------------------------------
  function updateStatus(state, detail) {
    const dot = document.querySelector("#python-status-dot");
    const text = document.querySelector("#python-status");
    const runBtn = document.querySelector("#run-btn");
    if (!dot || !text) return;

    dot.classList.remove("status-loading", "status-ready", "status-error");

    switch (state) {
      case "loading":
        dot.classList.add("status-loading");
        text.textContent = "Python: Loading...";
        if (runBtn) {
          runBtn.disabled = true;
          runBtn.title = "Python environment is loading...";
        }
        break;
      case "ready":
        dot.classList.add("status-ready");
        const versionStr = detail
          ? "Python " + String(detail).split(".").slice(0, 2).join(".") + ".x"
          : "Python Ready";
        text.textContent = versionStr + " | Ready";
        if (runBtn) {
          runBtn.disabled = false;
          runBtn.title = "Run Code (Ctrl+Enter / Shift+Enter)";
        }
        break;
      case "error":
        dot.classList.add("status-error");
        text.textContent = "Python: Error";
        if (runBtn) {
          runBtn.disabled = true;
          runBtn.title = "Python environment unavailable";
        }
        break;
      default:
        text.textContent = "Python: Unknown";
    }
  }

  function appendSystemMessage(message, level) {
    const OutputModule = window.OutputModule;
    if (OutputModule && typeof OutputModule.writeSystem === "function") {
      OutputModule.writeSystem(message, level || "info");
    }
  }

  function showErrorInOutput(message) {
    const OutputModule = window.OutputModule;
    if (OutputModule && typeof OutputModule.writeError === "function") {
      OutputModule.writeError({
        type: "LoadError",
        message: message,
        original: "",
      });
    } else if (OutputModule && typeof OutputModule.writeSystem === "function") {
      OutputModule.writeSystem(message, "warning");
    }
  }

  // --------------------------------------------------------------------------
  // Worker lifecycle
  // --------------------------------------------------------------------------
  function createWorker() {
    if (worker) return worker;
    worker = new Worker(WORKER_SCRIPT);
    worker.onmessage = handleWorkerMessage;
    worker.onerror = function (event) {
      console.error("Pyodide worker error:", event && event.message ? event.message : event);
    };
    return worker;
  }

  function handleWorkerMessage(event) {
    const msg = event.data || {};
    const { type, id, text, base64, result, error, executionTime, version, content, message: msgMessage, success, path } = msg;

    if (type === "ready") {
      ready = true;
      loading = false;
      initInProgress = false;
      pythonVersion = version;
      const source = msg.source;
      const sourceLabel = source && (source.startsWith('./') || source.startsWith('/'))
        ? 'local cache'
        : 'CDN';
      if (window.AppState) {
        window.AppState.pyodide = window.AppState.pyodide || {};
        window.AppState.pyodide.ready = true;
        window.AppState.pyodide.loading = false;
        window.AppState.pyodide.version = version;
        window.AppState.pyodide.loadError = null;
        window.AppState.pyodide.source = sourceLabel;
      }
      updateStatus("ready", version);
      appendSystemMessage(">>> Python ready (loaded from " + sourceLabel + ")");
      if (initResolve) {
        initResolve();
        initResolve = null;
        initReject = null;
      }
      return;
    }

    // Route per-request messages using the pending request id
    if (id !== undefined && pendingRequests[id]) {
      const req = pendingRequests[id];
      if (type === "stdout") {
        req.buffer.stdout += text;
        if (typeof req.onStdout === "function") req.onStdout(text);
        else window._pyodideHooks.stdout(text);
        return;
      }
      if (type === "stderr") {
        req.buffer.stderr += text;
        if (typeof req.onStderr === "function") req.onStderr(text);
        else window._pyodideHooks.stderr(text);
        return;
      }
      if (type === "image") {
        if (typeof req.onImage === "function") req.onImage(base64);
        else if (typeof window._pyodideHooks.onImage === "function") window._pyodideHooks.onImage(base64);
        return;
      }
      if (type === "result") {
        req.lastResult = result;
        return;
      }
      if (type === "done") {
        req.buffer.executionTime = executionTime;
        req.buffer.result = req.lastResult !== undefined ? req.lastResult : "";
        const out = {
          result: req.buffer.result === undefined || req.buffer.result === null ? "" : String(req.buffer.result),
          stdout: req.buffer.stdout,
          stderr: req.buffer.stderr,
          executionTime: executionTime || 0,
          error: null,
        };
        delete pendingRequests[id];
        req.resolve(out);
        return;
      }
      if (type === "error") {
        if (id === "init") {
          // Worker 自身报错（init 本身失败），设标记并通知 promise
          initFailed = true;
          if (initReject) initReject(new Error(error && error.message ? error.message : "Worker init failed"));
          initResolve = null;
          initReject = null;
          ready = false;
          loading = false;
          initInProgress = false;
          // 不在此处 showErrorInOutput，由 init() 的 .catch 统一处理
          return;
        }
        // Execution-level error
        const buf = req.buffer;
        const out = {
          result: null,
          stdout: buf.stdout,
          stderr: buf.stderr,
          executionTime: executionTime || 0,
          error: error || { type: "Error", message: msgMessage || "Unknown error", original: "" },
        };
        delete pendingRequests[id];
        req.resolve(out); // Resolve with error payload (matching original module)
        return;
      }
      if (type === "file-written") {
        delete pendingRequests[id];
        req.resolve({ path: path });
        return;
      }
      if (type === "file-read") {
        delete pendingRequests[id];
        req.resolve(content);
        return;
      }
      if (type === "install-done") {
        delete pendingRequests[id];
        req.resolve({ success: success, message: msgMessage });
        return;
      }
      if (type === "pong") {
        delete pendingRequests[id];
        req.resolve({ ready: msg.ready });
        return;
      }
    }
  }

  function newRequestId() {
    requestCounter++;
    return "r" + requestCounter;
  }

  function sendToWorker(payload) {
    if (!worker) createWorker();
    worker.postMessage(payload);
  }

  // --------------------------------------------------------------------------
  // Public API - mirrors original PyodideModule exactly
  // --------------------------------------------------------------------------

  async function init(options) {
    // 防重入：已在初始化中则等待本轮完成
    if (initInProgress) {
      return new Promise(function (resolve, reject) {
        initResolve = resolve;
        initReject = reject;
      });
    }
    // 已就绪则直接返回
    if (ready) return;

    initInProgress = true;
    initFailed = false;

    loading = true;
    initAttempts++;
    if (window.AppState) {
      window.AppState.pyodide = window.AppState.pyodide || {};
      window.AppState.pyodide.loading = true;
    }
    updateStatus("loading");
    appendSystemMessage(">>> Loading Python environment (worker)...");

    createWorker();

    return new Promise(function (resolve, reject) {
      initResolve = resolve;
      initReject = reject;
      // Pyodide 首次加载约 15MB，慢网可能需要 30-60 秒
      const timeoutMs = 60000;
      const timeoutId = setTimeout(function () {
        if (!ready && initReject) {
          initFailed = true;
          const r = initReject;
          initResolve = null;
          initReject = null;
          r(new Error("Pyodide worker init timed out (60s)"));
        }
      }, timeoutMs);
      sendToWorker({ type: "init" });
    }).catch(function (err) {
      // 只在未从 worker 处获知失败时才显示错误（防双显）
      if (!initFailed) {
        initFailed = true;
        ready = false;
        loading = false;
        initInProgress = false;
        if (window.AppState) {
          window.AppState.pyodide = window.AppState.pyodide || {};
          window.AppState.pyodide.loading = false;
          window.AppState.pyodide.ready = false;
          window.AppState.pyodide.loadError = err.message || String(err);
        }
        updateStatus("error");
        showErrorInOutput("Python environment failed to load. Please refresh to retry.");
        console.error("Pyodide worker init failed:", err);
      }
      throw err;
    });
  }

  // Run Python code. Guarantees same return shape as original module.
  async function run(code, hooks) {
    if (!ready) {
      if (!loading) {
        // Auto-init if not yet started
        try {
          await init();
        } catch (e) {
          // return error payload for consistency
          return {
            result: null,
            stdout: "",
            stderr: "",
            executionTime: 0,
            error: { type: "LoadError", message: e.message || String(e), original: "" },
          };
        }
      } else {
        // Still loading - wait for ready
        await new Promise(function (resolve) {
          const check = setInterval(function () {
            if (ready) {
              clearInterval(check);
              resolve();
            }
          }, 100);
        });
      }
    }

    const id = newRequestId();
    const onStdout = hooks && typeof hooks.onStdout === "function" ? hooks.onStdout : null;
    const onStderr = hooks && typeof hooks.onStderr === "function" ? hooks.onStderr : null;
    const onImage = hooks && typeof hooks.onImage === "function" ? hooks.onImage : null;

    const req = {
      resolve: null,
      reject: null,
      onStdout: onStdout,
      onStderr: onStderr,
      onImage: onImage,
      buffer: { stdout: "", stderr: "", result: "", executionTime: 0 },
      lastResult: undefined,
    };
    pendingRequests[id] = req;

    sendToWorker({ type: "run", id: id, code: code });

    return new Promise(function (resolve) {
      req.resolve = resolve;
      req.reject = function (err) {
        // Worker-level errors - produce error-shaped result for consistency
        resolve({
          result: null,
          stdout: req.buffer.stdout,
          stderr: req.buffer.stderr,
          executionTime: 0,
          error: { type: "WorkerError", message: err.message || String(err), original: "" },
        });
      };
    });
  }

  function isReady() {
    return ready && (!window.AppState || (window.AppState.pyodide && window.AppState.pyodide.ready));
  }

  // Worker mode: no direct access to the pyodide instance from main thread.
  // Returns null so callers fall back to run() for queries.
  function getPyodide() {
    return null;
  }

  async function writeFile(path, content) {
    if (!ready) await init();
    if (!path || typeof path !== "string") throw new Error("Invalid file path");
    const id = newRequestId();
    const req = { resolve: null, reject: null, buffer: { stdout: "", stderr: "" } };
    pendingRequests[id] = req;
    sendToWorker({ type: "writeFile", id: id, path: path, content: content });
    return new Promise(function (resolve, reject) {
      req.resolve = resolve;
      req.reject = reject;
    });
  }

  async function readFile(path) {
    if (!ready) await init();
    const id = newRequestId();
    const req = { resolve: null, reject: null, buffer: { stdout: "", stderr: "" } };
    pendingRequests[id] = req;
    sendToWorker({ type: "readFile", id: id, path: path });
    return new Promise(function (resolve, reject) {
      req.resolve = resolve;
      req.reject = reject;
    });
  }

  // Install a package via the worker (loadPackage → micropip fallback)
  async function installPackage(name) {
    if (!name) return { success: false, message: "No package name" };
    if (!ready) await init();
    const id = newRequestId();
    const req = { resolve: null, reject: null, buffer: { stdout: "", stderr: "" } };
    pendingRequests[id] = req;
    sendToWorker({ type: "install", id: id, name: name });
    return new Promise(function (resolve, reject) {
      req.resolve = resolve;
      req.reject = reject;
    });
  }

  function setupRunButtonHandler() {
    const runBtn = document.querySelector("#run-btn");
    if (!runBtn) return;
    runBtn.addEventListener("click", function (event) {
      if (runBtn.disabled) {
        event.preventDefault();
        event.stopPropagation();
        appendSystemMessage("Python environment is not ready yet. Please wait...", "warning");
      }
    });
  }

  function destroy() {
    if (worker) {
      try { worker.terminate(); } catch (_) { /* noop */ }
    }
    worker = null;
    ready = false;
    loading = false;
    initInProgress = false;
    initFailed = false;
    pythonVersion = null;
    pendingRequests = Object.create(null);
    initAttempts = 0;
    if (window.AppState) {
      window.AppState.pyodide = window.AppState.pyodide || {};
      window.AppState.pyodide.ready = false;
      window.AppState.pyodide.loading = false;
      window.AppState.pyodide.version = null;
      window.AppState.pyodide.loadError = null;
    }
    window._pyodideHooks = {
      stdout: function () {},
      stderr: function () {},
      onImage: function () {},
    };
    updateStatus("error");
    console.log("Pyodide bridge destroyed");
  }

  const PyodideModule = {
    init: init,
    run: run,
    isReady: isReady,
    getPyodide: getPyodide,
    writeFile: writeFile,
    readFile: readFile,
    installPackage: installPackage,
    setupRunButtonHandler: setupRunButtonHandler,
    destroy: destroy,
  };

  window.PyodideModule = PyodideModule;
})();
