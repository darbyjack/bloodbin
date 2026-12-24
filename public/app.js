const editor = document.querySelector('#editor');
const viewer = document.querySelector('#viewer');
const viewText = document.querySelector('#view-text');
const gutter = document.querySelector('#gutter');
const status = document.querySelector('#status');
const save = document.querySelector('#save');
const copyRaw = document.querySelector('#copy-raw');
const copyRawLink = document.querySelector('#copy-raw-link');
const newPaste = document.querySelector('#new');
const theme = document.querySelector('#theme');
const fileName = document.querySelector('#file-name');
const count = document.querySelector('#char-count');
const unsaved = document.querySelector('#unsaved');
const mode = document.querySelector('#mode');
const subtitle = document.querySelector('#subtitle');
const maxBytes = 256 * 1024;
let pasteKey = '';
let savedText = '';
let saving = false;

function lineCount(text) {
  let count = 1;
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') count += 1;
  return count;
}
function setStatus(text) { status.textContent = text; }
function sync() {
  const lines = lineCount(editor.value);
  gutter.textContent = Array.from({ length: lines }, (_, i) => String(i + 1)).join('\n');
  count.textContent = `${editor.value.length.toLocaleString()} chars`;
  const dirty = editor.value !== savedText;
  unsaved.classList.toggle('on', dirty);
  unsaved.setAttribute('aria-label', dirty ? 'Unsaved changes' : 'No unsaved changes');
  copyRaw.disabled = !pasteKey;
  copyRawLink.disabled = !pasteKey;
  save.disabled = saving;
  save.innerHTML = pasteKey ? 'Copy link <span aria-hidden="true">↗</span>' : 'Save paste <span aria-hidden="true">↗</span>';
}
function setEditing(text = '') {
  pasteKey = '';
  savedText = '';
  editor.value = text;
  editor.hidden = false;
  viewer.hidden = true;
  fileName.textContent = 'untitled.txt';
  mode.textContent = 'A small place for text';
  subtitle.textContent = 'A note, a snippet, a thought. Paste it here and pass along the link.';
  setStatus('Ready when you are.');
  sync();
  editor.focus();
}
function setViewing(key, text) {
  pasteKey = key;
  savedText = text;
  editor.value = text;
  viewer.classList.toggle('trailing-newline', text.endsWith('\n'));
  viewText.textContent = text;
  editor.hidden = true;
  viewer.hidden = false;
  fileName.textContent = `${key}.txt`;
  mode.textContent = 'A note, kept in one place';
  subtitle.textContent = 'A little piece of text, ready to read or pass along.';
  setStatus('Saved. Link is ready to share.');
  sync();
}
async function loadPaste(key) {
  setStatus('Opening paste…');
  try {
    const response = await fetch(`/documents/${encodeURIComponent(key)}`, { headers: { accept: 'text/plain' } });
    if (!response.ok) throw new Error(response.status === 404 ? 'That paste could not be found.' : 'Could not open this paste.');
    setViewing(key, await response.text());
  } catch (error) {
    setEditing();
    setStatus(error.message || 'Could not open this paste.');
  }
}
async function savePaste() {
  if (saving) return;
  if (new TextEncoder().encode(editor.value).byteLength > maxBytes) {
    setStatus('This paste is over the 256 KiB limit.');
    return;
  }
  saving = true;
  save.disabled = true;
  setStatus('Saving…');
  try {
    const response = await fetch('/documents', {
      method: 'POST',
      headers: { 'content-type': 'text/plain; charset=utf-8' },
      body: editor.value,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not save this paste.');
    history.replaceState(null, '', `/${result.key}`);
    setViewing(result.key, editor.value);
  } catch (error) {
    setStatus(error.message || 'Could not save this paste.');
  } finally {
    saving = false;
    sync();
  }
}
async function copy(value, label) {
  try {
    await navigator.clipboard.writeText(value);
    setStatus(`${label} copied.`);
  } catch {
    setStatus('Clipboard access was blocked. Select and copy the text instead.');
  }
}

editor.addEventListener('input', () => { sync(); setStatus('Unsaved changes.'); });
editor.addEventListener('scroll', () => { gutter.scrollTop = editor.scrollTop; });
viewer.addEventListener('scroll', () => { gutter.scrollTop = viewer.scrollTop; });
save.addEventListener('click', () => pasteKey ? copy(location.href, 'Link') : savePaste());
newPaste.addEventListener('click', () => { history.replaceState(null, '', '/'); setEditing(); });
copyRaw.addEventListener('click', () => copy(savedText, 'Text'));
copyRawLink.addEventListener('click', () => copy(`${location.origin}/raw/${pasteKey}`, 'Raw link'));
theme.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('paste-theme', next);
});
document.addEventListener('keydown', (event) => {
  const mod = event.metaKey || event.ctrlKey;
  if (mod && event.key.toLowerCase() === 's') { event.preventDefault(); savePaste(); }
  if (mod && event.key === 'Enter') { event.preventDefault(); savePaste(); }
  if (mod && event.shiftKey && event.key.toLowerCase() === 'c' && pasteKey) {
    event.preventDefault();
    copy(location.href, 'Link');
  }
  if (mod && event.key.toLowerCase() === 'n') { event.preventDefault(); history.replaceState(null, '', '/'); setEditing(); }
});

const storedTheme = localStorage.getItem('paste-theme');
if (storedTheme === 'dark' || storedTheme === 'light') document.documentElement.dataset.theme = storedTheme;
else if (matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.dataset.theme = 'dark';

const pathKey = location.pathname.slice(1).replace(/\/$/, '');
if (/^[0-9a-f]{32}$/.test(pathKey)) loadPaste(pathKey);
else setEditing();
