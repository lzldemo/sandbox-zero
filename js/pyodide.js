// Sandbox Zero - Pyodide Integration Module
"use strict";

// Pyodide hooks for stdout/stderr capture
window._pyodideHooks = {
  stdout: function (s) {
    /* default noop */
  },
  stderr: function (s) {
    /* default noop */
  },
};

// Make error messages more user-friendly
function makeErrorFriendly(error) {
  const msg = error.message || String(error);

  // Match common Python error patterns
  const patterns = [
    {
      regex: /NameError: name '(\w+)' is not defined/,
      friendly: function (m) {
        return (
          'Variable "' +
          m[1] +
          '" is not defined. Did you forget to declare it or is there a typo?'
        );
      },
    },
    {
      regex: /SyntaxError: (.+)/,
      friendly: function (m) {
        return "Syntax error: " + m[1];
      },
    },
    {
      regex: /ModuleNotFoundError: No module named '(\w+)'/,
      friendly: function (m) {
        return (
          'Module "' +
          m[1] +
          '" not found. Please use micropip.install("' +
          m[1] +
          '") to install it first.'
        );
      },
    },
  ];

  for (let i = 0; i < patterns.length; i++) {
    const match = msg.match(patterns[i].regex);
    if (match) {
      return patterns[i].friendly(match);
    }
  }

  // Default: clean up path information
  return msg.replace(/File ".*?", line/g, "Line").replace(/, in .*$/g, "");
}

// Extract Python error type from error message
function extractPythonErrorType(msg) {
  // Pyodide wraps Python exceptions with "PythonError: Traceback..."
  // Extract the actual Python exception type from the traceback
  const lines = msg.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    // Match lines like "NameError: ..." or "Exception: ..."
    const match = line.match(/^(\w+Error|\w+Exception):/);
    if (match) {
      return match[1];
    }
  }
  return "Error";
}

// Extract first N lines of traceback for debugging
function extractTracebackLines(msg, maxLines) {
  const lines = msg.split("\n");
  return lines.slice(0, maxLines).join("\n");
}

