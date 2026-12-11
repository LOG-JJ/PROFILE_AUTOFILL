// NODE_PATH must include jsdom. Drives popup.html with a fake chrome API.
const { JSDOM } = require('jsdom');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const manifest = require('../manifest.json');
const popupPath = manifest.action.default_popup;
const popupFile = path.join(root, popupPath);
const popupHtml = fs.readFileSync(popupFile, 'utf8');
const KEY = 'profileAutofillSettings';
const SCRIPTS = [...popupHtml.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);

async function openPopup(initial, page = { alive: true, count: 3 }, url = 'https://company.ninehire.site/job_posting/a/apply') {
  const html = popupHtml.replace(/<script[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, { url: `chrome-extension://test/${popupPath}`, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const store = { [KEY]: initial };
  const calls = { fill: 0, reconnect: 0, probe: 0, css: [] };
  const tab = { id: 7, url };
  w.chrome = {
    storage: { local: {
      async get(key) { return { [key]: store[key] }; },
      async set(value) { Object.assign(store, JSON.parse(JSON.stringify(value))); }
    } },
    tabs: { async query() { return [tab]; }, async get() { return tab; } },
    scripting: {
      async executeScript(options) {
        if (options.files) { calls.reconnect += 1; return []; }
        const source = String(options.func);
        if (source.includes('getPageStatus')) {
          calls.probe += 1;
          return [{ frameId: 0, result: { alive: page.alive, count: page.count, types: ['fullName', 'email', 'phone'].slice(0, page.count) } }];
        }
        if (source.includes('fillPageFields')) { calls.fill += 1; return [{ frameId: 0, result: 3 }]; }
        return [];
      },
      async insertCSS({ files }) { calls.css.push(Array.from(files)); }
    }
  };
  for (const src of SCRIPTS) w.eval(fs.readFileSync(path.resolve(path.dirname(popupFile), src), 'utf8'));
  await new Promise(resolve => setTimeout(resolve, 30));
  return { dom, w, store, calls, $: id => w.document.getElementById(id) };
}

const sample = {
  enableSuggestions: true, autoAgreeTerms: false, activeProfileId: 'p1',
  profiles: [{
    id: 'p1',
    name: '내 정보',
    profile: {
      fullName: '김민서',
      englishLastName: 'Kim',
      englishFirstName: 'Minseo',
      email: 'minseo@example.com',
      phone: '01012345678',
      carrier: 'KT 알뜰폰',
      gender: '여성',
      birthDate: '1995-03-14'
    }
  }]
};

test('popup renders the saved profile with English name fields, formatted values and chip state', async () => {
  const { dom, w, $ } = await openPopup(sample);
  try {
    assert.equal($('fullName').value, '김민서');
    assert.equal($('englishLastName').value, 'Kim');
    assert.equal($('englishFirstName').value, 'Minseo');
    assert.equal($('phone').value, '010-1234-5678');
    assert.equal($('birthDate').value, '1995.03.14');
    assert.equal(w.document.querySelector('[data-carrier="KT"]').getAttribute('aria-checked'), 'true');
    assert.equal($('carrierMvno').getAttribute('aria-pressed'), 'true');
    assert.equal(w.document.querySelector('[data-gender="여성"]').getAttribute('aria-checked'), 'true');
    assert.equal($('profilePickerValue').textContent, '김민서');
    assert.equal($('profileCountBadge').hidden, true);
    // Normal page hides the slim notice strip and removes hero/settings clutter.
    assert.equal($('pageCard').hidden, true);
    assert.equal($('autoAgreeTerms'), null);
    assert.equal($('enableSuggestions'), null);
  } finally { dom.window.close(); }
});

test('typing autosaves digits-only phone, ISO birth date, and split English names', async () => {
  const { dom, w, store, $ } = await openPopup(sample);
  try {
    $('englishLastName').value = 'Park';
    $('englishLastName').dispatchEvent(new w.Event('input', { bubbles: true }));
    $('englishFirstName').value = 'Jihoon';
    $('englishFirstName').dispatchEvent(new w.Event('input', { bubbles: true }));
    $('phone').value = '01098765432';
    $('phone').dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.equal($('phone').value, '010-9876-5432');
    $('birthDate').value = '19990102';
    $('birthDate').dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.equal($('birthDate').value, '1999.01.02');
    w.document.querySelector('[data-carrier="SKT"]').click();
    await new Promise(resolve => setTimeout(resolve, 450));
    const saved = store[KEY].profiles[0].profile;
    assert.equal(saved.englishLastName, 'Park');
    assert.equal(saved.englishFirstName, 'Jihoon');
    assert.equal(saved.phone, '01098765432');
    assert.equal(saved.birthDate, '1999-01-02');
    assert.equal(saved.carrier, 'SKT 알뜰폰');
  } finally { dom.window.close(); }
});

test('first input without any profile creates one automatically', async () => {
  const { dom, w, store, $ } = await openPopup(undefined);
  try {
    $('fullName').value = '이서준';
    $('fullName').dispatchEvent(new w.Event('input', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 450));
    assert.equal(store[KEY].profiles.length, 1);
    assert.equal(store[KEY].profiles[0].name, '내 정보');
    assert.equal(store[KEY].profiles[0].profile.fullName, '이서준');
    assert.equal($('profilePickerValue').textContent, '이서준');
  } finally { dom.window.close(); }
});

test('stale tab shows slim reconnect strip and reconnects cleanly', async () => {
  const stale = await openPopup(sample, { alive: false, count: 0 });
  try {
    assert.equal(stale.$('pageCard').hidden, false);
    assert.equal(stale.$('pageCard').dataset.state, 'offline');
    assert.equal(stale.$('pageAction').hidden, false);
    assert.equal(stale.$('pageAction').textContent, '다시 연결');
    stale.$('pageAction').click();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(stale.calls.reconnect, 1);
    assert.deepEqual(stale.calls.css, [manifest.content_scripts[0].css]);
  } finally { stale.dom.window.close(); }
});

test('.dev shows an exclusion strip without probing, reconnecting or filling', async () => {
  const { dom, w, calls, $ } = await openPopup(sample, undefined, 'https://app.example.dev:8443/form');
  try {
    assert.equal($('pageCard').hidden, false);
    assert.equal($('pageCard').dataset.state, 'excluded');
    assert.equal($('pageAction').hidden, true);
    const bridge = new w.ProfileAutofillPopup.PageBridge();
    await assert.rejects(bridge.reconnect(7), /disabled/);
    await assert.rejects(bridge.fillPage(7), /disabled/);
    assert.deepEqual(calls, { fill: 0, reconnect: 0, probe: 0, css: [] });
  } finally { dom.window.close(); }
});

test('.dev in a URL path stays active and probes normally', async () => {
  const { dom, calls, $ } = await openPopup(sample, undefined, 'https://app.example/files/test.dev/form');
  try {
    assert.equal($('pageCard').dataset.state, 'ready');
    assert.equal($('pageCard').hidden, true);
    assert.equal(calls.probe, 1);
  } finally { dom.window.close(); }
});

test('profile creation and deletion work via Daystow bottom sheet and particles match last syllable', async () => {
  const { dom, w, store, $ } = await openPopup(sample);
  try {
    const { withParticle } = w.ProfileAutofillPopup;
    assert.equal(withParticle('회사 지원용', '으로/로'), "'회사 지원용'으로");
    assert.equal(withParticle('개인 프로필', '으로/로'), "'개인 프로필'로");
    assert.equal(withParticle('프로필 2', '을/를'), "'프로필 2'를");

    // Add a 2nd profile via popover -> bottom sheet
    $('profilePickerTrigger').click();
    $('createProfileButton').click();
    assert.equal($('sheetLayer').classList.contains('is-open'), true);
    $('sheetProfileNameInput').value = '가족';
    $('sheetConfirmButton').click();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(store[KEY].profiles.length, 2);
    assert.equal($('profileCountBadge').hidden, false);
    assert.equal($('profileCountBadge').textContent, '2');

    // Delete active profile via popover -> bottom sheet confirmation
    $('profilePickerTrigger').click();
    $('deleteProfileButton').click();
    assert.equal($('sheetLayer').classList.contains('is-open'), true);
    assert.equal(store[KEY].profiles.length, 2);
    $('sheetConfirmButton').click();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(store[KEY].profiles.length, 1);
    assert.equal($('profileCountBadge').hidden, true);
  } finally { dom.window.close(); }
});

test('header theme toggle switches between dark and light and persists theme', async () => {
  const { dom, w, store, $ } = await openPopup(sample);
  try {
    const toggle = $('themeToggle');
    assert.ok(toggle);
    assert.equal(w.document.documentElement.dataset.theme, undefined);

    toggle.click();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(w.document.documentElement.dataset.theme, 'dark');
    assert.equal(toggle.dataset.effectiveTheme, 'dark');
    assert.equal(store[KEY].theme, 'dark');

    toggle.click();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(w.document.documentElement.dataset.theme, 'light');
    assert.equal(toggle.dataset.effectiveTheme, 'light');
    assert.equal(store[KEY].theme, 'light');
  } finally { dom.window.close(); }
});
