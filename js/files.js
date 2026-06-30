// Sandbox Zero - File Upload Module
(function () {
  "use strict";

  let container = null;
  let dropZone = null;
  let fileListContainer = null;

  const SUPPORTED_TYPES = [
    "csv",
    "json",
    "txt",
    "py",
    "tsv",
    "yaml",
    "yml",
    "toml",
  ];
  const LARGE_FILE_THRESHOLD = 10 * 1024 * 1024; // 10 MB

  // Helper: format file size to human readable string
  function formatSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    if (bytes < 1024 * 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    }
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  }

  // Helper: get OutputModule safely
  function getOutputModule() {
    return window.OutputModule;
  }

  // Helper: get PyodideModule safely
  function getPyodideModule() {
    return window.PyodideModule;
  }

  // Helper: get AppState safely
  function getAppState() {
    return window.AppState;
  }

  // Write to output with fallback
  function writeOutput(text, level) {
    const om = getOutputModule();
    if (om && typeof om.writeSystem === "function") {
      om.writeSystem(text, level || "info");
    } else {
      console.log("[File]", text);
    }
  }

  // Create the drag-and-drop upload area
  function createDropZone() {
    const zone = document.createElement("div");
    zone.className = "drop-zone";
    zone.textContent = "Drop CSV/JSON files here or click to upload";

    // Prevent default drag behaviors
    const dragEvents = ["dragenter", "dragover", "dragleave", "drop"];
    dragEvents.forEach(function (eventName) {
      zone.addEventListener(eventName, function (e) {
        e.preventDefault();
        e.stopPropagation();
      });
    });

    // Highlight on drag enter / dragover
    zone.addEventListener("dragenter", function () {
      zone.classList.add("drop-zone-active");
    });
    zone.addEventListener("dragover", function () {
      zone.classList.add("drop-zone-active");
    });
    zone.addEventListener("dragleave", function () {
      zone.classList.remove("drop-zone-active");
    });

    // Handle file drop
    zone.addEventListener("drop", function (e) {
      zone.classList.remove("drop-zone-active");
      if (e.dataTransfer && e.dataTransfer.files) {
        handleFiles(e.dataTransfer.files);
      }
    });

    // Click to open file picker
    zone.addEventListener("click", function () {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.accept = ".csv,.json,.txt,.py,.tsv,.yaml,.yml,.toml";
      input.addEventListener("change", function (ev) {
        if (ev.target && ev.target.files) {
          handleFiles(ev.target.files);
        }
      });
      input.click();
    });

    return zone;
  }

  // Create the file list container
  function createFileListContainer() {
    const wrapper = document.createElement("div");
    wrapper.className = "file-list-wrapper";

    const header = document.createElement("div");
    header.className = "file-list-header";

    const title = document.createElement("span");
    title.className = "file-list-title";
    title.textContent = "Uploaded Files";

    const count = document.createElement("span");
    count.className = "file-list-count";
    count.textContent = "(0)";
    count.dataset.role = "file-list-count";

    const actions = document.createElement("div");
    actions.className = "file-list-actions";

    const clearBtn = document.createElement("button");
    clearBtn.className = "file-clear-all-btn";
    clearBtn.title = "Remove all files from the list (files remain in VFS)";
    clearBtn.textContent = "Clear";
    clearBtn.addEventListener("click", function () {
      clearAll();
    });

    actions.appendChild(clearBtn);

    header.appendChild(title);
    header.appendChild(count);
    header.appendChild(actions);

    const list = document.createElement("div");
    list.className = "file-list";
    list.dataset.role = "file-list";

    wrapper.appendChild(header);
    wrapper.appendChild(list);

    return wrapper;
  }

  // Process the dropped / selected files
  async function handleFiles(fileList) {
    if (!fileList || fileList.length === 0) {
      return;
    }
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const ext = file.name.split(".").pop().toLowerCase();
      if (SUPPORTED_TYPES.indexOf(ext) === -1) {
        writeOutput(
          "Unsupported file type: ." + ext + " (" + file.name + ")",
          "warning",
        );
        continue;
      }
      // Warn on large files, but do not block
      if (file.size > LARGE_FILE_THRESHOLD) {
        writeOutput(
          "Large file detected: " + file.name + " (" + formatSize(file.size) +
            "). This may take a while to process.",
          "warning",
        );
      }
      await uploadFile(file);
    }
  }

  // Read a single file and write it to Pyodide VFS
  async function uploadFile(file) {
    const PyodideModule = getPyodideModule();
    const AppState = getAppState();

    if (!PyodideModule || !PyodideModule.isReady || !PyodideModule.isReady()) {
      writeOutput("Python is not ready, cannot upload: " + file.name, "warning");
      return;
    }

    try {
      const content = await file.text();
      const path = "/home/pyodide/" + file.name;

      // Write file via Pyodide
      if (typeof PyodideModule.writeFile !== "function") {
        throw new Error("PyodideModule.writeFile is not available");
      }
      await PyodideModule.writeFile(path, content);

      const ext = file.name.split(".").pop().toLowerCase();
      const newItem = {
        id: Date.now().toString() + "-" + Math.random().toString(36).slice(2, 8),
        name: file.name,
        path: path,
        size: file.size,
        type: ext,
        uploadedAt: new Date().toISOString(),
      };

      // Check for filename collision
      let replaced = false;
      if (AppState && AppState.files && Array.isArray(AppState.files.items)) {
        const existingIndex = AppState.files.items.findIndex(function (item) {
          return item.name === file.name;
        });
        if (existingIndex >= 0) {
          AppState.files.items[existingIndex] = newItem;
          replaced = true;
        } else {
          AppState.files.items.push(newItem);
        }
      }

      renderFileList();
      if (replaced) {
        writeOutput(
          "Replaced: " + file.name + " (" + formatSize(file.size) + ")",
          "info",
        );
      } else {
        writeOutput(
          "Uploaded: " + file.name + " (" + formatSize(file.size) + ")",
          "info",
        );
      }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      writeOutput("Failed to upload " + file.name + ": " + msg, "warning");
      console.error("File upload failed:", file.name, err);
    }
  }

  // Delete a single file by id (removes from list UI only; VFS file stays)
  function deleteFile(id) {
    const AppState = getAppState();
    if (!AppState || !AppState.files || !Array.isArray(AppState.files.items)) {
      return;
    }
    const index = AppState.files.items.findIndex(function (item) {
      return item.id === id;
    });
    if (index === -1) {
      return;
    }
    const removed = AppState.files.items.splice(index, 1)[0];
    renderFileList();
    writeOutput("Removed from list: " + removed.name, "info");
  }

  // Clear all files from the list
  function clearAll() {
    const AppState = getAppState();
    if (!AppState || !AppState.files) {
      return;
    }
    const count = Array.isArray(AppState.files.items)
      ? AppState.files.items.length
      : 0;
    AppState.files.items = [];
    renderFileList();
    if (count > 0) {
      writeOutput("Cleared " + count + " file entries from the list.", "info");
    }
  }

  // Get all uploaded file entries
  function getFiles() {
    const AppState = getAppState();
    if (!AppState || !AppState.files) {
      return [];
    }
    return Array.isArray(AppState.files.items) ? AppState.files.items : [];
  }

  // Render the uploaded files list in the sidebar
  function renderFileList() {
    if (!fileListContainer) return;
    const listEl = fileListContainer.querySelector('[data-role="file-list"]');
    const countEl = fileListContainer.querySelector(
      '[data-role="file-list-count"]',
    );

    const items = getFiles();
    if (countEl) {
      countEl.textContent = "(" + items.length + ")";
    }
    if (!listEl) return;

    // Clear existing children
    while (listEl.firstChild) {
      listEl.removeChild(listEl.firstChild);
    }

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "file-list-empty";
      empty.style.cssText = "padding: 20px 10px; text-align: center;";
      empty.innerHTML =
        '<div style="color: var(--text-secondary); font-size: 13px;">No files yet</div>' +
        '<div style="color: var(--text-secondary); font-size: 12px; margin-top: 4px;">Drop CSV or JSON</div>' +
        '<div style="color: var(--text-secondary); font-size: 12px;">files here</div>';
      listEl.appendChild(empty);
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const row = document.createElement("div");
      row.className = "file-item";
      row.dataset.id = item.id;

      const icon = document.createElement("span");
      icon.className = "file-icon";
      icon.textContent = fileTypeIcon(item.type);

      const main = document.createElement("div");
      main.className = "file-main";

      const nameEl = document.createElement("div");
      nameEl.className = "file-name";
      nameEl.textContent = item.name;

      const metaEl = document.createElement("div");
      metaEl.className = "file-meta";
      metaEl.textContent = item.type.toUpperCase() + " · " + formatSize(item.size);

      main.appendChild(nameEl);
      main.appendChild(metaEl);

      const actions = document.createElement("div");
      actions.className = "file-actions";

      // Preview button (only for csv files)
      if (item.type === "csv" || item.type === "tsv") {
        const previewBtn = document.createElement("button");
        previewBtn.className = "file-preview-btn";
        previewBtn.title = "Preview (first 10 rows)";
        previewBtn.textContent = "Preview";
        previewBtn.addEventListener("click", function () {
          previewCSV(item.path);
        });
        actions.appendChild(previewBtn);
      }

      // Delete button (removes from list UI)
      const delBtn = document.createElement("button");
      delBtn.className = "file-delete-btn";
      delBtn.title = "Remove from list";
      delBtn.textContent = "Del";
      delBtn.addEventListener("click", function () {
        deleteFile(item.id);
      });
      actions.appendChild(delBtn);

      row.appendChild(icon);
      row.appendChild(main);
      row.appendChild(actions);
      listEl.appendChild(row);
    }
  }

  // Map file extension to a short icon string
  function fileTypeIcon(ext) {
    if (ext === "csv" || ext === "tsv") return "csv";
    if (ext === "json") return "json";
    if (ext === "py") return "py";
    if (ext === "yaml" || ext === "yml") return "yaml";
    if (ext === "toml") return "toml";
    if (ext === "txt") return "txt";
    return "file";
  }

  // Preview a CSV file by running Python code in Pyodide
  async function previewCSV(path) {
    const PyodideModule = getPyodideModule();
    if (!PyodideModule || !PyodideModule.isReady || !PyodideModule.isReady()) {
      writeOutput("Python is not ready, cannot preview: " + path, "warning");
      return;
    }

    // CSV preview using Python csv module
    const code = [
      "import csv, io, json",
      "def _preview(path, max_rows=10):",
      "    try:",
      "        with open(path, 'r', newline='', encoding='utf-8') as f:",
      "            reader = csv.reader(f)",
      "            headers = next(reader, None)",
      "            rows = []",
      "            for i, row in enumerate(reader):",
      "                if i >= max_rows:",
      "                    break",
      "                rows.append(row)",
      "        result = {'headers': headers, 'rows': rows}",
      "    except Exception as e:",
      "        result = {'error': str(e)}",
      "    return json.dumps(result, ensure_ascii=False)",
      "_preview(" + JSON.stringify(path) + ", 10)",
    ].join("\n");

    const result = await PyodideModule.run(code);

    if (!result) {
      writeOutput("Preview returned no data: " + path, "warning");
      return;
    }
    if (result.error) {
      writeOutput(
        "Preview failed: " + result.error.message,
        "warning",
      );
      return;
    }

    // result.result is a JSON string from Python
    try {
      const data = JSON.parse(result.result);
      renderCSVPreview(path, data);
    } catch (parseErr) {
      writeOutput("Could not parse CSV preview data.", "warning");
      console.error("CSV preview parse error:", parseErr);
    }
  }

  // Render the CSV preview to the output panel
  function renderCSVPreview(path, data) {
    const OutputModule = getOutputModule();
    if (!OutputModule || typeof OutputModule.writeSystem !== "function") {
      console.log("[CSV preview]", path, data);
      return;
    }

    OutputModule.writeSystem("Preview: " + path, "info");

    if (data && data.error) {
      OutputModule.writeSystem("Error reading file: " + data.error, "warning");
      return;
    }

    if (!data || !data.headers || !Array.isArray(data.headers)) {
      OutputModule.writeSystem("File appears to be empty or invalid.", "warning");
      return;
    }

    // Render a simple text table
    const rows = data.rows || [];
    const columns = data.headers;

    // Calculate column widths for pretty formatting
    const widths = columns.map(function (h, idx) {
      let max = String(h).length;
      for (let r = 0; r < rows.length; r++) {
        const cell = rows[r] && rows[r][idx] ? rows[r][idx] : "";
        if (String(cell).length > max) max = String(cell).length;
      }
      return max + 2;
    });

    const lines = [];
    const headerRow = columns
      .map(function (h, idx) {
        return padRight(String(h), widths[idx]);
      })
      .join(" | ");
    const separatorRow = columns
      .map(function (_, idx) {
        return repeat("-", widths[idx]);
      })
      .join("-+-");
    lines.push(headerRow);
    lines.push(separatorRow);
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const rowStr = columns
        .map(function (_, idx) {
          const cell = row && row[idx] ? row[idx] : "";
          return padRight(String(cell), widths[idx]);
        })
        .join(" | ");
      lines.push(rowStr);
    }
    if (rows.length === 0) {
      lines.push("(no data rows)");
    }

    const tableText = lines.join("\n");
    OutputModule.writeSystem("\n" + tableText, "info");
  }

  // Simple right-pad helper
  function padRight(str, len) {
    if (str.length >= len) return str;
    return str + repeat(" ", len - str.length);
  }

  // Simple string repeat helper (safe for older environments)
  function repeat(char, count) {
    let result = "";
    for (let i = 0; i < count; i++) {
      result += char;
    }
    return result;
  }

  // Main init - sets up DOM inside the provided container
  function init(el) {
    container = el;
    if (!container) {
      console.warn("FileModule.init: container element not found");
      return;
    }

    // Clear container before building UI
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }

    // 1) Drop zone
    dropZone = createDropZone();
    container.appendChild(dropZone);

    // 2) File list container (header + list items)
    fileListContainer = createFileListContainer();
    container.appendChild(fileListContainer);

    // 3) Restore any items already stored in AppState.files.items
    renderFileList();

    console.log("FileModule initialized");
  }

  // Cleanup - remove event listeners and DOM nodes that we own
  function destroy() {
    if (dropZone) {
      // Cloning removes all attached listeners
      const clone = dropZone.cloneNode(true);
      if (dropZone.parentNode) {
        dropZone.parentNode.replaceChild(clone, dropZone);
      }
      dropZone = clone;
    }
    container = null;
    fileListContainer = null;
    console.log("FileModule destroyed");
  }

  window.FileModule = {
    init: init,
    uploadFile: uploadFile,
    getFiles: getFiles,
    deleteFile: deleteFile,
    clearAll: clearAll,
    previewCSV: previewCSV,
    renderFileList: renderFileList,
    destroy: destroy,
  };
})();
