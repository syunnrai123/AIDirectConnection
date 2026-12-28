const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'D:/NPMFiles/node_modules/playwright');

const extensionPath = path.resolve(__dirname, '..');
const browserPath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const extensionsUrl = process.env.EXTENSIONS_URL || 'edge://extensions';
const extensionScheme = 'chrome-extension';
const storageKey = 'aiDirectConnectionSettings';
const artifactsDir = path.join(__dirname, 'artifacts');

function launchArgs() {
  return [
    `--disable-extensions-except=${extensionPath}`,
    `--load-extension=${extensionPath}`,
    '--no-first-run',
    '--no-default-browser-check'
  ];
}

async function findExtensionId(context) {
  const extensionsPage = await context.newPage();
  await extensionsPage.goto(extensionsUrl);
  await extensionsPage.waitForFunction(() => Boolean(globalThis.chrome?.developerPrivate?.getExtensionsInfo));
  const extensionId = await extensionsPage.evaluate(() => new Promise((resolve, reject) => {
    chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true, includeTerminated: true }, (infos) => {
      const extension = infos.find((info) => info.name === 'AI 官网直达');
      if (extension) resolve(extension.id);
      else reject(new Error('未找到 AI 官网直达扩展'));
    });
  }));
  await extensionsPage.close();
  return extensionId;
}

async function openPopup(context, extensionId) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 460, height: 600 });
  await page.goto(`${extensionScheme}://${extensionId}/popup.html`);
  await page.waitForSelector('body[data-ready="true"]');
  await page.waitForSelector('.entry-card');
  return page;
}

async function readState(page) {
  return page.evaluate((key) => chrome.storage.local.get(key), storageKey);
}

async function waitForStored(page, predicateSource) {
  const predicate = new Function('state', `return (${predicateSource})(state)`);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const data = await readState(page);
    if (predicate(data[storageKey])) return;
    await page.waitForTimeout(50);
  }
  throw new Error(`等待存储状态超时：${predicateSource}`);
}

async function clickPresetAndVerifyNewTab(context, page, key, expectedUrl) {
  const popupPromise = context.waitForEvent('page');
  await page.locator(`.entry-card[data-key="${key}"] .entry-link`).click();
  const openedPage = await popupPromise;
  await openedPage.waitForURL(expectedUrl, { waitUntil: 'commit' });
  assert.equal(new URL(openedPage.url()).origin, new URL(expectedUrl).origin);
  assert.equal(new URL(openedPage.url()).pathname, new URL(expectedUrl).pathname);
  await openedPage.close();
}

