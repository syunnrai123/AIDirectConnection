import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, PRESETS } from '../presets.js';
import {
  STORAGE_KEY,
  createDefaultState,
  normalizeState,
  normalizeUrl,
  validateEntryInput,
  getEntryKey,
  getCategoryEntries,
  getVisibleCategoryEntries,
  togglePresetVisibility,
  toggleCustomVisibility,
  updatePresetEntry,
  resetPresetEntry,
  addCustomEntry,
  updateCustomEntry,
  deleteCustomEntry,
  moveEntry,
  moveEntryBy
} from '../core.js';

test('默认状态包含国内和国外各 8 个预设入口', () => {
  const state = createDefaultState();
  assert.equal(state.schemaVersion, 2);
  assert.equal(state.hiddenPresetIds.length, 0);
  assert.deepEqual(state.presetOverrides, {});
  assert.equal(state.customEntries.length, 0);

  for (const category of CATEGORIES) {
    const entries = getCategoryEntries(state, category.id);
    assert.equal(entries.length, 8);
    assert.ok(entries.every((entry) => entry.source === 'preset' && entry.visible));
  }
});

test('URL 校验补全协议并拒绝危险或无效协议', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl(' https://example.com/path '), 'https://example.com/path');
  assert.equal(normalizeUrl('http://localhost:3000'), 'http://localhost:3000/');
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
  assert.equal(normalizeUrl('file:///C:/Windows'), null);
  assert.equal(normalizeUrl('https://user:password@example.com'), null);
  assert.equal(normalizeUrl(''), null);
});

test('入口输入校验要求名称、网址和有效分类', () => {
  assert.equal(validateEntryInput({ name: '', url: 'example.com', category: 'domestic' }).ok, false);
  assert.equal(validateEntryInput({ name: '测试', url: 'javascript:alert(1)', category: 'domestic' }).ok, false);
  assert.equal(validateEntryInput({ name: '测试', url: 'example.com', category: 'other' }).ok, false);

  const result = validateEntryInput({ name: ' 测试网站 ', url: 'example.com', category: 'overseas' });
  assert.deepEqual(result, {
    ok: true,
    value: { name: '测试网站', url: 'https://example.com/', category: 'overseas' }
  });
});

test('存储归一化过滤损坏数据并合并新增预设', () => {
  const raw = {
    schemaVersion: 0,
    hiddenPresetIds: ['chatgpt', 'missing'],
    presetOverrides: {
      tongyi: { name: '自定义通义', url: 'example.com/qwen' },
      chatgpt: { name: '', url: 'javascript:alert(1)' },
      missing: { name: '无效预设', url: 'example.com' }
    },
    customEntries: [
      { id: 'custom-1', name: '测试', url: 'example.com', category: 'domestic', visible: false },
      { id: 'bad id', name: '无效', url: 'example.com', category: 'domestic' },
      { id: 'custom-2', name: '无效网址', url: 'javascript:alert(1)', category: 'domestic' }
    ],
    entryOrder: {
      domestic: ['custom:custom-1', 'preset:tongyi', 'preset:missing'],
      overseas: []
    }
  };

  const state = normalizeState(raw);
  assert.deepEqual(state.hiddenPresetIds, ['chatgpt']);
  assert.deepEqual(state.presetOverrides, {
    tongyi: { name: '自定义通义', url: 'https://example.com/qwen' }
  });
  assert.equal(state.customEntries.length, 1);
  assert.equal(state.customEntries[0].visible, false);
  assert.equal(state.entryOrder.domestic[0], 'custom:custom-1');
  assert.equal(state.entryOrder.domestic[1], 'preset:tongyi');
  assert.equal(state.entryOrder.domestic.filter((key) => key === 'preset:tongyi').length, 1);
  assert.equal(state.entryOrder.overseas.length, PRESETS.filter((preset) => preset.category === 'overseas').length);
});

test('自定义入口可添加、编辑、切换分类和删除', () => {
  let state = createDefaultState();
  state = addCustomEntry(state, { name: '我的 AI', url: 'example.com', category: 'domestic' }, 'custom-1');

  let entry = getCategoryEntries(state, 'domestic').find((item) => getEntryKey(item) === 'custom:custom-1');
  assert.equal(entry.name, '我的 AI');
  assert.equal(entry.url, 'https://example.com/');
  assert.equal(state.entryOrder.domestic.at(-1), 'custom:custom-1');

  state = updateCustomEntry(state, 'custom-1', { name: '我的 AI 2', url: 'https://example.org/chat', category: 'overseas' });
  assert.equal(getCategoryEntries(state, 'domestic').some((item) => item.id === 'custom-1'), false);
  assert.equal(state.entryOrder.overseas.at(-1), 'custom:custom-1');
  entry = getCategoryEntries(state, 'overseas').find((item) => item.id === 'custom-1');
  assert.equal(entry.name, '我的 AI 2');
  assert.equal(entry.url, 'https://example.org/chat');

  state = deleteCustomEntry(state, 'custom-1');
  assert.equal(state.customEntries.length, 0);
  assert.equal(state.entryOrder.overseas.includes('custom:custom-1'), false);
});

