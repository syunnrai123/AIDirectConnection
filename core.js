import { CATEGORIES, PRESETS } from './presets.js';

export const STORAGE_KEY = 'aiDirectConnectionSettings';
export const SCHEMA_VERSION = 2;

const CATEGORY_IDS = new Set(CATEGORIES.map((category) => category.id));
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  return structuredClone(value);
}

export function createId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `custom-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeUrl(input) {
  if (typeof input !== 'string') return null;

  let value = input.trim();
  if (!value) return null;
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) {
    value = `https://${value}`;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    if (url.href.length > 2048) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function validateEntryInput(input) {
  if (!isRecord(input)) {
    return { ok: false, error: '请输入有效的入口信息。' };
  }

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const url = normalizeUrl(input.url);
  const category = input.category;

  if (!name) return { ok: false, error: '请输入网站名称。' };
  if (name.length > 40) return { ok: false, error: '网站名称不能超过 40 个字符。' };
  if (!url) return { ok: false, error: '请输入有效的 http 或 https 网址。' };
  if (!CATEGORY_IDS.has(category)) return { ok: false, error: '请选择国内或国外分类。' };

  return { ok: true, value: { name, url, category } };
}

export function createDefaultState(presets = PRESETS) {
  const entryOrder = Object.fromEntries(
    CATEGORIES.map((category) => [
      category.id,
      presets
        .filter((preset) => preset.category === category.id)
        .map((preset) => `preset:${preset.id}`)
    ])
  );

  return {
    schemaVersion: SCHEMA_VERSION,
    hiddenPresetIds: [],
    presetOverrides: {},
    entryOrder,
    customEntries: []
  };
}

function normalizeCustomEntries(rawEntries) {
  if (!Array.isArray(rawEntries)) return [];

  const entries = [];
  const seenIds = new Set();

  for (const raw of rawEntries) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !SAFE_ID.test(raw.id)) continue;
    if (seenIds.has(raw.id)) continue;

    const validated = validateEntryInput(raw);
    if (!validated.ok) continue;

    seenIds.add(raw.id);
    entries.push({
      id: raw.id,
      ...validated.value,
      visible: raw.visible !== false
    });
  }

  return entries;
}

function normalizePresetOverrides(rawOverrides, presets = PRESETS) {
  if (!isRecord(rawOverrides)) return {};

  const overrides = {};
  for (const preset of presets) {
    const raw = rawOverrides[preset.id];
    if (!isRecord(raw)) continue;
    const validated = validateEntryInput({
      name: raw.name,
      url: raw.url,
      category: preset.category
    });
    if (!validated.ok) continue;
    overrides[preset.id] = {
      name: validated.value.name,
      url: validated.value.url
    };
  }
  return overrides;
}

export function normalizeState(raw, presets = PRESETS) {
  const defaults = createDefaultState(presets);
  if (!isRecord(raw)) return defaults;

  const presetIds = new Set(presets.map((preset) => preset.id));
  const hiddenPresetIds = Array.isArray(raw.hiddenPresetIds)
    ? [...new Set(raw.hiddenPresetIds.filter((id) => typeof id === 'string' && presetIds.has(id)))]
    : [];
  const presetOverrides = normalizePresetOverrides(raw.presetOverrides, presets);
  const customEntries = normalizeCustomEntries(raw.customEntries);
  const validKeys = new Set([
    ...presets.map((preset) => `preset:${preset.id}`),
    ...customEntries.map((entry) => `custom:${entry.id}`)
  ]);

  const entryOrder = {};
  for (const category of CATEGORIES) {
    const savedOrder = isRecord(raw.entryOrder) && Array.isArray(raw.entryOrder[category.id])
      ? raw.entryOrder[category.id]
      : [];
    const order = [];
    const seen = new Set();

    for (const key of savedOrder) {
      if (typeof key !== 'string' || !validKeys.has(key) || seen.has(key)) continue;
      const entry = key.startsWith('preset:')
        ? presets.find((preset) => `preset:${preset.id}` === key)
        : customEntries.find((item) => `custom:${item.id}` === key);
      if (entry?.category !== category.id) continue;
      seen.add(key);
      order.push(key);
    }

    for (const preset of presets) {
      const key = `preset:${preset.id}`;
      if (preset.category === category.id && !seen.has(key)) {
        seen.add(key);
        order.push(key);
      }
    }

    for (const entry of customEntries) {
      const key = `custom:${entry.id}`;
      if (entry.category === category.id && !seen.has(key)) {
        seen.add(key);
        order.push(key);
      }
    }

    entryOrder[category.id] = order;
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    hiddenPresetIds,
    presetOverrides,
    entryOrder,
    customEntries
  };
}

export function getEntryKey(entry) {
  return `${entry.source}:${entry.id}`;
}