const PyodideModule = (function () {
  let pyodideInstance = null;
  let initAttempts = 0;
  let stdoutBuffer = "";
  let stderrBuffer = "";

  // Update Python status indicator in the UI
  function updateStatus(state, detail) {
    const dot = document.querySelector("#python-status-dot");
    const text = document.querySelector("#python-status");
    const runBtn = document.querySelector("#run-btn");

    if (!dot || !text) {
      return;
    }

    dot.classList.remove("status-loading", "status-ready", "status-error");
    dot.style.background = "";
    dot.style.boxShadow = "";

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
        // Format version for display (e.g., "0.25.0" -> "3.11.x")
        const versionStr = detail
          ? "Python " + detail.split(".").slice(0, 2).join(".") + ".x"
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

  // Append system message to output panel using OutputModule
  function appendLoadingMessage(message) {
    const OutputModule = window.OutputModule;
    if (OutputModule && typeof OutputModule.writeSystem === "function") {
      OutputModule.writeSystem(message, "info");
    }
  }

  // Append ready message to output panel using OutputModule
  function appendReadyMessage(message) {
    const OutputModule = window.OutputModule;
    if (OutputModule && typeof OutputModule.writeSystem === "function") {
      OutputModule.writeSystem(message, "info");
    }
  }

  // Show temporary warning message in output panel
  let warningTimer = null;
  function showWarning(message, duration) {
    const OutputModule = window.OutputModule;
    if (OutputModule && typeof OutputModule.writeSystem === "function") {
      OutputModule.writeSystem(message, "warning");
    }
    if (warningTimer) {
      clearTimeout(warningTimer);
      warningTimer = null;
    }
    warningTimer = setTimeout(function () {
      warningTimer = null;
    }, duration || 3000);
  }

  // Setup matplotlib to render charts as images in output panel
  async function setupMatplotlib() {
    // 1. Load matplotlib (official prebuilt, required)
    try {
      await pyodideInstance.loadPackage("matplotlib");
      console.log("Matplotlib loaded");
    } catch (err) {
      console.warn("Matplotlib load failed:", err);
      return;
    }

    // 2. Try seaborn (PyPI via micropip, optional)
    try {
      await pyodideInstance.loadPackage("micropip");
      await pyodideInstance.runPythonAsync(`
import micropip
await micropip.install('seaborn')
`);
      console.log("Seaborn loaded");
    } catch (err) {
      console.warn("Seaborn not available (non-critical):", err.message || err);
    }

    // 3. Execute matplotlib hook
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
        from js import _pyodideHooks
        _pyodideHooks.onImage(img_base64)
    except Exception as e:
        import sys
        print(f"Chart rendering failed: {e}", file=sys.stderr)
        plt.close('all')

plt.show = _sandbox_show
`;
    try {
      await pyodideInstance.runPythonAsync(MATPLOTLIB_HOOK);
      console.log("Matplotlib setup complete");
    } catch (err) {
      console.warn("Matplotlib hook failed:", err);
    }
  }

  // Setup stdout/stderr redirection in Python
  async function setupRedirects() {
    const redirectCode = [
      "import sys",
      "from io import StringIO",
      "",
      "class _StdoutRedirect(StringIO):",
      "    def write(self, s):",
      "        super().write(s)",
      "        import js",
      "        js._pyodideHooks.stdout(s)",
      "",
      "class _StderrRedirect(StringIO):",
      "    def write(self, s):",
      "        super().write(s)",
      "        import js",
      "        js._pyodideHooks.stderr(s)",
      "",
      "sys.stdout = _StdoutRedirect()",
      "sys.stderr = _StderrRedirect()",
    ].join("\n");

    await pyodideInstance.runPythonAsync(redirectCode);
  }

  // Load Pyodide script from CDN if not already loaded
  function loadPyodideScript() {
    return new Promise(function (resolve, reject) {
      if (typeof window.loadPyodide !== "undefined") {
        resolve();
        return;
      }

      const script = document.createElement("script");
      const src = window.location.hostname === "localhost"
          ? "./public/pyodide/pyodide.js"
          : "https://cdn.jsdelivr.net/pyodide/v0.25.0/full/pyodide.js";
      script.src = src;
      script.onload = function () {
        resolve();
      };
      script.onerror = function () {
        reject(new Error("Failed to load Pyodide script"));
      };
      document.head.appendChild(script);
    });
  }

  // Show error message in output panel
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

  // Default editor content to detect first run
  const defaultContent = [
    "# Welcome to Sandbox Zero",
    "# Write your Python code below and press Ctrl+Enter to run",
    "",
    'print("Hello, Sandbox Zero!")',
  ].join("\n");

  // Check if editor content is the default
  function isDefaultEditorContent() {
    const EditorModule = window.EditorModule;
    if (!EditorModule || typeof EditorModule.getContent !== "function") {
      return false;
    }
    const content = EditorModule.getContent();
    return content.trim() === defaultContent.trim();
  }

  // Initialize Pyodide
  async function init(options) {
    if (pyodideInstance) {
      return; // Already initialized, idempotent
    }

    initAttempts++;
    window.AppState.pyodide.loading = true;
    updateStatus("loading");

    // Show loading message in output panel
    appendLoadingMessage(">>> Loading Python environment...");

    try {
      // Step 1: Load Pyodide script
      await loadPyodideScript();
      const indexURL =
        window.location.hostname === "localhost"
          ? "./public/pyodide/"
          : "https://cdn.jsdelivr.net/pyodide/v0.25.0/full/";

      // Step 2: Initialize Pyodide
      pyodideInstance = await window.loadPyodide({ indexURL });

      // Step 3: Setup stdout/stderr redirects
      await setupRedirects();

      // Step 3b: Setup matplotlib chart rendering
      await setupMatplotlib();

      // Step 3c: Resolve Python version - pyversion may be undefined,
      // fall back to querying sys.version_info from Python itself
      let pythonVersion = pyodideInstance.pyversion;
      if (!pythonVersion) {
        try {
          const versionInfo = await pyodideInstance.runPythonAsync(
            "import sys; '.'.join(str(x) for x in sys.version_info[:3])",
          );
          pythonVersion = versionInfo || "3.11.3";
        } catch (versionErr) {
          console.warn("Failed to query Python version, using default:", versionErr);
          pythonVersion = "3.11.3";
        }
      }

      // Log both versions for debugging
      console.log("Pyodide version:", pyodideInstance.version);
      console.log("Python version:", pythonVersion);

      // Step 5: Update state
      window.AppState.pyodide.ready = true;
      window.AppState.pyodide.loading = false;
      window.AppState.pyodide.version = pythonVersion;
      window.AppState.pyodide.loadError = null;

      // Step 6: Update UI - use Python version
      updateStatus("ready", pythonVersion);

      // Step 7: Show ready message in output panel
      const versionParts = String(pythonVersion).split(".");
      const versionDisplay =
        (versionParts.length >= 2 ? versionParts[0] + "." + versionParts[1] : "3.11") + ".x";
      appendReadyMessage(">>> Python " + versionDisplay + " ready.");

      // Step 8: Auto-run default code on first load
      if (isDefaultEditorContent()) {
        // Small delay to ensure UI is ready
        setTimeout(function () {
          window.dispatchEvent(new CustomEvent("sandbox:run"));
        }, 100);
      }
    } catch (err) {
      // Retry once on failure
      if (initAttempts < 2) {
        console.warn(
          "Pyodide load attempt " + initAttempts + " failed, retrying...",
        );
        pyodideInstance = null;
        await init(options);
        return;
      }

      // Failed after retry - all steps failed
      const errorMessage =
        "Python environment failed to load. Please check your network connection and refresh the page to retry.";
      window.AppState.pyodide.loading = false;
      window.AppState.pyodide.ready = false;
      window.AppState.pyodide.loadError = err.message || String(err);
      updateStatus("error");
      showErrorInOutput(errorMessage);
      console.error(
        "Pyodide failed to load after " + initAttempts + " attempts:",
        err,
      );
    }
  }

  // Run Python code
  async function run(code, hooks) {
    // Assert pyodideInstance exists (init() ensures this)
    if (!pyodideInstance) {
      throw new Error("Pyodide is not initialized");
    }

    // Clear buffers
    stdoutBuffer = "";
    stderrBuffer = "";

    // Setup hooks
    const stdoutHook =
      hooks && typeof hooks.onStdout === "function"
        ? hooks.onStdout
        : function (s) {
            stdoutBuffer += s;
          };
    const stderrHook =
      hooks && typeof hooks.onStderr === "function"
        ? hooks.onStderr
        : function (s) {
            stderrBuffer += s;
          };

    window._pyodideHooks.stdout = stdoutHook;
    window._pyodideHooks.stderr = stderrHook;

    const startTime = performance.now();

    try {
      // Pyodide's runPythonAsync will reject on Python exceptions (NameError, etc.)
      const result = await pyodideInstance.runPythonAsync(code);
      const endTime = performance.now();

      return {
        result: result === undefined || result === null ? "" : String(result),
        stdout: stdoutBuffer,
        stderr: stderrBuffer,
        executionTime: Math.round(endTime - startTime),
        error: null,
      };
    } catch (err) {
      // This catches Python execution errors (NameError, SyntaxError, etc.)
      const endTime = performance.now();
      const rawMessage = err.message || String(err);
      const errorType = extractPythonErrorType(rawMessage);
      const friendlyMsg = makeErrorFriendly(err);
      const originalTraceback = extractTracebackLines(rawMessage, 3);

      return {
        result: null,
        stdout: stdoutBuffer,
        stderr: stderrBuffer,
        executionTime: Math.round(endTime - startTime),
        error: {
          type: errorType,
          message: friendlyMsg,
          original: originalTraceback,
        },
      };
    }
  }

  // Check if Pyodide is ready
  function isReady() {
    return !!pyodideInstance && window.AppState.pyodide.ready;
  }

  // Write a file into Pyodide's virtual file system (VFS)
  async function writeFile(path, content) {
    if (!pyodideInstance) {
      throw new Error("Pyodide not ready");
    }
    if (!path || typeof path !== "string") {
      throw new Error("Invalid file path");
    }
    const FS = pyodideInstance.FS;
    if (!FS) {
      throw new Error("Pyodide FS interface unavailable");
    }

    // Ensure parent directory exists
    const lastSlash = path.lastIndexOf("/");
    if (lastSlash > 0) {
      const dir = path.substring(0, lastSlash);
      try {
        FS.mkdirTree(dir);
      } catch (dirErr) {
        // Directory already exists or cannot be created - ignore if exists
        if (dirErr && typeof dirErr.message === "string" &&
            dirErr.message.indexOf("exists") === -1 &&
            dirErr.message.indexOf("EEXIST") === -1) {
          console.warn("Could not create directory " + dir + ":", dirErr);
        }
      }
    }

    const data = content;
    FS.writeFile(path, data, { encoding: "utf8" });
  }

  // Read a file from Pyodide's virtual file system (VFS)
  async function readFile(path) {
    if (!pyodideInstance) {
      throw new Error("Pyodide not ready");
    }
    const FS = pyodideInstance.FS;
    if (!FS) {
      throw new Error("Pyodide FS interface unavailable");
    }
    const data = FS.readFile(path, { encoding: "utf8" });
    return String(data);
  }

  // Setup click handler for disabled run button warning
  function setupRunButtonHandler() {
    const runBtn = document.querySelector("#run-btn");
    if (!runBtn) {
      return;
    }

    runBtn.addEventListener("click", function (event) {
      // Only show warning if button is disabled
      if (runBtn.disabled) {
        event.preventDefault();
        event.stopPropagation();
        showWarning(
          "Python environment is not ready yet. Please wait for loading to complete.",
          3000,
        );
      }
    });
  }

  // Cleanup function
  function destroy() {
    pyodideInstance = null;
    initAttempts = 0;
    window.AppState.pyodide.ready = false;
    window.AppState.pyodide.loading = false;
    window.AppState.pyodide.version = null;
    window.AppState.pyodide.loadError = null;
    if (warningTimer) {
      clearTimeout(warningTimer);
      warningTimer = null;
    }
    window._pyodideHooks.stdout = function () {};
    window._pyodideHooks.stderr = function () {};
    updateStatus("error");
    console.log("Pyodide module destroyed");
  }

  function getPyodide() {
    return pyodideInstance;
  }

  return {
    init: init,
    run: run,
    isReady: isReady,
    getPyodide: getPyodide,
    writeFile: writeFile,
    readFile: readFile,
    setupRunButtonHandler: setupRunButtonHandler,
    destroy: destroy,
  };
})();

window.PyodideModule = PyodideModule;