test('预设入口可修改名称和链接并恢复默认', () => {
  let state = createDefaultState();
  state = updatePresetEntry(state, 'tongyi', {
    name: '我的通义',
    url: 'example.com/chat',
    category: 'overseas'
  });

  let entry = getCategoryEntries(state, 'domestic').find((item) => item.id === 'tongyi');
  assert.equal(entry.name, '我的通义');
  assert.equal(entry.url, 'https://example.com/chat');
  assert.equal(entry.category, 'domestic');
  assert.equal(entry.source, 'preset');
  assert.equal(entry.isModified, true);
  assert.deepEqual(state.presetOverrides.tongyi, {
    name: '我的通义',
    url: 'https://example.com/chat'
  });

  state = resetPresetEntry(state, 'tongyi');
  entry = getCategoryEntries(state, 'domestic').find((item) => item.id === 'tongyi');
  assert.equal(entry.name, '通义千问');
  assert.equal(entry.url, 'https://www.qianwen.com/');
  assert.equal(entry.isModified, false);
  assert.deepEqual(state.presetOverrides, {});
});

test('预设和自定义入口的显示开关互不影响', () => {
  let state = createDefaultState();
  state = addCustomEntry(state, { name: '我的 AI', url: 'example.com', category: 'domestic' }, 'custom-1');
  state = togglePresetVisibility(state, 'chatgpt');
  state = toggleCustomVisibility(state, 'custom-1');

  assert.equal(getVisibleCategoryEntries(state, 'overseas').some((entry) => entry.id === 'chatgpt'), false);
  assert.equal(getVisibleCategoryEntries(state, 'domestic').some((entry) => entry.id === 'custom-1'), false);
  assert.equal(getCategoryEntries(state, 'overseas').find((entry) => entry.id === 'chatgpt').visible, false);

  state = togglePresetVisibility(state, 'chatgpt');
  state = toggleCustomVisibility(state, 'custom-1');
  assert.equal(getVisibleCategoryEntries(state, 'overseas').some((entry) => entry.id === 'chatgpt'), true);
  assert.equal(getVisibleCategoryEntries(state, 'domestic').some((entry) => entry.id === 'custom-1'), true);
});

test('预设可通过上移下移调整顺序', () => {
  const state = createDefaultState();
  const moved = moveEntryBy(state, 'domestic', 'preset:tongyi', 1);
  const keys = getCategoryEntries(moved, 'domestic').map(getEntryKey);

  assert.equal(keys[0], 'preset:wenxin');
  assert.equal(keys[1], 'preset:tongyi');
  assert.equal(moveEntryBy(state, 'domestic', 'preset:tongyi', -1), state);
});

test('拖拽排序支持预设与自定义入口混合排列', () => {
  let state = createDefaultState();
  state = addCustomEntry(state, { name: '我的 AI', url: 'example.com', category: 'domestic' }, 'custom-1');

  const moved = moveEntry(state, 'domestic', 'custom:custom-1', 'preset:wenxin', 'before');
  const keys = getCategoryEntries(moved, 'domestic').map(getEntryKey);
  assert.equal(keys[0], 'preset:tongyi');
  assert.equal(keys[1], 'custom:custom-1');
  assert.equal(keys[2], 'preset:wenxin');

  const movedAfter = moveEntry(state, 'domestic', 'custom:custom-1', 'preset:wenxin', 'after');
  const afterKeys = getCategoryEntries(movedAfter, 'domestic').map(getEntryKey);
  assert.equal(afterKeys[1], 'preset:wenxin');
  assert.equal(afterKeys[2], 'custom:custom-1');
});

test('排序不能跨分类移动', () => {
  const state = createDefaultState();
  assert.equal(moveEntry(state, 'domestic', 'preset:chatgpt', 'preset:tongyi', 'before'), state);
  assert.equal(moveEntryBy(state, 'domestic', 'preset:chatgpt', 1), state);
});

test('设置经过 JSON 持久化往返后保持顺序和显隐状态', () => {
  let state = createDefaultState();
  state = addCustomEntry(state, { name: '我的 AI', url: 'example.com', category: 'domestic' }, 'custom-1');
  state = moveEntryBy(state, 'domestic', 'preset:tongyi', 1);
  state = moveEntry(state, 'domestic', 'custom:custom-1', 'preset:wenxin', 'before');
  state = togglePresetVisibility(state, 'chatgpt');
  state = toggleCustomVisibility(state, 'custom-1');
  state = updatePresetEntry(state, 'tongyi', { name: '持久化通义', url: 'example.com/persist' });

  const restored = normalizeState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(restored, state);
  assert.ok(STORAGE_KEY.length > 0);
});
