// Sandbox Zero - CodeMirror 6 Editor Module
import { EditorState, Compartment } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching } from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { oneDark } from "@codemirror/theme-one-dark";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { autocompletion, completionKeymap } from "@codemirror/autocomplete";

const EditorModule = (() => {
  let view = null;

  const defaultContent = [
    '# Welcome to Sandbox Zero',
    '# Write your Python code below and press Ctrl+Enter to run',
    '',
    'print("Hello, Sandbox Zero!")'
  ].join('\n');

  const runKeymap = keymap.of([
    {
      key: 'Ctrl-Enter',
      run: () => {
        window.dispatchEvent(new CustomEvent('sandbox:run'));
        return true;
      }
    },
    {
      key: 'Cmd-Enter',
      run: () => {
        window.dispatchEvent(new CustomEvent('sandbox:run'));
        return true;
      }
    }
  ]);

  // DOM-level keydown handler - uses capture phase to override CodeMirror's
  // internal key handling, ensuring Ctrl+Enter / Shift+Enter reliably triggers code run
  const keydownHandler = (e) => {
    // Ctrl+Enter / Cmd+Enter
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('sandbox:run'));
      return false;
    }
    // Shift+Enter
    if (e.shiftKey && e.key === 'Enter') {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('sandbox:run'));
      return false;
    }
    // Ctrl+S / Cmd+S - save scene
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('sandbox:save'));
      return false;
    }
  };

  async function init(container) {
    if (!container) {
      console.error('EditorModule.init: container is null or undefined');
      return false;
    }

    try {
      const state = EditorState.create({
        doc: defaultContent,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          history(),
          bracketMatching(),
          python(),
          autocompletion(),
          oneDark,
          keymap.of([
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
            ...completionKeymap
          ]),
          runKeymap,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && window.AppState) {
              window.AppState.editor.content = view.state.doc.toString();
              // Mark scene as dirty
              if (window.AppState.scenes) {
                window.AppState.scenes.dirty = true;
                if (window.SceneModule && typeof window.SceneModule.updateStatusBar === 'function') {
                  window.SceneModule.updateStatusBar();
                }
              }
            }
          })
        ]
      });

      view = new EditorView({
        state: state,
        parent: container
      });

      // Bind Ctrl+Enter/Cmd+Enter/Shift+Enter at DOM level (capture phase)
      // to ensure the shortcut fires regardless of CodeMirror's internal key handling
      view.dom.addEventListener('keydown', keydownHandler, true);

      if (window.AppState) {
        if (!window.AppState.editor) {
          window.AppState.editor = {};
        }
        window.AppState.editor.content = defaultContent;
      }

      console.log('Editor initialized successfully');
      return true;
    } catch (err) {
      console.error('EditorModule.init failed:', err);
      return false;
    }
  }

  function getContent() {
    if (!view) {
      return '';
    }
    return view.state.doc.toString();
  }

  function setContent(text) {
    if (!view) {
      return;
    }
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text }
    });
  }

  function destroy() {
    if (view) {
      view.destroy();
      view = null;
    }
  }

  return { init, getContent, setContent, destroy };
})();

window.EditorModule = EditorModule;