async function run() {
  fs.mkdirSync(artifactsDir, { recursive: true });
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-direct-e2e-'));
  let context;

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath: browserPath,
      headless: false,
      args: launchArgs()
    });

    const extensionId = await findExtensionId(context);
    const page = await openPopup(context, extensionId);
    const consoleErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(error.message));

    assert.equal(await page.title(), 'AI 官网直达');
    assert.equal(await page.locator('.category-section').count(), 2);
    assert.equal(await page.locator('.entry-card').count(), 16);
    assert.equal(await page.locator('.entry-icon svg use').count(), 16);
    assert.equal(await page.locator('.category-section[data-category="domestic"] .entry-card').count(), 8);
    assert.equal(await page.locator('.category-section[data-category="overseas"] .entry-card').count(), 8);
    await page.screenshot({ path: path.join(artifactsDir, 'popup-normal-460.png'), fullPage: true });

    const tongyiHref = await page.locator('.entry-card[data-key="preset:tongyi"] .entry-link').getAttribute('href');
    const chatgptHref = await page.locator('.entry-card[data-key="preset:chatgpt"] .entry-link').getAttribute('href');
    assert.equal(tongyiHref, 'https://www.qianwen.com/');
    assert.equal(chatgptHref, 'https://chatgpt.com/');
    await clickPresetAndVerifyNewTab(context, page, 'preset:tongyi', tongyiHref);

    await page.getByRole('button', { name: '管理', exact: true }).click();
    assert.equal(await page.locator('.entry-card').count(), 16);
    assert.equal(await page.locator('.drag-handle').count(), 16);
    assert.equal(await page.locator('input[data-action="toggle"]').count(), 16);

    const chatgptCard = page.locator('.entry-card[data-key="preset:chatgpt"]');
    await chatgptCard.locator('input[data-action="toggle"]').uncheck();
    await waitForStored(page, 'state => state.hiddenPresetIds.includes("chatgpt")');
    await page.getByRole('button', { name: '完成', exact: true }).click();
    assert.equal(await page.locator('.entry-card[data-key="preset:chatgpt"]').count(), 0);
    assert.equal(await page.locator('.category-section[data-category="overseas"] .entry-card').count(), 7);

    await page.getByRole('button', { name: '管理', exact: true }).click();
    await page.locator('.entry-card[data-key="preset:chatgpt"] input[data-action="toggle"]').check();
    await waitForStored(page, 'state => !state.hiddenPresetIds.includes("chatgpt")');

    await page.locator('.entry-card[data-key="preset:tongyi"] button[data-action="edit"]').click();
    assert.equal(await page.locator('#entry-category').isDisabled(), true);
    await page.locator('#entry-name').fill('我的通义千问');
    await page.locator('#entry-url').fill('https://example.com/qwen');
    await page.getByRole('button', { name: '保存入口' }).click();
    await waitForStored(page, 'state => state.presetOverrides.tongyi.url === "https://example.com/qwen"');
    assert.equal(await page.locator('.entry-card[data-key="preset:tongyi"] .entry-name').textContent(), '我的通义千问');
    assert.equal(await page.locator('.entry-card[data-key="preset:tongyi"] .entry-link').getAttribute('href'), 'https://example.com/qwen');

    await page.locator('.entry-card[data-key="preset:tongyi"] button[data-action="reset-preset"]').click();
    await waitForStored(page, 'state => !state.presetOverrides.tongyi');
    assert.equal(await page.locator('.entry-card[data-key="preset:tongyi"] .entry-name').textContent(), '通义千问');
    assert.equal(await page.locator('.entry-card[data-key="preset:tongyi"] .entry-link').getAttribute('href'), 'https://www.qianwen.com/');

    const domesticSection = page.locator('.category-section[data-category="domestic"]');
    await domesticSection.locator('button[data-action="add"]').click();
    await page.locator('#entry-name').fill('测试 AI');
    await page.locator('#entry-url').fill('example.com');
    await page.locator('#entry-category').selectOption('domestic');
    await page.getByRole('button', { name: '保存入口' }).click();
    await waitForStored(page, 'state => state.customEntries.some(entry => entry.name === "测试 AI")');

    let customCard = page.locator('.entry-card').filter({ hasText: '测试 AI' });
    const customKey = await customCard.getAttribute('data-key');
    assert.match(customKey, /^custom:/);

    await customCard.locator('button[data-action="edit"]').click();
    await page.locator('#entry-name').fill('测试 AI 国际');
    await page.locator('#entry-url').fill('https://example.org/chat');
    await page.locator('#entry-category').selectOption('overseas');
    await page.getByRole('button', { name: '保存入口' }).click();
    await waitForStored(page, 'state => state.customEntries.some(entry => entry.name === "测试 AI 国际" && entry.category === "overseas")');
    customCard = page.locator(`.entry-card[data-key="${customKey}"]`);
    assert.equal(await customCard.locator('.entry-name').textContent(), '测试 AI 国际');

    const overseasSection = page.locator('.category-section[data-category="overseas"]');
    await overseasSection.locator('button[data-action="add"]').click();
    await page.locator('#entry-name').fill('待删除入口');
    await page.locator('#entry-url').fill('https://example.net/');
    await page.locator('#entry-category').selectOption('overseas');
    await page.getByRole('button', { name: '保存入口' }).click();
    await waitForStored(page, 'state => state.customEntries.some(entry => entry.name === "待删除入口")');

    const deleteCard = page.locator('.entry-card').filter({ hasText: '待删除入口' });
    const deleteKey = await deleteCard.getAttribute('data-key');
    await deleteCard.locator('button[data-action="delete"]').click();
    await page.getByRole('button', { name: '确认删除' }).click();
    await waitForStored(page, 'state => !state.customEntries.some(entry => entry.name === "待删除入口")');
    assert.equal(await page.locator(`.entry-card[data-key="${deleteKey}"]`).count(), 0);

    const sourceHandle = page.locator('.entry-card[data-key="preset:wenxin"] .drag-handle');
    const targetCard = page.locator('.entry-card[data-key="preset:tongyi"]');
    const targetBox = await targetCard.boundingBox();
    assert.ok(targetBox);
    await sourceHandle.dragTo(targetCard, { targetPosition: { x: targetBox.width / 2, y: 4 } });
    await waitForStored(page, 'state => state.entryOrder.domestic[0] === "preset:wenxin"');

    const beforeCrossCategoryDrag = await readState(page);
    const crossSource = page.locator('.entry-card[data-key="preset:doubao"] .drag-handle');
    const crossTarget = page.locator('.entry-card[data-key="preset:chatgpt"]');
    const crossSourceBox = await crossSource.boundingBox();
    const crossTargetBox = await crossTarget.boundingBox();
    assert.ok(crossSourceBox && crossTargetBox);
    await page.mouse.move(crossSourceBox.x + crossSourceBox.width / 2, crossSourceBox.y + crossSourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(crossTargetBox.x + crossTargetBox.width / 2, crossTargetBox.y + 4, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const afterCrossCategoryDrag = await readState(page);
    assert.deepEqual(afterCrossCategoryDrag[storageKey].entryOrder, beforeCrossCategoryDrag[storageKey].entryOrder);

    const claudeCard = page.locator('.entry-card[data-key="preset:claude"]');
    await claudeCard.locator('input[data-action="toggle"]').uncheck();
    await waitForStored(page, 'state => state.hiddenPresetIds.includes("claude")');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(artifactsDir, 'popup-manage-460.png'), fullPage: true });
    await page.setViewportSize({ width: 320, height: 600 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const narrowMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      bodyClientWidth: document.body.clientWidth
    }));
    assert.ok(narrowMetrics.scrollWidth <= narrowMetrics.clientWidth);
    assert.ok(narrowMetrics.bodyScrollWidth <= narrowMetrics.bodyClientWidth);
    await page.screenshot({ path: path.join(artifactsDir, 'popup-manage-320.png'), fullPage: true });

    await page.setViewportSize({ width: 600, height: 600 });
    const wideMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth
    }));
    assert.ok(wideMetrics.scrollWidth <= wideMetrics.clientWidth);

    assert.deepEqual(consoleErrors, []);

    await context.close();
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath: browserPath,
      headless: false,
      args: launchArgs()
    });
    const restartedExtensionId = await findExtensionId(context);
    const restartedPage = await openPopup(context, restartedExtensionId);
    assert.equal(await restartedPage.locator('.entry-card[data-key="preset:claude"]').count(), 0);
    assert.equal(await restartedPage.locator('.entry-card').filter({ hasText: '测试 AI 国际' }).count(), 1);
    assert.equal(await restartedPage.locator('.category-section[data-category="domestic"] .entry-card').first().getAttribute('data-key'), 'preset:wenxin');

    await restartedPage.getByRole('button', { name: '管理', exact: true }).click();
    assert.equal(await restartedPage.locator('.entry-card[data-key="preset:claude"] input[data-action="toggle"]').isChecked(), false);
    assert.equal(await restartedPage.locator('.category-section[data-category="domestic"] .entry-card').first().getAttribute('data-key'), 'preset:wenxin');
    await restartedPage.evaluate(() => window.scrollTo(0, 0));
    await restartedPage.screenshot({ path: path.join(artifactsDir, 'popup-restarted-460.png'), fullPage: true });

    console.log('E2E 通过：分类、预设访问、自定义增删改、独立显隐、拖拽排序、跨分类限制、响应式与重启持久化。');
    console.log(`浏览器：${browserPath}`);
    console.log(`截图目录：${artifactsDir}`);
  } finally {
    if (context) await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
