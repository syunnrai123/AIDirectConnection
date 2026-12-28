import { CATEGORIES, PRESETS } from './presets.js';
import {
  STORAGE_KEY,
  normalizeState,
  normalizeUrl,
  validateEntryInput,
  getEntryKey,
  getCategoryEntries,
  togglePresetVisibility,
  toggleCustomVisibility,
  updatePresetEntry,
  resetPresetEntry,
  addCustomEntry,
  updateCustomEntry,
  deleteCustomEntry,
  moveEntry,
  moveEntryBy
} from './core.js';

const storageArea = globalThis.chrome?.storage?.local;
const categoriesElement = document.querySelector('#categories');
const manageToggle = document.querySelector('#manage-toggle');
const manageHelp = document.querySelector('#manage-help');
const emptyState = document.querySelector('#empty-state');
const emptyManageButton = document.querySelector('#empty-manage');
const noticeElement = document.querySelector('#notice');
const entryDialog = document.querySelector('#entry-dialog');
const entryForm = document.querySelector('#entry-form');
const entryDialogTitle = document.querySelector('#entry-dialog-title');
const entryDialogEyebrow = document.querySelector('#entry-dialog .dialog-eyebrow');
const entryName = document.querySelector('#entry-name');
const entryUrl = document.querySelector('#entry-url');
const entryCategory = document.querySelector('#entry-category');
const entryError = document.querySelector('#entry-error');
const deleteDialog = document.querySelector('#delete-dialog');
const deleteMessage = document.querySelector('#delete-message');

let state = normalizeState(null);
let managing = false;
let editingKey = null;
let deletingId = null;
let dragKey = null;
let dragCategory = null;
let noticeTimer = null;
let saveQueue = Promise.resolve();

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function getMonogram(name) {
  return name.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() || 'A';
}

function showNotice(message) {
  window.clearTimeout(noticeTimer);
  noticeElement.textContent = message;
  noticeElement.hidden = false;
  noticeTimer = window.setTimeout(() => {
    noticeElement.hidden = true;
  }, 1800);
}

async function commit(nextState, message = '已保存') {
  state = nextState;
  render();
  showNotice(message);

  if (!storageArea) return;

  saveQueue = saveQueue
    .catch(() => {})
    .then(() => storageArea.set({ [STORAGE_KEY]: state }));

  try {
    await saveQueue;
  } catch {
    showNotice('保存失败，请重试');
  }
}

function renderEntry(entry, index, total) {
  const key = getEntryKey(entry);
  const domain = getDomain(entry.url);
  const icon = entry.source === 'preset'
    ? `<svg viewBox="0 0 32 32" aria-hidden="true"><use href="${escapeHtml(entry.icon)}"></use></svg>`
    : `<span class="monogram" aria-hidden="true">${escapeHtml(getMonogram(entry.name))}</span>`;
  const actions = managing
    ? `
      <div class="entry-actions">
        <button class="drag-handle" type="button" draggable="true" data-action="drag" data-key="${escapeHtml(key)}" aria-label="拖动${escapeHtml(entry.name)}排序" title="拖动排序">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="6" r="1"></circle><circle cx="15" cy="6" r="1"></circle><circle cx="9" cy="12" r="1"></circle><circle cx="15" cy="12" r="1"></circle><circle cx="9" cy="18" r="1"></circle><circle cx="15" cy="18" r="1"></circle></svg>
        </button>
        <button class="action-button" type="button" data-action="move-up" data-key="${escapeHtml(key)}" aria-label="上移${escapeHtml(entry.name)}" title="上移" ${index === 0 ? 'disabled' : ''}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6"></path></svg>
        </button>
        <button class="action-button" type="button" data-action="move-down" data-key="${escapeHtml(key)}" aria-label="下移${escapeHtml(entry.name)}" title="下移" ${index === total - 1 ? 'disabled' : ''}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6"></path></svg>
        </button>
        <label class="switch">
          <input type="checkbox" data-action="toggle" data-key="${escapeHtml(key)}" ${entry.visible ? 'checked' : ''} aria-label="显示${escapeHtml(entry.name)}">
          <span class="switch-track" aria-hidden="true"></span>
        </label>
        ${entry.source === 'custom' ? `
          <button class="action-button" type="button" data-action="edit" data-key="${escapeHtml(key)}" aria-label="编辑${escapeHtml(entry.name)}" title="编辑">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"></path></svg>
          </button>
          <button class="action-button delete-action" type="button" data-action="delete" data-key="${escapeHtml(key)}" aria-label="删除${escapeHtml(entry.name)}" title="删除">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"></path></svg>
          </button>
        ` : `
          <button class="action-button" type="button" data-action="edit" data-key="${escapeHtml(key)}" aria-label="编辑${escapeHtml(entry.name)}" title="编辑">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"></path></svg>
          </button>
          ${entry.isModified ? `
            <button class="action-button" type="button" data-action="reset-preset" data-key="${escapeHtml(key)}" aria-label="恢复${escapeHtml(entry.name)}默认设置" title="恢复默认">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path><path d="M3 3v5h5"></path></svg>
            </button>
          ` : ''}
        `}
      </div>
    `
    : '';

  return `
    <article class="entry-card${entry.visible ? '' : ' is-hidden'}" data-key="${escapeHtml(key)}">
      <a class="entry-link" href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开${escapeHtml(entry.name)}">
        <span class="entry-icon">${icon}</span>
        <span class="entry-copy">
          <span class="entry-name">${escapeHtml(entry.name)}</span>
          <span class="entry-domain">${escapeHtml(domain)}</span>
        </span>
        <svg class="entry-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"></path></svg>
      </a>
      ${actions}
    </article>
  `;
}

