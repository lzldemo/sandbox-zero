// Sandbox Zero - Pyodide Web Worker
// Runs Python code off the main thread so the UI stays responsive.

"use strict";

let pyodide = null;
let currentRunId = null;
let isReady = false;
let finalIndexURL = null;

const CDN_URL = 'https://cdn.jsdelivr.net/pyodide/v0.25.0/full/';
const LOCAL_URL = './public/pyodide/';

// ----------------------------------------------------------------------------
// Try loading from local, fall back to CDN
// ----------------------------------------------------------------------------
async function loadPyodideWithFallback() {
  const isLocalhost = self.location.hostname === 'localhost' ||
                      self.location.hostname === '127.0.0.1';

  if (isLocalhost) {
    try {
      const result = await tryLoadPyodide(LOCAL_URL);
      if (result) {
        finalIndexURL = LOCAL_URL;
        console.log('Pyodide loaded from local cache');
        return result;
      }
    } catch (e) {
      console.warn('Local Pyodide not available, falling back to CDN');
    }
  }

  console.log('Loading Pyodide from CDN...');
  finalIndexURL = CDN_URL;
  return await tryLoadPyodide(CDN_URL);
}

function tryLoadPyodide(indexURL) {
  return new Promise(function (resolve, reject) {
    try {
      const scriptUrl = indexURL.endsWith('/') ? indexURL + 'pyodide.js' : indexURL + '/pyodide.js';
      importScripts(scriptUrl);
      loadPyodide({ indexURL: indexURL }).then(resolve).catch(reject);
    } catch (e) {
      reject(e);
    }
  });
}

// ----------------------------------------------------------------------------
// Load Pyodide and set up runtime hooks
// ----------------------------------------------------------------------------
async function initPyodide() {
  if (pyodide) return;

  pyodide = await loadPyodideWithFallback();

  // stdout/stderr batched mode
  pyodide.setStdout({
    batched: function (text) {
      if (currentRunId !== null) {
        self.postMessage({ type: "stdout", id: currentRunId, text: text });
      }
    },
  });
  pyodide.setStderr({
    batched: function (text) {
      if (currentRunId !== null) {
        self.postMessage({ type: "stderr", id: currentRunId, text: text });
      }
    },
  });

  await setupMatplotlib();

  isReady = true;
  const version = pyodide.pyversion || (await pyodide.runPythonAsync(
    "import sys; '.'.join(str(x) for x in sys.version_info[:3])",
  ));
  self.postMessage({ type: "ready", version: String(version), source: finalIndexURL });
}

// ----------------------------------------------------------------------------
// Matplotlib hook: capture charts as PNG base64 and send them to main thread
// ----------------------------------------------------------------------------
async function setupMatplotlib() {
  try {
    await pyodide.loadPackage("matplotlib");
  } catch (err) {
    console.warn("Matplotlib load failed in worker:", err);
    return;
  }

  try {
    await pyodide.loadPackage("micropip");
    await pyodide.runPythonAsync(`
import micropip
await micropip.install('seaborn')
`);
  } catch (err) {
    console.warn("Seaborn not available in worker (non-critical):", err && err.message ? err.message : err);
  }

  // In the worker, we use _workerHooks (a global on worker self) for onImage
  // We define it on self before running the hook, and the Python code
  // uses `from js import _workerHooks` to access it.
  self._workerHooks = {
    onImage: function (base64) {
      if (currentRunId !== null) {
        self.postMessage({ type: "image", id: currentRunId, base64: base64 });
      }
    },
  };

  const MATPLOTLIB_HOOK = `
import matplotlib
matplotlib.use('agg')
import matplotlib.pyplot as plt
import base64
import io

def _sandbox_show(*args, **kwargs):
    try:
        fig = plt.gcf()
        if not fig.get_axes() and not fig.images:
            plt.close('all')
            return
        dpi = fig.get_dpi()
        buf = io.BytesIO()
        plt.savefig(buf, format='png', dpi=dpi, bbox_inches='tight')
        buf.seek(0)
        img_base64 = base64.b64encode(buf.read()).decode('utf-8')
        buf.close()
        plt.close('all')
        from js import _workerHooks
        _workerHooks.onImage(img_base64)
    except Exception as e:
        import sys
        print(f"Chart rendering failed: {e}", file=sys.stderr)
        plt.close('all')

plt.show = _sandbox_show
`;
  try {
    await pyodide.runPythonAsync(MATPLOTLIB_HOOK);
  } catch (err) {
    console.warn("Matplotlib hook failed in worker:", err);
  }
}