export function getCategoryEntries(state, categoryId, presets = PRESETS) {
  if (!CATEGORY_IDS.has(categoryId)) return [];

  const hidden = new Set(state.hiddenPresetIds);
  const entries = [
    ...presets
      .filter((preset) => preset.category === categoryId)
      .map((preset) => {
        const override = state.presetOverrides?.[preset.id];
        return {
          ...preset,
          ...(override || {}),
          source: 'preset',
          isModified: Boolean(override),
          visible: !hidden.has(preset.id)
        };
      }),
    ...state.customEntries
      .filter((entry) => entry.category === categoryId)
      .map((entry) => ({
        ...entry,
        source: 'custom',
        icon: null
      }))
  ];

  const byKey = new Map(entries.map((entry) => [getEntryKey(entry), entry]));
  const ordered = [];
  const seen = new Set();

  for (const key of state.entryOrder[categoryId] || []) {
    const entry = byKey.get(key);
    if (!entry || seen.has(key)) continue;
    seen.add(key);
    ordered.push(entry);
  }

  for (const entry of entries) {
    const key = getEntryKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    ordered.push(entry);
  }

  return ordered;
}

export function getVisibleCategoryEntries(state, categoryId, presets = PRESETS) {
  return getCategoryEntries(state, categoryId, presets).filter((entry) => entry.visible);
}

export function togglePresetVisibility(state, presetId) {
  if (!PRESETS.some((preset) => preset.id === presetId)) return state;

  const next = clone(state);
  const hidden = new Set(next.hiddenPresetIds);
  if (hidden.has(presetId)) hidden.delete(presetId);
  else hidden.add(presetId);
  next.hiddenPresetIds = [...hidden];
  return next;
}

export function updatePresetEntry(state, presetId, input) {
  const preset = PRESETS.find((item) => item.id === presetId);
  if (!preset) return state;

  const validated = validateEntryInput({
    name: input?.name,
    url: input?.url,
    category: preset.category
  });
  if (!validated.ok) return state;

  const next = clone(state);
  next.presetOverrides[presetId] = {
    name: validated.value.name,
    url: validated.value.url
  };
  return next;
}

export function resetPresetEntry(state, presetId) {
  if (!PRESETS.some((item) => item.id === presetId) || !state.presetOverrides?.[presetId]) return state;

  const next = clone(state);
  delete next.presetOverrides[presetId];
  return next;
}

export function toggleCustomVisibility(state, customId) {
  if (!state.customEntries.some((entry) => entry.id === customId)) return state;

  const next = clone(state);
  const entry = next.customEntries.find((item) => item.id === customId);
  entry.visible = !entry.visible;
  return next;
}

function removeKeyFromOrders(state, key) {
  for (const category of CATEGORIES) {
    state.entryOrder[category.id] = state.entryOrder[category.id].filter((item) => item !== key);
  }
}

export function addCustomEntry(state, input, id = createId()) {
  const validated = validateEntryInput(input);
  if (!validated.ok || !SAFE_ID.test(id)) return state;
  if (state.customEntries.some((entry) => entry.id === id)) return state;

  const next = clone(state);
  next.customEntries.push({
    id,
    ...validated.value,
    visible: true
  });
  next.entryOrder[validated.value.category].push(`custom:${id}`);
  return next;
}

export function updateCustomEntry(state, customId, input) {
  const validated = validateEntryInput(input);
  const existing = state.customEntries.find((entry) => entry.id === customId);
  if (!validated.ok || !existing) return state;

  const next = clone(state);
  const entry = next.customEntries.find((item) => item.id === customId);
  const key = `custom:${customId}`;
  const categoryChanged = entry.category !== validated.value.category;

  Object.assign(entry, validated.value);
  if (categoryChanged) {
    removeKeyFromOrders(next, key);
    next.entryOrder[validated.value.category].push(key);
  }

  return next;
}

export function deleteCustomEntry(state, customId) {
  if (!state.customEntries.some((entry) => entry.id === customId)) return state;

  const next = clone(state);
  next.customEntries = next.customEntries.filter((entry) => entry.id !== customId);
  removeKeyFromOrders(next, `custom:${customId}`);
  return next;
}

export function moveEntry(state, categoryId, sourceKey, targetKey, placement = 'before') {
  if (!CATEGORY_IDS.has(categoryId) || sourceKey === targetKey) return state;
  if (placement !== 'before' && placement !== 'after') return state;

  const orderedKeys = getCategoryEntries(state, categoryId).map(getEntryKey);
  const sourceIndex = orderedKeys.indexOf(sourceKey);
  const targetIndex = orderedKeys.indexOf(targetKey);
  if (sourceIndex < 0 || targetIndex < 0) return state;

  const next = clone(state);
  const keys = [...orderedKeys];
  keys.splice(sourceIndex, 1);
  const insertionIndex = keys.indexOf(targetKey) + (placement === 'after' ? 1 : 0);
  keys.splice(insertionIndex, 0, sourceKey);
  next.entryOrder[categoryId] = keys;
  return next;
}

export function moveEntryBy(state, categoryId, key, direction) {
  if (direction !== -1 && direction !== 1) return state;

  const orderedKeys = getCategoryEntries(state, categoryId).map(getEntryKey);
  const index = orderedKeys.indexOf(key);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= orderedKeys.length) return state;

  const next = clone(state);
  const keys = [...orderedKeys];
  [keys[index], keys[targetIndex]] = [keys[targetIndex], keys[index]];
  next.entryOrder[categoryId] = keys;
  return next;
}