function render() {
  document.body.classList.toggle('is-managing', managing);
  manageToggle.setAttribute('aria-pressed', String(managing));
  manageToggle.querySelector('span').textContent = managing ? '完成' : '管理';
  manageHelp.hidden = !managing;

  let totalVisible = 0;

  categoriesElement.innerHTML = CATEGORIES.map((category) => {
    const allEntries = getCategoryEntries(state, category.id);
    const entries = managing ? allEntries : allEntries.filter((entry) => entry.visible);
    totalVisible += entries.length;

    return `
      <section class="category-section" data-od-id="category-${category.id}" data-category="${category.id}" aria-labelledby="category-${category.id}-title">
        <div class="category-header">
          <div class="category-title">
            <h2 id="category-${category.id}-title">${category.label}</h2>
            <span class="category-count">${entries.length} 个入口</span>
          </div>
          ${managing ? `
            <button class="add-entry-button" type="button" data-action="add" data-category="${category.id}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>
              添加入口
            </button>
          ` : ''}
        </div>
        <div class="entry-grid">
          ${entries.length
            ? entries.map((entry, index) => renderEntry(entry, index, entries.length)).join('')
            : `<p class="category-empty">${managing ? '该分类还没有入口。' : '该分类暂无可见入口。'}</p>`}
        </div>
      </section>
    `;
  }).join('');

  emptyState.hidden = managing || totalVisible > 0;
}

function findCard(key) {
  return [...categoriesElement.querySelectorAll('.entry-card')]
    .find((card) => card.dataset.key === key) || null;
}

function focusAction(key, action) {
  const card = findCard(key);
  const target = card?.querySelector(`[data-action="${action}"]`);
  target?.focus();
}

function findEntry(key) {
  for (const category of CATEGORIES) {
    const entry = getCategoryEntries(state, category.id).find((item) => getEntryKey(item) === key);
    if (entry) return entry;
  }
  return null;
}

function openEntryDialog(categoryId, entry = null) {
  editingKey = entry ? getEntryKey(entry) : null;
  const editingPreset = entry?.source === 'preset';
  entryDialogEyebrow.textContent = editingPreset ? '预设入口' : '自定义入口';
  entryDialogTitle.textContent = entry ? '编辑 AI 网站' : '添加 AI 网站';
  entryName.value = entry?.name || '';
  entryUrl.value = entry?.url || '';
  entryCategory.value = entry?.category || categoryId;
  entryCategory.disabled = editingPreset;
  entryError.hidden = true;
  entryName.removeAttribute('aria-invalid');
  entryUrl.removeAttribute('aria-invalid');
  entryCategory.removeAttribute('aria-invalid');
  entryDialog.showModal();
  entryName.focus();
}

function closeEntryDialog() {
  entryDialog.close();
  editingKey = null;
  entryCategory.disabled = false;
}

function showFormError(message, field) {
  entryError.textContent = message;
  entryError.hidden = false;
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  }
}

function clearDragState() {
  dragKey = null;
  dragCategory = null;
  for (const card of categoriesElement.querySelectorAll('.entry-card')) {
    card.classList.remove('is-dragging', 'drop-before', 'drop-after');
  }
}

