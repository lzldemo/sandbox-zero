// Sandbox Zero - Package Management Module
const PackageModule = (() => {
  let container = null;
  let searchInput = null;
  let installedListEl = null;
  let recommendedListEl = null;
  let installedCache = null;
  let currentlyInstalling = new Set();

  const RECOMMENDED = [
    { name: 'scipy', description: 'Scientific computing' },
    { name: 'scikit-learn', description: 'Machine learning' },
    { name: 'Pillow', description: 'Image processing' },
    { name: 'requests', description: 'HTTP library' },
    { name: 'beautifulsoup4', description: 'HTML parser' },
    { name: 'openpyxl', description: 'Excel files' },
    { name: 'sympy', description: 'Symbolic math' },
    { name: 'plotly', description: 'Interactive charts' },
  ];

  async function waitForPyodide() {
    const maxWait = 60000;
    const interval = 500;
    const start = Date.now();

    while (Date.now() - start < maxWait) {
      if (
        window.PyodideModule &&
        typeof window.PyodideModule.run === 'function' &&
        window.PyodideModule.isReady &&
        window.PyodideModule.isReady()
      ) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }

    throw new Error('Pyodide not ready after 60s');
  }

  async function init() {
    container = document.getElementById('packages-container');
    if (!container) return;

    render();

    try {
      await waitForPyodide();
      await loadInstalledList();
      render();
    } catch (err) {
      console.warn('PackageModule init error:', err);
      installedCache = [];
      render();
    }
  }

  function render() {
    if (!container) return;
    container.textContent = '';

    searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'package-search';
    searchInput.placeholder = 'Search or install package...';
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && searchInput.value.trim()) {
        install(searchInput.value.trim());
        searchInput.value = '';
      }
    });
    container.appendChild(searchInput);

    const installedHeader = document.createElement('div');
    installedHeader.className = 'package-section-header';
    installedHeader.textContent = 'Installed';
    container.appendChild(installedHeader);

    installedListEl = document.createElement('div');
    installedListEl.className = 'package-list';
    container.appendChild(installedListEl);

    const recommendedHeader = document.createElement('div');
    recommendedHeader.className = 'package-section-header';
    recommendedHeader.textContent = 'Recommended';
    container.appendChild(recommendedHeader);

    recommendedListEl = document.createElement('div');
    recommendedListEl.className = 'package-list';
    container.appendChild(recommendedListEl);

    renderInstalledList(installedCache);
    renderRecommendedList();
  }

  function renderRecommendedList() {
    if (!recommendedListEl) return;
    recommendedListEl.textContent = '';
    RECOMMENDED.forEach((pkg) => {
      // 已安装的包不在 Recommended 中显示（避免重复）
      if (isInstalled(pkg.name)) {
        if (pkg.name === 'Pillow') {
          console.log('Pillow isInstalled check:', isInstalled('Pillow'), 'cache:', installedCache);
        }
        return;
      }

      const item = document.createElement('div');
      item.className = 'package-item';

      const info = document.createElement('div');
      info.className = 'package-info';

      const name = document.createElement('div');
      name.className = 'package-name';
      name.textContent = pkg.name;

      const desc = document.createElement('div');
      desc.className = 'package-description';
      desc.textContent = pkg.description;

      info.appendChild(name);
      info.appendChild(desc);

      const actions = document.createElement('div');
      actions.className = 'package-actions';

      const btn = document.createElement('button');
      btn.className = 'package-install-btn';
      btn.textContent = 'Install';
      btn.addEventListener('click', () => install(pkg.name));
      if (currentlyInstalling.has(pkg.name.toLowerCase())) {
        btn.textContent = 'Installing...';
        btn.disabled = true;
      }
      actions.appendChild(btn);

      item.appendChild(info);
      item.appendChild(actions);
      recommendedListEl.appendChild(item);
    });
  }

  function renderInstalledList(packages) {
    if (!installedListEl) return;
    installedListEl.textContent = '';

    if (packages === null || packages === undefined) {
      const empty = document.createElement('div');
      empty.className = 'package-empty';
      empty.textContent = 'Loading...';
      installedListEl.appendChild(empty);
      return;
    }

    if (!packages || packages.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'package-empty';
      empty.textContent = 'No packages installed yet';
      installedListEl.appendChild(empty);
      return;
    }

    packages.forEach((pkg) => {
      const item = document.createElement('div');
      item.className = 'package-item';

      const info = document.createElement('div');
      info.className = 'package-info';

      const name = document.createElement('div');
      name.className = 'package-name';
      name.textContent = pkg.name;

      const version = document.createElement('div');
      version.className = 'package-description';
      version.textContent = pkg.version;

      info.appendChild(name);
      info.appendChild(version);

      const actions = document.createElement('div');
      actions.className = 'package-actions';

      const badge = document.createElement('span');
      badge.className = 'package-installed';
      badge.textContent = 'Installed';

      actions.appendChild(badge);

      item.appendChild(info);
      item.appendChild(actions);
      installedListEl.appendChild(item);
    });
  }

  function isInstalled(name) {
    if (!installedCache || !Array.isArray(installedCache)) return false;
    const lower = name.toLowerCase();
    const norm = lower.replace(/-/g, '_');
    return installedCache.some((p) => {
      const pName = (p.name || '').toLowerCase();
      const pNorm = pName.replace(/-/g, '_');
      return (
        pName === lower ||
        pNorm === norm ||
        pNorm === lower ||
        pName === norm ||
        // Common module aliases
        (norm === 'pillow' && pName === 'pil') ||
        (norm === 'pillow' && pName === 'pillow') ||
        (norm === 'sklearn' && pNorm === 'scikit_learn') ||
        (norm === 'scikit_learn' && pName === 'sklearn') ||
        (norm === 'bs4' && pNorm === 'beautifulsoup4') ||
        (norm === 'beautifulsoup4' && pName === 'bs4') ||
        (norm === 'sklearn' && pName === 'sklearn') ||
        (norm === 'sklearn' && pNorm === 'sklearn')
      );
    });
  }

  async function install(name) {
    if (!name || !name.trim()) return;
    const packageName = name.trim();
    const packageKey = packageName.toLowerCase();

    if (isInstalled(packageName)) {
      if (window.OutputModule) {
        window.OutputModule.writeSystem(`${packageName} is already installed`, 'info');
      }
      return;
    }

    try {
      const pyodideInstance =
        window.PyodideModule &&
        typeof window.PyodideModule.getPyodide === 'function' &&
        window.PyodideModule.getPyodide();

      if (pyodideInstance) {
        const checkCode = `
import sys
result = ${JSON.stringify(packageName)} in sys.builtin_module_names
result
`;
        const checkResult = await window.PyodideModule.run(checkCode);
        if (checkResult && checkResult.result === true) {
          if (window.OutputModule) {
            window.OutputModule.writeSystem(
              `"${packageName}" is a Python built-in module, no installation needed.`,
              'info'
            );
          }
          return;
        }

        const stdlibCode = `
import sys
result = ${JSON.stringify(packageName)} in sys.stdlib_module_names
result
`;
        const stdlibResult = await window.PyodideModule.run(stdlibCode);
        if (stdlibResult && stdlibResult.result === true) {
          if (window.OutputModule) {
            window.OutputModule.writeSystem(
              `"${packageName}" is in Python standard library, no installation needed.`,
              'info'
            );
          }
          return;
        }
      }
    } catch {
      // 检查失败静默，继续正常安装流程
    }

    if (currentlyInstalling.has(packageKey)) return;
    currentlyInstalling.add(packageKey);
    renderRecommendedList();

    if (window.OutputModule && typeof window.OutputModule.writeSystem === 'function') {
      window.OutputModule.writeSystem(`Installing ${packageName}...`, 'info');
    }

    // 使用 bridge 的 installPackage 方法（内部通过 Worker 安装，含 loadPackage + micropip fallback）
    try {
      const result = await window.PyodideModule.installPackage(packageName);
      if (result && result.success) {
        if (window.OutputModule) {
          window.OutputModule.writeSystem(`${packageName} installed successfully`, 'info');
        }
      } else {
        const msg = (result && result.message) || `Failed to install ${packageName}`;
        if (window.OutputModule) {
          window.OutputModule.writeSystem(msg, 'warning');
        }
      }
    } catch (err) {
      let friendlyMessage = err.message || String(err);

      if (friendlyMessage.includes('Traceback')) {
        const lines = friendlyMessage.split('\n');
        const lastLine = lines[lines.length - 1].trim();
        if (lastLine.includes('Unsupported content type')) {
          friendlyMessage = `Package "${packageName}" not found on PyPI.`;
        } else if (lastLine.includes('No matching distribution')) {
          friendlyMessage = `No compatible version of "${packageName}" found.`;
        } else {
          friendlyMessage = `Failed to install "${packageName}". It may not exist or is not compatible with Pyodide.`;
        }
      }

      if (window.OutputModule) {
        window.OutputModule.writeSystem(friendlyMessage, 'warning');
      }
    } finally {
      currentlyInstalling.delete(packageKey);
      installedCache = null;
      await loadInstalledList();
      render();
    }
  }

  async function loadInstalledList() {
    if (!window.PyodideModule || typeof window.PyodideModule.run !== 'function') {
      try {
        await waitForPyodide();
      } catch (err) {
        installedCache = [];
        console.log('loadInstalledList: PyodideModule not ready, cache:', installedCache);
        return [];
      }
    }

    try {
      const installedCode = `
import json
pkgs = []

try:
    from importlib.metadata import distributions
    for d in distributions():
        pkgs.append({'name': d.metadata['Name'], 'version': d.version})
except:
    pass

import sys
for name, mod in sys.modules.items():
    if hasattr(mod, '__version__') and not name.startswith('_'):
        if not any(p['name'].lower() == name.lower() for p in pkgs):
            pkgs.append({'name': name, 'version': str(mod.__version__)})

seen = set()
unique_pkgs = []
for p in pkgs:
    lower = p['name'].lower()
    if lower not in seen:
        seen.add(lower)
        unique_pkgs.append(p)

json.dumps(sorted(unique_pkgs, key=lambda x: x['name'].lower()))
`;
      const result = await window.PyodideModule.run(installedCode);

      if (result && result.error) {
        console.warn('loadInstalledList error:', result.error);
        installedCache = [];
        console.log('loadInstalledList completed (error), cache:', installedCache);
        return [];
      }

      let pkgs = [];
      try {
        const raw = result && result.result;
        if (typeof raw === 'string') {
          pkgs = JSON.parse(raw);
        } else if (Array.isArray(raw)) {
          pkgs = raw;
        }
      } catch (e) {
        console.warn('loadInstalledList parse error:', e);
        pkgs = [];
      }

      installedCache = pkgs;
      console.log('loadInstalledList completed, cache:', installedCache);
      return pkgs;
    } catch (err) {
      console.warn('loadInstalledList failed:', err);
      installedCache = [];
      console.log('loadInstalledList completed (exception), cache:', installedCache);
      return [];
    }
  }

  function destroy() {
    if (container) {
      container.textContent = '';
    }
    container = null;
    searchInput = null;
    installedListEl = null;
    recommendedListEl = null;
    installedCache = null;
    currentlyInstalling = new Set();
  }

  function getInstalledPackageNames() {
    if (!installedCache || !Array.isArray(installedCache)) return [];
    return installedCache.map((p) => p.name);
  }

  return {
    init,
    install,
    loadInstalledList,
    getInstalled: () => installedCache,
    getInstalledPackageNames,
    destroy,
  };
})();

if (typeof window !== 'undefined') {
  window.PackageModule = PackageModule;
}