// ----------------------------------------------------------------------------
// Error helpers
// ----------------------------------------------------------------------------
function extractPythonErrorType(msg) {
  const lines = msg.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const match = line.match(/^(\w+Error|\w+Exception):/);
    if (match) return match[1];
  }
  return "Error";
}

function makeErrorFriendly(error) {
  const msg = error.message || String(error);
  const patterns = [
    {
      regex: /NameError: name '(\w+)' is not defined/,
      friendly: function (m) {
        return 'Variable "' + m[1] + '" is not defined. Did you forget to declare it or is there a typo?';
      },
    },
    { regex: /SyntaxError: (.+)/, friendly: function (m) { return "Syntax error: " + m[1]; } },
    {
      regex: /ModuleNotFoundError: No module named '(\w+)'/,
      friendly: function (m) {
        return 'Module "' + m[1] + '" not found. Try installing it first.';
      },
    },
  ];
  for (let i = 0; i < patterns.length; i++) {
    const match = msg.match(patterns[i].regex);
    if (match) return patterns[i].friendly(match);
  }
  return msg.replace(/File ".*?", line/g, "Line").replace(/, in .*$/g, "");
}

// ----------------------------------------------------------------------------
// Main message handler
// ----------------------------------------------------------------------------
self.onmessage = async function (e) {
  const data = e.data || {};
  const { type, id, code, name, path, content } = data;

  switch (type) {
    case "init": {
      try {
        await initPyodide();
      } catch (err) {
        console.error("Worker init failed:", err);
        self.postMessage({
          type: "error",
          id: "init",
          error: { type: "LoadError", message: err.message || String(err), original: "" },
        });
      }
      break;
    }

    case "run": {
      currentRunId = id;
      const startTime = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      try {
        const raw = await pyodide.runPythonAsync(code);
        const result = raw === undefined || raw === null ? "" : String(raw);
        const endTime = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        self.postMessage({ type: "result", id: id, result: result });
        self.postMessage({ type: "done", id: id, executionTime: Math.round(endTime - startTime) });
      } catch (err) {
        const endTime = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        const rawMessage = err.message || String(err);
        const errorType = extractPythonErrorType(rawMessage);
        const friendlyMsg = makeErrorFriendly(err);
        const original = rawMessage.split("\n").slice(0, 3).join("\n");
        self.postMessage({
          type: "error",
          id: id,
          error: { type: errorType, message: friendlyMsg, original: original },
        });
        self.postMessage({ type: "done", id: id, executionTime: Math.round(endTime - startTime) });
      }
      currentRunId = null;
      break;
    }

    case "writeFile": {
      try {
        if (!pyodide.FS) throw new Error("Pyodide FS unavailable");
        const lastSlash = path.lastIndexOf("/");
        if (lastSlash > 0) {
          try { pyodide.FS.mkdirTree(path.substring(0, lastSlash)); } catch (_) { /* exists */ }
        }
        pyodide.FS.writeFile(path, content, { encoding: "utf8" });
        self.postMessage({ type: "file-written", id: id, path: path });
      } catch (err) {
        self.postMessage({ type: "error", id: id, error: { type: "FSWriteError", message: err.message || String(err) } });
      }
      break;
    }

    case "readFile": {
      try {
        if (!pyodide.FS) throw new Error("Pyodide FS unavailable");
        const raw = pyodide.FS.readFile(path, { encoding: "utf8" });
        self.postMessage({ type: "file-read", id: id, path: path, content: String(raw) });
      } catch (err) {
        self.postMessage({ type: "error", id: id, error: { type: "FSReadError", message: err.message || String(err) } });
      }
      break;
    }

    case "install": {
      try {
        await pyodide.loadPackage(name);
        self.postMessage({ type: "install-done", id: id, success: true, message: name + " installed" });
      } catch (err) {
        try {
          await pyodide.loadPackage("micropip");
          await pyodide.runPythonAsync(
            "import micropip\nawait micropip.install('" + name.replace(/'/g, "") + "')\n",
          );
          self.postMessage({ type: "install-done", id: id, success: true, message: name + " installed" });
        } catch (e2) {
          self.postMessage({
            type: "error",
            id: id,
            error: { type: "InstallError", message: "Failed to install " + name, original: e2.message || String(e2) },
          });
        }
      }
      break;
    }

    case "ping": {
      self.postMessage({ type: "pong", id: id, ready: isReady });
      break;
    }

    default: {
      console.warn("Unknown worker message type:", type);
    }
  }
};

self.onerror = function (err) {
  console.error("Worker error:", err);
  self.postMessage({
    type: "error",
    id: "worker",
    error: { type: "WorkerError", message: err.message || String(err), original: "" },
  });
};
