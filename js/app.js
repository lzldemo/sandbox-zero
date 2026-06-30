// Sandbox Zero - Core Application State & Module System
'use strict';

// Pyodide hooks initialization (must be before pyodide.js loads)
window._pyodideHooks = {
  stdout: function(text) {
    if (window.OutputModule && typeof window.OutputModule.writeStdout === 'function') {
      window.OutputModule.writeStdout(text);
    }
  },
  stderr: function(text) {
    if (window.OutputModule && typeof window.OutputModule.writeStderr === 'function') {
      window.OutputModule.writeStderr(text);
    }
  },
  onImage: function(base64) {
    if (window.OutputModule && typeof window.OutputModule.writeImage === 'function') {
      window.OutputModule.writeImage(base64);
    }
  }
};

// Global application state object - exposed to window for interop
window.AppState = {
  version: '0.1.0',
  modules: new Map(),
  sidebar: {
    collapsed: false,
    width: 260
  },
  output: {
    height: null,
    heightPercent: 35
  },
  scene: 'default',
  python: {
    status: 'loading'
  },
  pyodide: {
    ready: false,
    loading: false,
    version: null,
    loadError: null
  },
  editor: {
    content: ''
  },
  files: {
    items: []
  },
  scenes: {
    currentId: null,
    currentName: null,
    dirty: false,
    list: []
  }
};

const AppState = window.AppState;

// Module registration system
function registerModule(name, module) {
  if (!name) {
    throw new Error('Module name is required');
  }
  if (AppState.modules.has(name)) {
    console.warn('Module already registered:', name);
    return { unregister() { AppState.modules.delete(name); } };
  }
  AppState.modules.set(name, module || {});
  if (module && typeof module.init === 'function') {
    try {
      module.init();
    } catch (err) {
      console.error('Module init failed:', name, err);
    }
  }
  return {
    unregister() {
      const mod = AppState.modules.get(name);
      if (mod && typeof mod.destroy === 'function') {
        try {
          mod.destroy();
        } catch (err) {
          console.error('Module destroy failed:', name, err);
        }
      }
      AppState.modules.delete(name);
    }
  };
}

// Sidebar toggle logic
function initSidebarToggle() {
  const toggleBtn = document.querySelector('#sidebar-toggle-btn');
  const sidebar = document.querySelector('#sidebar-container');
  const sidebarResizer = document.querySelector('#sidebar-resizer');
  if (!toggleBtn || !sidebar || !sidebarResizer) {
    return;
  }

  const savedCollapsed = localStorage.getItem('sidebar-collapsed');
  if (savedCollapsed === 'true') {
    sidebar.classList.add('sidebar-collapsed');
    AppState.sidebar.collapsed = true;
    updateSidebarResizerPosition();
  }

  toggleBtn.addEventListener('click', function () {
    const isCollapsed = sidebar.classList.toggle('sidebar-collapsed');
    AppState.sidebar.collapsed = isCollapsed;
    localStorage.setItem('sidebar-collapsed', String(isCollapsed));
    updateSidebarResizerPosition();
  });
}

function initSidebarTabs() {
  const tabs = document.querySelectorAll('.sidebar-tab');
  const panels = document.querySelectorAll('.tab-panel');
  if (!tabs.length || !panels.length) return;

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('active'));
      panels.forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      const panelId = 'tab-' + tab.dataset.tab;
      const panel = document.getElementById(panelId);
      if (panel) panel.classList.add('active');
      localStorage.setItem('sidebar-active-tab', tab.dataset.tab);
    });
  });
}

function updateSidebarResizerPosition() {
  const sidebar = document.querySelector('#sidebar-container');
  const sidebarResizer = document.querySelector('#sidebar-resizer');
  if (!sidebar || !sidebarResizer) {
    return;
  }
  const sidebarWidth = sidebar.getBoundingClientRect().width;
  sidebarResizer.style.left = sidebarWidth + 'px';
}

// Drag overlay helper
function ensureDragOverlay() {
  let overlay = document.querySelector('#drag-overlay');
  if (overlay) {
    return overlay;
  }
  overlay = document.createElement('div');
  overlay.id = 'drag-overlay';
  document.body.appendChild(overlay);
  return overlay;
}

