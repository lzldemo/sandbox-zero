// Sandbox Zero - Scene Storage (IndexedDB)
(function () {
  "use strict";

  const DB_NAME = "sandbox-zero";
  const DB_VERSION = 1;
  const SMALL_FILE_LIMIT = 5 * 1024 * 1024; // 5 MB

  // Helpers ---------------------------------------------------------------

  function formatRelativeTime(isoString) {
    const now = Date.now();
    const then = new Date(isoString).getTime();
    const diff = now - then;

    if (diff < 0) return "Just now";

    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;

    if (diff < minute) return "Just now";
    if (diff < 2 * minute) return "1 min ago";
    if (diff < hour) return Math.floor(diff / minute) + " min ago";
    if (diff < 2 * hour) return "1 hour ago";
    if (diff < day) return Math.floor(diff / hour) + " hours ago";

    const days = Math.floor(diff / day);
    if (days === 1) return "Yesterday";
    if (days < 7) return days + " days ago";
    if (days < 30) return Math.floor(days / 7) + " weeks ago";
    return new Date(isoString).toLocaleDateString();
  }

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "scene-" + Date.now().toString() + "-" + Math.random().toString(36).slice(2, 10);
  }

  // IndexedDB helpers -----------------------------------------------------

  function openDB() {
    return new Promise(function (resolve, reject) {
      try {
        const request = window.indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = function (event) {
          const db = event.target.result;
          if (!db.objectStoreNames.contains("scenes")) {
            const store = db.createObjectStore("scenes", { keyPath: "id" });
            store.createIndex("updatedAt", "updatedAt", { unique: false });
            store.createIndex("name", "name", { unique: false });
          }
        };

        request.onsuccess = function () {
          resolve(request.result);
        };

        request.onerror = function () {
          reject(request.error || new Error("Failed to open IndexedDB"));
        };

        request.onblocked = function () {
          reject(new Error("IndexedDB open was blocked"));
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  // Scene list refresh ----------------------------------------------------

  async function refreshSceneList() {
    const scenes = await list();
    const AppState = window.AppState;
    if (AppState) {
      if (!AppState.scenes) AppState.scenes = {};
      AppState.scenes.list = scenes;
    }
    renderSceneList();
  }

  // Name dialog ------------------------------------------------------------

  function showNameDialog(defaultName, callback) {
    const overlay = document.createElement("div");
    overlay.className = "dialog-overlay";

    const dialog = document.createElement("div");
    dialog.className = "dialog-box";

    const title = document.createElement("h3");
    title.textContent = "Save Scene";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "dialog-input";
    input.value = defaultName || "Scene " + new Date().toLocaleString();
    input.placeholder = "Enter scene name...";

    const btnRow = document.createElement("div");
    btnRow.className = "dialog-buttons";

    const cancelBtn = document.createElement("button");
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", function () {
      overlay.remove();
    });

    const saveBtn = document.createElement("button");
    saveBtn.textContent = "Save";
    saveBtn.className = "dialog-save-btn";
    saveBtn.addEventListener("click", function () {
      const name = input.value.trim();
      if (name) {
        overlay.remove();
        callback(name);
      }
    });

    // Enter key to save
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && input.value.trim()) {
        overlay.remove();
        callback(input.value.trim());
      }
    });

    // Esc to cancel
    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) {
        overlay.remove();
      }
    });

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(saveBtn);
    dialog.appendChild(title);
    dialog.appendChild(input);
    dialog.appendChild(btnRow);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    setTimeout(function () {
      input.focus();
      input.select();
    }, 100);
  }

  // Scene export/import ----------------------------------------------------

  function sanitizeFilename(name) {
    if (!name) return "scene";
    return String(name)
      .replace(/[\\/:*?"<>|\r\n\t]/g, "_")
      .replace(/\s+/g, "_")
      .replace(/_{2,}/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "scene";
  }

  async function exportSceneToFile(sceneId) {
    if (!sceneId) {
      throw new Error("Scene ID is required for export");
    }

    const db = await openDB();
    const scene = await new Promise(function (resolve, reject) {
      try {
        const tx = db.transaction("scenes", "readonly");
        const req = tx.objectStore("scenes").get(sceneId);
        req.onsuccess = function () {
          resolve(req.result);
        };
        req.onerror = function () {
          reject(req.error || new Error("Failed to read scene for export"));
        };
      } catch (err) {
        reject(err);
      }
    });

    if (!scene) {
      throw new Error("Scene not found: " + sceneId);
    }

    const payload = {
      format: "sandbox-zero-scene",
      version: "1.0",
      exportedAt: new Date().toISOString(),
      scene: scene
    };

    let jsonText;
    try {
      jsonText = JSON.stringify(payload, null, 2);
    } catch (err) {
      throw new Error("Failed to serialize scene: " + (err && err.message ? err.message : String(err)));
    }

    const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    try {
      const a = document.createElement("a");
      a.href = url;
      a.download = "scene-" + sanitizeFilename(scene.name) + "-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
    }
  }

  async function importSceneFromFile(file) {
    if (!file) {
      throw new Error("No file provided");
    }

    let rawText;
    try {
      rawText = await file.text();
    } catch (err) {
      throw new Error("Failed to read file: " + (err && err.message ? err.message : String(err)));
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      throw new Error("Invalid JSON file: " + (err && err.message ? err.message : String(err)));
    }

    if (!parsed || parsed.format !== "sandbox-zero-scene") {
      throw new Error("Unrecognized file format - expected sandbox-zero-scene JSON");
    }

    const originalScene = parsed.scene;
    if (!originalScene || typeof originalScene !== "object") {
      throw new Error("Scene data missing in file");
    }

    const newScene = {
      id: generateId(),
      name: (originalScene.name || "Imported Scene") + " (imported)",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: originalScene.version || "1.0",
      snapshot: originalScene.snapshot || {
        editorContent: "",
        files: [],
        fileContents: {},
        outputHistory: []
      }
    };

    // Merge exported snapshot fields gracefully
    if (originalScene.snapshot && typeof originalScene.snapshot === "object") {
      newScene.snapshot = {
        editorContent: originalScene.snapshot.editorContent || "",
        files: Array.isArray(originalScene.snapshot.files) ? originalScene.snapshot.files : [],
        fileContents: originalScene.snapshot.fileContents || {},
        outputHistory: Array.isArray(originalScene.snapshot.outputHistory) ? originalScene.snapshot.outputHistory : [],
        pythonVersion: originalScene.snapshot.pythonVersion || null,
        installedPackages: Array.isArray(originalScene.snapshot.installedPackages)
          ? originalScene.snapshot.installedPackages
          : [],
      };
    }

    const db = await openDB();
    await new Promise(function (resolve, reject) {
      try {
        const tx = db.transaction("scenes", "readwrite");
        const req = tx.objectStore("scenes").put(newScene);
        req.onsuccess = function () {
          resolve();
        };
        req.onerror = function () {
          reject(req.error || new Error("Failed to store imported scene"));
        };
      } catch (err) {
        reject(err);
      }
    });

    await refreshSceneList();
    return newScene;
  }

  // Scene operations ------------------------------------------------------

  async function list() {
    try {
      const db = await openDB();
      return new Promise(function (resolve, reject) {
        try {
          const tx = db.transaction("scenes", "readonly");
          const store = tx.objectStore("scenes");
          const index = store.index("updatedAt");
          const request = index.openCursor(null, "prev");
          const results = [];

          request.onsuccess = function (event) {
            const cursor = event.target.result;
            if (cursor) {
              const value = cursor.value;
              // Return summary only (exclude large snapshot contents)
              const fileCount =
                value.snapshot && Array.isArray(value.snapshot.files)
                  ? value.snapshot.files.length
                  : 0;
              results.push({
                id: value.id,
                name: value.name,
                updatedAt: value.updatedAt,
                createdAt: value.createdAt,
                fileCount: fileCount,
              });
              cursor.continue();
            } else {
              resolve(results);
            }
          };

          request.onerror = function () {
            reject(request.error || new Error("Failed to list scenes"));
          };

          tx.onerror = function () {
            reject(tx.error || new Error("Transaction error while listing"));
          };
        } catch (err) {
          reject(err);
        }
      });
    } catch (err) {
      console.error("Scene list failed:", err);
      return [];
    }
  }

  async function save(name) {
    try {
      const EditorModule = window.EditorModule;
      const PyodideModule = window.PyodideModule;
      const OutputModule = window.OutputModule;
      const AppState = window.AppState;

      if (!AppState) {
        throw new Error("AppState not available");
      }

      // Collect snapshot
      const editorContent =
        EditorModule && typeof EditorModule.getContent === "function"
          ? EditorModule.getContent()
          : "";

      const fileItems =
        AppState.files && Array.isArray(AppState.files.items)
          ? AppState.files.items.map(function (f) {
              return { name: f.name, path: f.path, size: f.size, type: f.type };
            })
          : [];

      const fileContents = {};
      if (PyodideModule && typeof PyodideModule.readFile === "function" && AppState.files) {
        for (let i = 0; i < AppState.files.items.length; i++) {
          const file = AppState.files.items[i];
          if (file.size < SMALL_FILE_LIMIT) {
            try {
              fileContents[file.path] = await PyodideModule.readFile(file.path);
            } catch (e) {
              // skip files that cannot be read
            }
          }
        }
      }

      const outputHistory =
        OutputModule && typeof OutputModule.getHistory === "function"
          ? OutputModule.getHistory()
          : [];

      const currentId =
        AppState.scenes && AppState.scenes.currentId ? AppState.scenes.currentId : null;

      const scene = {
        id: currentId || generateId(),
        name: name || "Scene " + new Date().toLocaleString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        version: "1.0",
        snapshot: {
          editorContent: editorContent,
          files: fileItems,
          fileContents: fileContents,
          outputHistory: outputHistory,
          pythonVersion:
            AppState.pyodide && AppState.pyodide.version ? AppState.pyodide.version : null,
          installedPackages:
            window.PackageModule && typeof window.PackageModule.getInstalledPackageNames === "function"
              ? window.PackageModule.getInstalledPackageNames()
              : [],
        },
      };

      // If we're updating an existing scene, preserve its createdAt
      if (currentId) {
        try {
          const db = await openDB();
          const existing = await new Promise(function (resolve, reject) {
            try {
              const tx = db.transaction("scenes", "readonly");
              const req = tx.objectStore("scenes").get(currentId);
              req.onsuccess = function () {
                resolve(req.result);
              };
              req.onerror = function () {
                reject(req.error);
              };
            } catch (err) {
              reject(err);
            }
          });
          if (existing && existing.createdAt) {
            scene.createdAt = existing.createdAt;
          }
        } catch (err) {
          // ignore - use new timestamp
        }
      }

      // Write to IndexedDB
      const db = await openDB();
      const savedScene = await new Promise(function (resolve, reject) {
        try {
          const tx = db.transaction("scenes", "readwrite");
          const store = tx.objectStore("scenes");
          const req = store.put(scene);

          req.onsuccess = function () {
            resolve(scene);
          };
          req.onerror = function () {
            reject(req.error || new Error("Failed to save scene"));
          };
          tx.onerror = function () {
            reject(tx.error || new Error("Save transaction failed"));
          };
        } catch (err) {
          reject(err);
        }
      });

      // Update AppState
      if (!AppState.scenes) AppState.scenes = {};
      AppState.scenes.currentId = savedScene.id;
      AppState.scenes.currentName = savedScene.name;
      AppState.scenes.dirty = false;

      // Refresh UI and sync AppState.scenes.list
      await refreshSceneList();
      updateStatusBar();

      if (OutputModule && typeof OutputModule.writeSystem === "function") {
        OutputModule.writeSystem("Scene saved: " + savedScene.name, "info");
      }
      return savedScene;
    } catch (err) {
      console.error("Scene save failed:", err);
      if (window.OutputModule && typeof window.OutputModule.writeSystem === "function") {
        window.OutputModule.writeSystem(
          "Failed to save scene: " + (err && err.message ? err.message : String(err)),
          "warning",
        );
      }
      throw err;
    }
  }

  async function load(sceneId) {
    try {
      const EditorModule = window.EditorModule;
      const PyodideModule = window.PyodideModule;
      const OutputModule = window.OutputModule;
      const FileModule = window.FileModule;
      const AppState = window.AppState;

      if (!sceneId) {
        throw new Error("Scene ID is required");
      }

      const db = await openDB();
      const scene = await new Promise(function (resolve, reject) {
        try {
          const tx = db.transaction("scenes", "readonly");
          const req = tx.objectStore("scenes").get(sceneId);
          req.onsuccess = function () {
            resolve(req.result);
          };
          req.onerror = function () {
            reject(req.error || new Error("Failed to get scene"));
          };
        } catch (err) {
          reject(err);
        }
      });

      if (!scene) {
        throw new Error("Scene not found: " + sceneId);
      }

      // Restore editor content
      if (EditorModule && typeof EditorModule.setContent === "function" && scene.snapshot) {
        EditorModule.setContent(scene.snapshot.editorContent || "");
      }

      // Restore files into Pyodide VFS
      if (PyodideModule && typeof PyodideModule.writeFile === "function" && scene.snapshot) {
        const contents = scene.snapshot.fileContents || {};
        const files = scene.snapshot.files || [];
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          if (contents[file.path] !== undefined) {
            try {
              await PyodideModule.writeFile(file.path, contents[file.path]);
            } catch (err) {
              console.warn("Could not restore file " + file.path + ":", err);
            }
          }
        }
      }

      // Restore file list in sidebar
      if (AppState && AppState.files && scene.snapshot && Array.isArray(scene.snapshot.files)) {
        AppState.files.items = scene.snapshot.files.map(function (f) {
          return {
            id: generateId(),
            name: f.name,
            path: f.path,
            size: f.size,
            type: f.type,
            uploadedAt: new Date().toISOString(),
          };
        });
        if (FileModule && typeof FileModule.renderFileList === "function") {
          FileModule.renderFileList();
        }
      }

      // Update AppState scene fields
      if (AppState) {
        if (!AppState.scenes) AppState.scenes = {};
        AppState.scenes.currentId = scene.id;
        AppState.scenes.currentName = scene.name;
        AppState.scenes.dirty = false;
      }

      // Restore installed packages (non-preinstalled)
      if (
        scene.snapshot &&
        Array.isArray(scene.snapshot.installedPackages) &&
        scene.snapshot.installedPackages.length > 0 &&
        window.PackageModule &&
        typeof window.PackageModule.install === "function"
      ) {
        const PREINSTALLED = ["matplotlib", "numpy", "pandas", "seaborn"];
        for (const pkg of scene.snapshot.installedPackages) {
          if (PREINSTALLED.includes(String(pkg).toLowerCase())) continue;
          try {
            await window.PackageModule.install(pkg);
          } catch (e) {
            if (OutputModule && typeof OutputModule.writeSystem === "function") {
              OutputModule.writeSystem("Failed to reinstall " + pkg, "warning");
            }
          }
        }
      }

      // Refresh UI
      await refreshSceneList();
      updateStatusBar();

      if (OutputModule && typeof OutputModule.writeSystem === "function") {
        OutputModule.writeSystem("Loaded scene: " + scene.name, "info");
      }
      return scene;
    } catch (err) {
      console.error("Scene load failed:", err);
      if (window.OutputModule && typeof window.OutputModule.writeSystem === "function") {
        window.OutputModule.writeSystem(
          "Failed to load scene: " + (err && err.message ? err.message : String(err)),
          "warning",
        );
      }
      throw err;
    }
  }

  async function deleteScene(sceneId) {
    try {
      const OutputModule = window.OutputModule;
      const AppState = window.AppState;

      if (!sceneId) {
        throw new Error("Scene ID is required");
      }

      const db = await openDB();
      await new Promise(function (resolve, reject) {
        try {
          const tx = db.transaction("scenes", "readwrite");
          const req = tx.objectStore("scenes").delete(sceneId);
          req.onsuccess = function () {
            resolve();
          };
          req.onerror = function () {
            reject(req.error || new Error("Failed to delete scene"));
          };
        } catch (err) {
          reject(err);
        }
      });

      // Clear current scene if we just deleted it
      if (AppState && AppState.scenes && AppState.scenes.currentId === sceneId) {
        AppState.scenes.currentId = null;
        AppState.scenes.currentName = null;
        AppState.scenes.dirty = false;
      }

      await refreshSceneList();
      updateStatusBar();

      if (OutputModule && typeof OutputModule.writeSystem === "function") {
        OutputModule.writeSystem("Scene deleted", "info");
      }
      return true;
    } catch (err) {
      console.error("Scene delete failed:", err);
      if (window.OutputModule && typeof window.OutputModule.writeSystem === "function") {
        window.OutputModule.writeSystem(
          "Failed to delete scene: " + (err && err.message ? err.message : String(err)),
          "warning",
        );
      }
      return false;
    }
  }

  // UI rendering ----------------------------------------------------------

  let listContainer = null;

  async function renderSceneList() {
    if (!listContainer) return;

    // Clear existing children
    while (listContainer.firstChild) {
      listContainer.removeChild(listContainer.firstChild);
    }

    // Use AppState.scenes.list (already synced by refreshSceneList)
    const AppState = window.AppState;
    const items =
      AppState && AppState.scenes && Array.isArray(AppState.scenes.list)
        ? AppState.scenes.list
        : await list();
    const currentId = AppState && AppState.scenes ? AppState.scenes.currentId : null;

    if (!items || items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "scene-list-empty";
      empty.style.cssText = "padding: 20px 10px; text-align: center;";
      empty.innerHTML =
        '<div style="color: var(--text-secondary); font-size: 13px;">No saved scenes yet</div>' +
        '<div style="color: var(--text-secondary); font-size: 12px; margin-top: 4px;">Save your work to</div>' +
        '<div style="color: var(--text-secondary); font-size: 12px;">continue later</div>';
      listContainer.appendChild(empty);
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const row = document.createElement("div");
      row.className = "scene-item" + (currentId === item.id ? " scene-active" : "");
      row.dataset.sceneId = item.id;

      const main = document.createElement("div");
      main.className = "scene-main";

      const nameRow = document.createElement("div");
      nameRow.className = "scene-name";
      nameRow.textContent = item.name;

      const metaRow = document.createElement("div");
      metaRow.className = "scene-meta";
      metaRow.textContent =
        item.fileCount + " file" + (item.fileCount === 1 ? "" : "s") +
        " \u00B7 " + formatRelativeTime(item.updatedAt);

      main.appendChild(nameRow);
      main.appendChild(metaRow);

      const actions = document.createElement("div");
      actions.className = "scene-actions";

      const loadBtn = document.createElement("button");
      loadBtn.className = "scene-load-btn";
      loadBtn.title = "Load this scene";
      loadBtn.textContent = "Load";
      loadBtn.dataset.action = "load";
      actions.appendChild(loadBtn);

      const exportBtn = document.createElement("button");
      exportBtn.className = "scene-export-btn";
      exportBtn.title = "Export this scene to JSON";
      exportBtn.textContent = "Export";
      exportBtn.dataset.action = "export";
      actions.appendChild(exportBtn);

      const delBtn = document.createElement("button");
      delBtn.className = "scene-delete-btn";
      delBtn.title = "Delete this scene";
      delBtn.textContent = "Del";
      delBtn.dataset.action = "delete";
      actions.appendChild(delBtn);

      row.appendChild(main);
      row.appendChild(actions);
      listContainer.appendChild(row);
    }
  }

  // Status bar update -----------------------------------------------------

  function updateStatusBar() {
    const sceneLabel = document.querySelector("#current-scene");
    const AppState = window.AppState;

    if (!sceneLabel) return;

    let label = "Scene: default";
    if (AppState && AppState.scenes && AppState.scenes.currentName) {
      label = "Scene: " + AppState.scenes.currentName;
    }
    sceneLabel.textContent = label;

    // Update dirty indicator
    if (AppState && AppState.scenes && AppState.scenes.dirty) {
      sceneLabel.classList.add("scene-dirty");
      sceneLabel.title = "Scene has unsaved changes";
    } else {
      sceneLabel.classList.remove("scene-dirty");
      sceneLabel.title = "";
    }
  }

  // Event delegation for scene list (Load / Export / Del buttons) --------

  async function onSceneListClick(event) {
    const target = event.target;
    if (!target || !target.dataset || !target.dataset.action) return;

    const row = target.closest(".scene-item");
    if (!row || !row.dataset.sceneId) return;

    const sceneId = row.dataset.sceneId;
    const action = target.dataset.action;

    if (action === "load") {
      load(sceneId);
    } else if (action === "export") {
      const OutputModule = window.OutputModule;
      try {
        await exportSceneToFile(sceneId);
        if (OutputModule && typeof OutputModule.writeSystem === "function") {
          OutputModule.writeSystem("Scene exported successfully", "info");
        }
      } catch (err) {
        if (OutputModule && typeof OutputModule.writeSystem === "function") {
          OutputModule.writeSystem("Export failed: " + (err && err.message ? err.message : String(err)), "warning");
        }
      }
    } else if (action === "delete") {
      if (window.confirm("Delete this scene?")) {
        deleteScene(sceneId);
      }
    }
  }

  // Save button handler (toolbar + New Scene button) ---------------------

  function onSaveClick(event) {
    event.preventDefault();
    const AppState = window.AppState;
    let defaultName = null;
    if (AppState && AppState.scenes && AppState.scenes.currentName) {
      defaultName = AppState.scenes.currentName;
    }
    showNameDialog(defaultName, function (name) {
      save(name);
    });
  }

  function onNewSceneClick(event) {
    event.preventDefault();
    // Clear currentId so save creates a brand-new scene
    const AppState = window.AppState;
    if (AppState && AppState.scenes) {
      AppState.scenes.currentId = null;
    }
    showNameDialog(null, async function (name) {
      try {
        const savedScene = await save(name);
        // Reset editor to default initial code
        const EditorModule = window.EditorModule;
        if (EditorModule && typeof EditorModule.setContent === "function") {
          EditorModule.setContent([
            "# Welcome to Sandbox Zero \uD83D\uDE80",
            "# Write your Python code below and press Ctrl+Enter to run",
            "",
            'print("Hello, Sandbox Zero!")'
          ].join("\n"));
        }
        // Clear file list
        const FileModule = window.FileModule;
        if (FileModule && typeof FileModule.clearAll === "function") {
          FileModule.clearAll();
        }
        // Clear output panel
        const OutputModule = window.OutputModule;
        if (OutputModule && typeof OutputModule.clear === "function") {
          OutputModule.clear();
        }
        // Ensure AppState reflects the new clean state
        if (AppState && AppState.scenes) {
          AppState.scenes.currentId = savedScene.id;
          AppState.scenes.currentName = savedScene.name;
          AppState.scenes.dirty = false;
        }
        // Refresh scene list and status bar
        await refreshSceneList();
        updateStatusBar();
      } catch (err) {
        console.error("New scene failed:", err);
      }
    });
  }

  function onImportClick(event) {
    event.preventDefault();
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = async function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const OutputModule = window.OutputModule;
      try {
        const scene = await importSceneFromFile(file);
        if (OutputModule && typeof OutputModule.writeSystem === "function") {
          OutputModule.writeSystem("Imported scene: " + scene.name, "info");
        }
      } catch (err) {
        if (OutputModule && typeof OutputModule.writeSystem === "function") {
          OutputModule.writeSystem(
            "Import failed: " + (err && err.message ? err.message : String(err)),
            "warning"
          );
        }
      }
    };
    input.click();
  }

  // Init ------------------------------------------------------------------

  let saveBtn = null;
  let newSceneBtn = null;
  let importBtn = null;
  let initialized = false;

  function init(options) {
    if (initialized) return;
    initialized = true;

    // Scene list container (sidebar)
    const sectionHost = document.querySelector("#scenes-section");
    listContainer = document.querySelector("#scenes-list");
    if (!listContainer && sectionHost) {
      listContainer = document.createElement("div");
      listContainer.id = "scenes-list";
      sectionHost.appendChild(listContainer);
    }

    // Event delegation for scene list (Load / Del)
    if (listContainer) {
      listContainer.addEventListener("click", onSceneListClick);
    }

    // Toolbar save button
    saveBtn = document.querySelector("#save-scene-btn");
    if (saveBtn) {
      saveBtn.addEventListener("click", onSaveClick);
    }

    // New scene button (in sidebar)
    newSceneBtn = document.querySelector("#new-scene-btn");
    if (newSceneBtn) {
      newSceneBtn.addEventListener("click", onNewSceneClick);
    }

    // Import scene button (in sidebar)
    importBtn = document.querySelector("#import-scene-btn");
    if (importBtn) {
      importBtn.addEventListener("click", onImportClick);
    }

    // Initial render - populate list and sync AppState.scenes.list
    refreshSceneList();
    updateStatusBar();

    console.log("SceneModule initialized");
  }

  function destroy() {
    if (listContainer) {
      listContainer.removeEventListener("click", onSceneListClick);
    }
    if (saveBtn) {
      saveBtn.removeEventListener("click", onSaveClick);
    }
    if (newSceneBtn) {
      newSceneBtn.removeEventListener("click", onNewSceneClick);
    }
    if (importBtn) {
      importBtn.removeEventListener("click", onImportClick);
    }
    listContainer = null;
    saveBtn = null;
    newSceneBtn = null;
    importBtn = null;
    initialized = false;
  }

  // Public API
  window.SceneModule = {
    init: init,
    save: save,
    load: load,
    delete: deleteScene,
    list: list,
    renderSceneList: renderSceneList,
    refreshSceneList: refreshSceneList,
    showNameDialog: showNameDialog,
    exportSceneToFile: exportSceneToFile,
    importSceneFromFile: importSceneFromFile,
    updateStatusBar: updateStatusBar,
    destroy: destroy,
  };
})();
