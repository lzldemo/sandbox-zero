// Sandbox Zero - Scene Templates
const TemplateModule = (() => {
  let container = null;

  const TEMPLATES = [
    {
      id: 'hello',
      name: 'Hello Python',
      description: 'Get started with basic Python',
      icon: '🐍',
      code: `# Welcome to Sandbox Zero!
# This is a Python sandbox running in your browser.

print("Hello, Sandbox Zero!")

# Try some calculations
result = sum(range(100))
print(f"Sum of 0-99: {result}")
`,
      packages: [],
    },
    {
      id: 'data-analysis',
      name: 'Data Analysis',
      description: 'Explore data with pandas',
      icon: '📊',
      code: `import pandas as pd

# After uploading a CSV file, use:
# df = pd.read_csv('/home/pyodide/your-file.csv')

# Create sample data
df = pd.DataFrame({
    'name': ['Alice', 'Bob', 'Carol'],
    'score': [85, 92, 78],
    'grade': ['B', 'A', 'C']
})

print("Sample DataFrame:")
print(df)
print()
print("Summary statistics:")
print(df.describe())
`,
      packages: ['pandas'],
    },
    {
      id: 'visualization',
      name: 'Visualization',
      description: 'Create charts with matplotlib',
      icon: '📈',
      code: `import matplotlib.pyplot as plt
import numpy as np

# Line chart
x = np.linspace(0, 10, 100)
plt.figure(figsize=(8, 4))
plt.plot(x, np.sin(x), label='sin(x)')
plt.plot(x, np.cos(x), label='cos(x)')
plt.title('Sine and Cosine Waves')
plt.legend()
plt.grid(True, alpha=0.3)
plt.show()
`,
      packages: ['matplotlib', 'numpy'],
    },
    {
      id: 'seaborn',
      name: 'Statistical Plots',
      description: 'Beautiful plots with seaborn',
      icon: '🎨',
      code: `import seaborn as sns
import matplotlib.pyplot as plt
import pandas as pd

# Sample data
data = {
    'category': ['A', 'B', 'C', 'D', 'E'],
    'value': [3.2, 5.8, 4.1, 6.5, 2.9]
}
df = pd.DataFrame(data)

sns.set_style('whitegrid')
plt.figure(figsize=(8, 4))
sns.barplot(x='category', y='value', hue='category', data=df, palette='viridis', legend=False)
plt.title('Bar Plot Example')
plt.tight_layout()
plt.show()
`,
      packages: ['seaborn', 'matplotlib', 'pandas'],
    },
    {
      id: 'numpy',
      name: 'NumPy Basics',
      description: 'Fast array operations',
      icon: '⚡',
      code: `import numpy as np

# Create arrays
a = np.array([1, 2, 3, 4, 5])
b = np.arange(0, 10, 2)

print("Array a:", a)
print("Array b:", b)
print("a + b:", a + b)
print("a * 2:", a * 2)
print("Mean of a:", a.mean())
print("Sum of a:", a.sum())

# Matrix
m = np.random.rand(3, 3)
print()
print("Random 3x3 matrix:")
print(m)
print("Transpose:")
print(m.T)
`,
      packages: ['numpy'],
    },
    {
      id: 'file-processing',
      name: 'File Processing',
      description: 'Work with uploaded files',
      icon: '📁',
      code: `# After uploading files, they are available in /home/pyodide/

import os
import csv

# List files
files = os.listdir('/home/pyodide')
print("Files available:")
for f in files:
    size = os.path.getsize('/home/pyodide/' + f) if os.path.isfile('/home/pyodide/' + f) else 0
    print(f"  {f} ({size} bytes)")

# Example: Read a CSV file
# import pandas as pd
# df = pd.read_csv('/home/pyodide/your-file.csv')
# print(df.head())
`,
      packages: [],
    },
  ];

  function render() {
    if (!container) return;
    container.textContent = '';

    TEMPLATES.forEach((tpl) => {
      const item = document.createElement('div');
      item.className = 'template-item';

      const icon = document.createElement('div');
      icon.className = 'template-icon';
      icon.textContent = tpl.icon;

      const info = document.createElement('div');
      info.className = 'template-info';

      const name = document.createElement('div');
      name.className = 'template-name';
      name.textContent = tpl.name;

      const desc = document.createElement('div');
      desc.className = 'template-description';
      desc.textContent = tpl.description;

      info.appendChild(name);
      info.appendChild(desc);

      const actions = document.createElement('div');
      actions.className = 'template-actions';

      const btn = document.createElement('button');
      btn.className = 'template-load-btn';
      btn.textContent = 'Load';
      btn.title = 'Load this template';
      btn.addEventListener('click', () => loadTemplate(tpl));

      actions.appendChild(btn);
      item.appendChild(icon);
      item.appendChild(info);
      item.appendChild(actions);
      container.appendChild(item);
    });
  }

  async function loadTemplate(tpl) {
    const OutputModule = window.OutputModule;
    const EditorModule = window.EditorModule;
    const PackageModule = window.PackageModule;

    if (!tpl || !EditorModule || typeof EditorModule.setContent !== 'function') {
      return;
    }

    EditorModule.setContent(tpl.code || '');

    if (OutputModule && typeof OutputModule.clear === 'function') {
      OutputModule.clear();
    }
    if (OutputModule && typeof OutputModule.writeSystem === 'function') {
      OutputModule.writeSystem(`Template loaded: ${tpl.name}`, 'info');
    }

    const PREINSTALLED = ['matplotlib', 'numpy', 'pandas', 'seaborn'];

    if (tpl.packages && tpl.packages.length > 0 && PackageModule) {
      for (const pkg of tpl.packages) {
        if (PREINSTALLED.includes(pkg.toLowerCase())) {
          continue;
        }
        try {
          if (typeof PackageModule.install === 'function') {
            await PackageModule.install(pkg);
          }
        } catch (err) {
          if (OutputModule && typeof OutputModule.writeSystem === 'function') {
            OutputModule.writeSystem(`Failed to install ${pkg}: ${err.message || err}`, 'warning');
          }
        }
      }
    }

    if (window.AppState && window.AppState.scenes) {
      window.AppState.scenes.currentId = null;
      window.AppState.scenes.currentName = tpl.name;
      window.AppState.scenes.dirty = false;
    }
  }

  function init() {
    container = document.getElementById('templates-container');
    if (!container) return;
    render();
  }

  function destroy() {
    if (container) {
      container.textContent = '';
    }
    container = null;
  }

  return {
    init,
    loadTemplate,
    destroy,
  };
})();

if (typeof window !== 'undefined') {
  window.TemplateModule = TemplateModule;
}