// Sidebar resizer drag logic
function initSidebarResizer() {
  const resizer = document.querySelector('#sidebar-resizer');
  const sidebar = document.querySelector('#sidebar-container');
  if (!resizer || !sidebar) {
    return;
  }

  const savedWidth = parseInt(localStorage.getItem('sidebar-width'), 10);
  if (!isNaN(savedWidth) && savedWidth >= 200 && savedWidth <= 400) {
    sidebar.style.width = savedWidth + 'px';
    AppState.sidebar.width = savedWidth;
    updateSidebarResizerPosition();
  }

  let onMouseMove = null;
  let onMouseUp = null;

  resizer.addEventListener('mousedown', function (event) {
    event.preventDefault();
    const overlay = ensureDragOverlay();
    overlay.classList.add('active');
    resizer.classList.add('dragging');

    const startX = event.clientX;
    const startWidth = sidebar.getBoundingClientRect().width;

    onMouseMove = function (moveEvent) {
      const dx = moveEvent.clientX - startX;
      let newWidth = startWidth + dx;
      if (newWidth < 200) {
        newWidth = 200;
      } else if (newWidth > 400) {
        newWidth = 400;
      }
      sidebar.style.width = newWidth + 'px';
      AppState.sidebar.width = newWidth;
      resizer.style.left = newWidth + 'px';
    };

    onMouseUp = function () {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      resizer.classList.remove('dragging');
      overlay.classList.remove('active');
      const finalWidth = sidebar.getBoundingClientRect().width;
      localStorage.setItem('sidebar-width', String(finalWidth));
      onMouseMove = null;
      onMouseUp = null;
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
}

// Output resizer drag logic
function initOutputResizer() {
  const resizer = document.querySelector('#output-resizer');
  const output = document.querySelector('#output-container');
  const editorWrapper = document.querySelector('#editor-wrapper');
  if (!resizer || !output || !editorWrapper) {
    return;
  }

  const maxHeight = Math.floor(window.innerHeight * 0.6);

  const savedHeight = parseInt(localStorage.getItem('output-height'), 10);
  if (!isNaN(savedHeight) && savedHeight >= 100 && savedHeight <= maxHeight) {
    output.style.height = savedHeight + 'px';
    resizer.style.bottom = savedHeight + 'px';
    AppState.output.height = savedHeight;
  }

  let onMouseMove = null;
  let onMouseUp = null;

  resizer.addEventListener('mousedown', function (event) {
    event.preventDefault();
    const overlay = ensureDragOverlay();
    overlay.classList.add('active');
    resizer.classList.add('dragging');

    const startY = event.clientY;
    const startHeight = output.getBoundingClientRect().height;
    const wrapperHeight = editorWrapper.getBoundingClientRect().height;
    const wrapperMaxHeight = Math.floor(wrapperHeight * 0.6);
    const limitMax = Math.max(100, wrapperMaxHeight);

    onMouseMove = function (moveEvent) {
      const dy = startY - moveEvent.clientY;
      let newHeight = startHeight + dy;
      if (newHeight < 100) {
        newHeight = 100;
      } else if (newHeight > limitMax) {
        newHeight = limitMax;
      }
      output.style.height = newHeight + 'px';
      resizer.style.bottom = newHeight + 'px';
      AppState.output.height = newHeight;
    };

    onMouseUp = function () {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      resizer.classList.remove('dragging');
      overlay.classList.remove('active');
      const finalHeight = output.getBoundingClientRect().height;
      localStorage.setItem('output-height', String(finalHeight));
      onMouseMove = null;
      onMouseUp = null;
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
}

// Window resize handler - keep resizers aligned
function initResizeHandler() {
  window.addEventListener('resize', function () {
    updateSidebarResizerPosition();
  });
}

// Execute code from editor
async function executeCode() {
  const PyodideModule = window.PyodideModule;
  const EditorModule = window.EditorModule;
  const OutputModule = window.OutputModule;

  if (!PyodideModule || !PyodideModule.isReady || !PyodideModule.isReady()) {
    if (OutputModule && typeof OutputModule.writeSystem === 'function') {
      OutputModule.writeSystem('Python is not ready. Please wait...', 'warning');
    }
    return;
  }

  if (!EditorModule) {
    if (OutputModule && typeof OutputModule.writeSystem === 'function') {
      OutputModule.writeSystem('Editor is not ready.', 'warning');
    }
    return;
  }

  const code = EditorModule.getContent();
  if (!code || !code.trim()) {
    return;
  }

  // Running separator
  if (OutputModule && typeof OutputModule.writeSystem === 'function') {
    OutputModule.writeSystem('Running at ' + new Date().toLocaleTimeString(), 'info');
  }

  const result = await PyodideModule.run(code, {
    onStdout: function (text) {
      if (OutputModule && typeof OutputModule.writeStdout === 'function') {
        OutputModule.writeStdout(text);
      }
    },
    onStderr: function (text) {
      if (OutputModule && typeof OutputModule.writeStderr === 'function') {
        OutputModule.writeStderr(text);
      }
    }
  });

  if (result && result.error) {
    if (OutputModule && typeof OutputModule.writeError === 'function') {
      OutputModule.writeError(result.error);
    }
  } else if (result && result.result !== undefined && result.result !== null && result.result !== '') {
    if (OutputModule && typeof OutputModule.writeResult === 'function') {
      OutputModule.writeResult(result.result);
    }
  }
}

// Initialize run button click handler
function initRunButton() {
  const runBtn = document.querySelector('#run-btn');
  if (!runBtn) {
    return;
  }

  runBtn.addEventListener('click', executeCode);
  window.addEventListener('sandbox:run', executeCode);
}

// Initialize save shortcut handler (Ctrl+S)
function initSaveShortcut() {
  window.addEventListener('sandbox:save', function () {
    const SceneModule = window.SceneModule;
    if (!SceneModule || typeof SceneModule.showNameDialog !== 'function') {
      return;
    }
    const AppState = window.AppState;
    let defaultName = null;
    if (AppState && AppState.scenes && AppState.scenes.currentName) {
      defaultName = AppState.scenes.currentName;
    }
    SceneModule.showNameDialog(defaultName, function (name) {
      SceneModule.save(name);
    });
  });
}

// Mark current scene as dirty and update status bar indicator
function setSceneDirty() {
  if (window.AppState && window.AppState.scenes) {
    window.AppState.scenes.dirty = true;
    if (window.SceneModule && typeof window.SceneModule.updateStatusBar === 'function') {
      window.SceneModule.updateStatusBar();
    } else {
      const sceneLabel = document.querySelector('#current-scene');
      if (sceneLabel) {
        sceneLabel.classList.add('scene-dirty');
        sceneLabel.title = 'Scene has unsaved changes';
      }
    }
  }
}

// DOM ready initialization
async function init() {
  initSidebarToggle();
  initSidebarTabs();
  initSidebarResizer();
  initOutputResizer();
  initResizeHandler();

  // Initialize output module (must run before Pyodide since Pyodide writes to it)
  const outputContainer = document.querySelector('#output-container');
  if (window.OutputModule && outputContainer) {
    window.OutputModule.init(outputContainer);
  }

  if (typeof window.lucide !== 'undefined' && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }

  // Initialize file upload module (in sidebar)
  const dropZoneContainer = document.querySelector('#drop-zone-container');
  if (window.FileModule && dropZoneContainer) {
    window.FileModule.init(dropZoneContainer);
  }

  // Initialize scene storage module
  if (window.SceneModule && typeof window.SceneModule.init === 'function') {
    window.SceneModule.init();
  }

  // Initialize package management module
  if (window.PackageModule && typeof window.PackageModule.init === 'function') {
    window.PackageModule.init();
  }

  // Initialize scene templates module
  if (window.TemplateModule && typeof window.TemplateModule.init === 'function') {
    window.TemplateModule.init();
  }

  // Initialize editor
  const editorContainer = document.querySelector('#editor-container');
  if (window.EditorModule && editorContainer) {
    await window.EditorModule.init(editorContainer);
  }

  // Initialize Pyodide
  if (window.PyodideModule && typeof window.PyodideModule.init === 'function') {
    window.PyodideModule.init();
  }

  // Setup run button click handler for disabled state warning
  if (window.PyodideModule && typeof window.PyodideModule.setupRunButtonHandler === 'function') {
    window.PyodideModule.setupRunButtonHandler();
  }

  // Setup run button for code execution
  initRunButton();

  // Setup Ctrl+S shortcut for scene saving
  initSaveShortcut();

  // Restore last active tab
  const savedTab = localStorage.getItem('sidebar-active-tab');
  if (savedTab) {
    const tab = document.querySelector(`.sidebar-tab[data-tab="${savedTab}"]`);
    if (tab) tab.click();
  }

  console.log('Sandbox Zero v0.1.0 | All systems nominal.');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
