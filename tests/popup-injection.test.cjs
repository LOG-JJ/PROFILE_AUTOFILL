const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function loadBackground(probeResult, openTabs = []) {
  const calls = { execute: [], css: [] };
  let navigationListener = null;
  let messageListener = null;
  const chrome = {
    storage: { local: { setAccessLevel: async () => {}, get: async () => ({}) } },
    runtime: {
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: { addListener(listener) { messageListener = listener; } }
    },
    tabs: { query: async () => openTabs },
    webNavigation: {
      onCompleted: {
        addListener(listener) { navigationListener = listener; }
      }
    },
    scripting: {
      async executeScript(options) {
        calls.execute.push(options);
        return options.func ? [{ result: probeResult }] : [{ result: null }];
      },
      async insertCSS(options) { calls.css.push(options); }
    }
  };
  const context = vm.createContext({ chrome, URL, setTimeout });
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, '../background/storage-access.js'), 'utf8'),
    context
  );
  return { calls, navigationListener, messageListener };
}

test('NICE popup fallback injects the complete content bundle when missing', async () => {
  const { calls, navigationListener } = loadBackground(false);
  navigationListener({
    tabId: 42,
    frameId: 0,
    url: 'https://nice.checkplus.co.kr/cert/mobileCert/push/certification'
  });
  await new Promise(resolve => setTimeout(resolve, 180));

  assert.equal(calls.execute.length, 2);
  assert.equal(calls.execute[0].target.tabId, 42);
  assert.deepEqual(Array.from(calls.execute[1].files), [
    'content/content-constants.js',
    'content/content-settings.js',
    'content/content-inference.js',
    'content/content-normalizers.js',
    'content/content-consent.js',
    'content/content-overlay.js',
    'content/content-choice.js',
    'content/content-controller.js',
    'content/content-main.js'
  ]);
  assert.equal(calls.css.length, 1);
});

test('NICE popup fallback leaves an existing content controller alone', async () => {
  const { calls, navigationListener } = loadBackground(true);
  navigationListener({
    tabId: 43,
    frameId: 0,
    url: 'https://nice.checkplus.co.kr/cert/mobileCert/sms/certification'
  });
  await new Promise(resolve => setTimeout(resolve, 180));

  assert.equal(calls.execute.length, 1);
  assert.equal(calls.css.length, 0);
});

test('popup fallback ignores unrelated sites', async () => {
  const { calls, navigationListener } = loadBackground(false);
  navigationListener({ tabId: 44, frameId: 0, url: 'https://example.com/cert/mobileCert/push/certification' });
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(calls.execute.length, 0);
});

test('background returns stored settings to content scripts', async () => {
  const { messageListener } = loadBackground(true);
  let response;
  const keptOpen = messageListener(
    { type: 'profile-autofill:get-settings' },
    {},
    value => { response = value; }
  );
  await new Promise(resolve => setTimeout(resolve, 0));

  assert.equal(keptOpen, true);
  assert.equal(response?.settings, null);
});

test('background startup recovers NICE popups that were already open', async () => {
  const { calls } = loadBackground(false, [{ id: 45 }]);
  await new Promise(resolve => setTimeout(resolve, 180));

  assert.equal(calls.execute.length, 2);
  assert.equal(calls.execute[0].target.tabId, 45);
  assert.equal(calls.css.length, 1);
});

test('install/update re-injects the content bundle into already-open web tabs', async () => {
  let installedListener = null;
  const calls = { execute: [], css: [] };
  const chrome = {
    storage: { local: { setAccessLevel: async () => {}, get: async () => ({}) } },
    runtime: {
      onInstalled: { addListener(listener) { installedListener = listener; } },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: () => {} }
    },
    tabs: { query: async (filter) => (filter && filter.url ? [] : [
      { id: 1, url: 'https://company.ninehire.site/job_posting/a/apply' },
      { id: 2, url: 'chrome://extensions/' },
      { id: 3, url: 'https://chromewebstore.google.com/detail/x' },
      { id: 4, url: 'https://www.saramin.co.kr/zf_user/', discarded: true },
      { id: 5, url: 'https://www.jobkorea.co.kr/' }
    ]) },
    webNavigation: { onCompleted: { addListener: () => {} } },
    scripting: {
      async executeScript(options) { calls.execute.push(options); return []; },
      async insertCSS(options) { calls.css.push(options); }
    }
  };
  const context = vm.createContext({ chrome, URL, setTimeout });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../background/storage-access.js'), 'utf8'), context);
  await new Promise(resolve => setTimeout(resolve, 20));
  calls.execute.length = 0;
  calls.css.length = 0;

  installedListener({ reason: 'update' });
  await new Promise(resolve => setTimeout(resolve, 30));

  assert.deepEqual(calls.execute.map(call => call.target.tabId).sort(), [1, 5]);
  assert.ok(calls.execute.every(call => call.target.allFrames === true && call.files.at(-1) === 'content/content-main.js'));
  assert.equal(calls.css.length, 2);
});