categoriesElement.addEventListener('click', (event) => {
  const control = event.target.closest('button[data-action], input[data-action="toggle"]');
  if (!control) return;

  const { action, key } = control.dataset;
  const section = control.closest('.category-section');
  const categoryId = section?.dataset.category;

  if (action === 'add') {
    openEntryDialog(categoryId);
    return;
  }

  if (action === 'move-up' || action === 'move-down') {
    const direction = action === 'move-up' ? -1 : 1;
    void commit(moveEntryBy(state, categoryId, key, direction), '顺序已更新');
    requestAnimationFrame(() => focusAction(key, action));
    return;
  }

  if (action === 'toggle') {
    const entry = findEntry(key);
    if (!entry) return;
    const nextState = entry.source === 'preset'
      ? togglePresetVisibility(state, entry.id)
      : toggleCustomVisibility(state, entry.id);
    void commit(nextState, entry.visible ? '入口已隐藏' : '入口已显示');
    requestAnimationFrame(() => focusAction(key, 'toggle'));
    return;
  }

  if (action === 'edit') {
    const entry = findEntry(key);
    if (entry) openEntryDialog(entry.category, entry);
    return;
  }

  if (action === 'reset-preset') {
    const entry = findEntry(key);
    if (entry?.source !== 'preset') return;
    void commit(resetPresetEntry(state, entry.id), '已恢复默认');
    return;
  }

  if (action === 'delete') {
    const entry = findEntry(key);
    if (entry?.source !== 'custom') return;
    deletingId = entry.id;
    deleteMessage.textContent = `“${entry.name}”将从${CATEGORIES.find((category) => category.id === entry.category).label}分类中移除。`;
    deleteDialog.showModal();
  }
});

categoriesElement.addEventListener('dragstart', (event) => {
  if (!managing) return;
  const handle = event.target.closest('.drag-handle');
  const card = event.target.closest('.entry-card');
  if (!handle || !card) {
    event.preventDefault();
    return;
  }

  dragKey = card.dataset.key;
  dragCategory = card.closest('.category-section').dataset.category;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', dragKey);
  card.classList.add('is-dragging');
  event.dataTransfer.setDragImage(card, 24, 24);
});

categoriesElement.addEventListener('dragover', (event) => {
  if (!managing || !dragKey) return;
  const card = event.target.closest('.entry-card');
  const section = event.target.closest('.category-section');
  if (!card || !section || section.dataset.category !== dragCategory || card.dataset.key === dragKey) return;

  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const rect = card.getBoundingClientRect();
  const placement = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

  for (const item of categoriesElement.querySelectorAll('.entry-card')) {
    item.classList.remove('drop-before', 'drop-after');
  }
  card.classList.add(`drop-${placement}`);
});

categoriesElement.addEventListener('drop', (event) => {
  if (!managing || !dragKey) return;
  const card = event.target.closest('.entry-card');
  const section = event.target.closest('.category-section');
  if (!card || !section || section.dataset.category !== dragCategory) return;

  event.preventDefault();
  const placement = card.classList.contains('drop-after') ? 'after' : 'before';
  const nextState = moveEntry(state, dragCategory, dragKey, card.dataset.key, placement);
  clearDragState();
  void commit(nextState, '顺序已更新');
});

categoriesElement.addEventListener('dragend', clearDragState);

manageToggle.addEventListener('click', () => {
  managing = !managing;
  clearDragState();
  render();
});

emptyManageButton.addEventListener('click', () => {
  managing = true;
  render();
  manageToggle.focus();
});

document.querySelector('#close-entry-dialog').addEventListener('click', closeEntryDialog);
document.querySelector('#cancel-entry').addEventListener('click', closeEntryDialog);

entryDialog.addEventListener('close', () => {
  editingKey = null;
  entryCategory.disabled = false;
});

entryForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const input = {
    name: entryName.value,
    url: entryUrl.value,
    category: entryCategory.value
  };
  const validated = validateEntryInput(input);

  if (!validated.ok) {
    const field = !input.name.trim() || input.name.trim().length > 40
      ? entryName
      : !normalizeUrl(input.url)
        ? entryUrl
        : entryCategory;
    showFormError(validated.error, field);
    return;
  }

  const editingEntry = editingKey ? findEntry(editingKey) : null;
  if (editingKey && !editingEntry) return;

  const nextState = editingEntry?.source === 'preset'
    ? updatePresetEntry(state, editingEntry.id, validated.value)
    : editingEntry
      ? updateCustomEntry(state, editingEntry.id, validated.value)
      : addCustomEntry(state, validated.value);
  const message = editingEntry ? '入口已更新' : '入口已添加';
  closeEntryDialog();
  void commit(nextState, message);
});

document.querySelector('#cancel-delete').addEventListener('click', () => {
  deleteDialog.close();
  deletingId = null;
});

document.querySelector('#confirm-delete').addEventListener('click', () => {
  if (!deletingId) return;
  const nextState = deleteCustomEntry(state, deletingId);
  deletingId = null;
  deleteDialog.close();
  void commit(nextState, '入口已删除');
});

deleteDialog.addEventListener('close', () => {
  deletingId = null;
});

render();

if (storageArea) {
  storageArea.get(STORAGE_KEY).then((data) => {
    state = normalizeState(data[STORAGE_KEY], PRESETS);
    render();
    document.body.dataset.ready = 'true';
  }).catch(() => {
    showNotice('读取设置失败，已使用默认配置');
    document.body.dataset.ready = 'true';
  });
} else {
  showNotice('请在浏览器扩展中打开以保存设置');
  document.body.dataset.ready = 'true';
}
