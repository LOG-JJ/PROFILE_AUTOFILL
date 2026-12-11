// NODE_PATH must include jsdom. Fixtures in tests/fixtures are compacted copies
// of public application pages captured in 2026-11 (structure only).
const { JSDOM } = require('jsdom');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const contentFiles = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'))).content_scripts[0].js;
const PROFILE = {
  fullName: '김민서', email: 'minseo@example.com', phone: '01012345678', carrier: 'SKT',
  company: 'Antigravity', gender: '여성', birthDate: '1995-03-14',
  postalCode: '06236', addressLine1: '서울시 강남구 테헤란로 123', addressLine2: '4층'
};

function setup(url, markup, { main = false } = {}) {
  const dom = new JSDOM(markup, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.CSS = { escape: value => value };
  for (const file of contentFiles) {
    if (!file.endsWith('content-main.js')) w.eval(fs.readFileSync(path.join(root, file), 'utf8'));
  }
  const app = w.ProfileAutofillContent;
  app.isElementVisible = element => element.type !== 'hidden';
  const settings = { activeProfileId: 'p1', profiles: [{ id: 'p1', name: '개인 프로필', profile: PROFILE }] };
  app.state.settings = app.normalizeSettings(settings);
  // Without an extension runtime, init() loads empty settings; feed the
  // profile through the same path the real storage would.
  app.loadSettings = async () => app.normalizeSettings(settings);
  if (main) {
    w.eval(fs.readFileSync(path.join(root, 'content/content-main.js'), 'utf8'));
  }
  return { dom, w, app };
}

function closeWindow(dom) {
  dom.window.ProfileAutofillContent?.__controller?.teardown?.();
  dom.window.close();
}

const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const types = (app, w, selector = 'input:not([type=hidden]), textarea') =>
  [...w.document.querySelectorAll(selector)].map(el => app.inferFieldType(el));

test('Ninehire: captions 8 levels above inputs and example placeholders are recognized', () => {
  const { dom, w, app } = setup('https://company.ninehire.site/job_posting/abc/apply', fixture('ninehire-apply.html'));
  try {
    assert.deepEqual(types(app, w), ['fullName', 'email', 'phone', 'birthDate', null]);
    // Salary question beside the profile fields must stay untouched.
    const [name, , , , salary] = w.document.querySelectorAll('input');
    const fields = app.collectFillAllFields(name, app.state.settings.profile);
    assert.deepEqual(Array.from(fields, f => f.fieldType).sort(), ['email', 'fullName', 'phone']);
    assert.equal(fields.some(f => f.element === salary), false);
  } finally { closeWindow(dom); }
});

test('Greeting: label pointing at a missing id still resolves name, email and phone', () => {
  const { dom, w, app } = setup('https://company.career.greetinghr.com/ko/o/1/apply', fixture('greeting-apply.html'));
  try {
    assert.deepEqual(types(app, w), ['fullName', 'email', 'phone', null]);
  } finally { closeWindow(dom); }
});

test('phone suggestion matches the visible prefix to its option value and fills the remaining digits', () => {
  const { dom, w, app } = setup('https://example.com/apply', `<form>
    <div><label for="phoneTail">휴대폰 번호</label><div>
      <select name="phonePrefix"><option value="mobile-b">011</option><option value="mobile-a">010</option></select>
      <input id="phoneTail" placeholder="12341234" inputmode="numeric">
    </div></div>
    <label><input type="checkbox">재외국민(해외전화)</label>
  </form>`);
  try {
    const prefix = w.document.querySelector('select');
    const tail = w.document.getElementById('phoneTail');
    const checkbox = w.document.querySelector('input[type="checkbox"]');

    app.refreshSuggestion(tail);
    app.state.overlay.querySelector('.paa-card__button--primary').click();
    assert.equal(prefix.value, 'mobile-a');
    assert.equal(tail.value, '12345678');
    assert.equal(checkbox.checked, false);
  } finally { closeWindow(dom); }
});

test('page fill and undo apply to both parts of a phone number', () => {
  const { dom, w, app } = setup('https://example.com/apply', `<form>
    <div><label for="phoneTail">휴대폰 번호</label>
      <select name="phonePrefix"><option value="011">011</option><option value="010">010</option></select>
      <input id="phoneTail" name="mobile_phone_tail" placeholder="뒤 8자리">
    </div>
  </form>`);
  try {
    const prefix = w.document.querySelector('select');
    const tail = w.document.getElementById('phoneTail');
    const changes = [];
    prefix.addEventListener('change', () => changes.push(prefix.value));

    assert.equal(app.fillPageFields(), 1);
    assert.equal(prefix.value, '010');
    assert.equal(tail.value, '12345678');
    app.undoLastFill();
    assert.equal(prefix.value, '011');
    assert.equal(tail.value, '');
    assert.deepEqual(changes, ['010', '011']);
  } finally { closeWindow(dom); }
});

test('split phone filling is skipped when the saved prefix cannot be selected', () => {
  const { dom, w, app } = setup('https://example.com/apply', `<form>
    <div><label for="phoneTail">휴대폰 번호</label>
      <select name="phonePrefix"><option value="011">011</option><option value="010" disabled>010</option></select>
      <input id="phoneTail" type="tel" maxlength="8">
    </div>
  </form>`);
  try {
    const prefix = w.document.querySelector('select');
    const tail = w.document.getElementById('phoneTail');
    assert.equal(app.inferSuggestion(tail, app.state.settings.profile), null);
    assert.equal(app.fillPageFields(), 0);
    assert.equal(prefix.value, '011');
    assert.equal(tail.value, '');
  } finally { closeWindow(dom); }
});

test('Greenhouse: first/last name receive split parts instead of the full name', () => {
  const { dom, w, app } = setup('https://job-boards.greenhouse.io/acme/jobs/1', fixture('greenhouse-apply.html'));
  try {
    const first = w.document.getElementById('first_name');
    const last = w.document.getElementById('last_name');
    assert.equal(app.inferSuggestion(first, app.state.settings.profile).rawValue, '민서');
    assert.equal(app.inferSuggestion(last, app.state.settings.profile).rawValue, '김');
    assert.equal(app.inferFieldType(w.document.getElementById('country')), null);
  } finally { closeWindow(dom); }
});

test('name splitting handles compound surnames and western order', () => {
  const { dom, app } = setup('https://example.com/', '<p></p>');
  try {
    assert.deepEqual({ ...app.splitPersonName('남궁민수') }, { familyName: '남궁', givenName: '민수' });
    assert.deepEqual({ ...app.splitPersonName('Minseo Kim') }, { familyName: 'Kim', givenName: 'Minseo' });
    assert.deepEqual({ ...app.splitPersonName('김 민서') }, { familyName: '김', givenName: '민서' });
  } finally { closeWindow(dom); }
});

test('résumé fields that are not the applicant are not offered the profile', () => {
  const { dom, w, app } = setup('https://www.saramin.co.kr/zf_user/resume/write', `<form>
    <div><label for="a">학교명</label><input id="a" name="schoolName"></div>
    <div><label for="b">회사명</label><input id="b" name="companyName"></div>
    <div><label for="c">보호자 연락처</label><input id="c" name="guardianPhone"></div>
    <div><label for="d">영문 이름</label><input id="d" name="engName"></div>
    <div><label for="e">추천인 성명</label><input id="e" name="recommenderName"></div>
    <div><label for="f">이름</label><input id="f" name="name"></div>
    <div><input id="g" type="search" placeholder="검색어를 입력하세요"></div>
  </form>`);
  try {
    const profile = app.state.settings.profile;
    const get = id => w.document.getElementById(id);
    assert.equal(app.inferFieldType(get('a')), null);
    assert.equal(app.inferFieldType(get('b')), 'company');
    assert.equal(app.inferFieldType(get('c')), null);
    assert.equal(app.inferSuggestion(get('d'), profile), null);
    assert.equal(app.inferFieldType(get('e')), null);
    assert.equal(app.inferFieldType(get('f')), 'fullName');
    assert.equal(app.inferFieldType(get('g')), null);
  } finally { closeWindow(dom); }
});

test('split Korean 성/이름 inputs fill the given name into 이름', () => {
  const { dom, w, app } = setup('https://example.com/apply', `<form><div>
    <label for="ln">성</label><input id="ln"><label for="fn">이름</label><input id="fn"></div></form>`);
  try {
    const profile = app.state.settings.profile;
    assert.equal(app.inferSuggestion(w.document.getElementById('ln'), profile).rawValue, '김');
    assert.equal(app.inferSuggestion(w.document.getElementById('fn'), profile).rawValue, '민서');
  } finally { closeWindow(dom); }
});

test('fill-all works without a <form> and fills every detected field', () => {
  const { dom, w, app } = setup('https://company.ninehire.site/job_posting/abc/apply', fixture('ninehire-apply.html'));
  try {
    const inputs = [...w.document.querySelectorAll('input')];
    const name = inputs[0];
    app.state.activeElement = name;
    app.refreshSuggestion(name);
    app.state.fillAllFields = app.collectFillAllFields(name, app.state.settings.profile);
    const filled = app.fillRelatedFields();
    assert.equal(filled, 3);
    assert.deepEqual(inputs.slice(0, 3).map(i => i.value), ['김민서', 'minseo@example.com', '01012345678']);
    assert.equal(inputs[4].value, '');
    assert.equal(app.state.overlay.dataset.state, 'done');
  } finally { closeWindow(dom); }
});

test('overlay lives in a shadow root so page CSS and selectors cannot reach it', () => {
  const { dom, w, app } = setup('https://example.com/apply', '<form><label>이메일<input name="email"></label></form>');
  try {
    const input = w.document.querySelector('input');
    app.state.activeElement = input;
    app.refreshSuggestion(input);
    assert.equal(w.document.querySelector('.paa-card'), null);
    assert.ok(app.state.overlay.querySelector('.paa-card__button--primary'));
    assert.equal(app.isOverlayElement(app.state.overlay.querySelector('button')), true);
    assert.equal(app.isOverlayElement(app.state.overlayRoot), true);
  } finally { closeWindow(dom); }
});

test('focus inside an open shadow root is tracked through composedPath', async () => {
  const { dom, w, app } = setup('https://example.com/apply', '<form><x-field></x-field></form>', { main: true });
  try {
    await new Promise(resolve => setTimeout(resolve, 20));
    const host = w.document.querySelector('x-field');
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<label for="m">휴대폰 번호</label><input id="m" type="tel">';
    const input = shadow.querySelector('input');
    input.focus();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(app.state.activeElement, input);
    assert.equal(app.state.activeSuggestion?.fieldType, 'phone');
  } finally { closeWindow(dom); }
});

test('a newer injected copy replaces an orphaned one instead of being blocked', async () => {
  const { dom, w, app } = setup('https://example.com/apply', '<form><label>이메일<input name="email"></label></form>', { main: true });
  try {
    await new Promise(resolve => setTimeout(resolve, 20));
    const first = app.__controller;
    assert.equal(first.isCurrentInstance(), true);
    // Simulate a copy from a previous version still marking the page.
    w.document.documentElement.setAttribute(app.INSTANCE_ATTRIBUTE, 'stale');
    assert.equal(first.isCurrentInstance(), false);
    w.eval(fs.readFileSync(path.join(root, 'content/content-main.js'), 'utf8'));
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.notEqual(app.__controller, first);
    assert.equal(first.tornDown, true);
    assert.equal(app.__controller.isCurrentInstance(), true);
    // Duplicate injection while the instance is healthy keeps it.
    const second = app.__controller;
    w.eval(fs.readFileSync(path.join(root, 'content/content-main.js'), 'utf8'));
    assert.equal(app.__controller, second);
  } finally { closeWindow(dom); }
});

test('.dev never boots the form assistant or offers fill-all', async () => {
  const { dom, w, app } = setup('https://my-app.example.dev.:8443/apply', '<label>이메일<input name="email"></label>');
  let agreementScans = 0;
  try {
    app.queueAutoAgree = () => { agreementScans += 1; };
    await w.eval(fs.readFileSync(path.join(root, 'content/content-main.js'), 'utf8'));
    const input = w.document.querySelector('input');
    input.focus();
    assert.equal(app.__controller, undefined);
    assert.equal(w.document.documentElement.hasAttribute('data-paa-status'), false);
    assert.equal(app.state.mutationObserver, null);
    assert.equal(app.state.activeSuggestion, null);
    assert.equal(app.getPageStatus().alive, false);
    assert.equal(app.fillPageFields(), 0);
    assert.equal(agreementScans, 0);

    assert.equal(input.value, '');
  } finally { closeWindow(dom); }
});

test('legacy overlay roots from older versions are removed', () => {
  const { dom, w, app } = setup('https://example.com/', '<div id="profile-autofill-assistant-root"></div>');
  try {
    app.removeLegacyOverlayRoots();
    assert.equal(w.document.getElementById('profile-autofill-assistant-root'), null);
  } finally { closeWindow(dom); }
});

test('form-less fill-all scope does not swallow neighbouring forms', () => {
  const { dom, w, app } = setup('https://example.com/apply', `<main>
    <form><label>이메일<input name="newsletterEmail" type="email"></label><button>구독</button></form>
    <section class="apply"><div><div>이름</div><div><input id="n"></div></div>
      <div><div>연락처</div><div><input id="p" placeholder="010-0000-0000"></div></div></section></main>`);
  try {
    const fields = app.collectFillAllFields(w.document.getElementById('n'), app.state.settings.profile);
    assert.deepEqual(Array.from(fields, f => f.fieldType).sort(), ['fullName', 'phone']);
  } finally { closeWindow(dom); }
});

test('English split names fill First/Last, order hints, uppercase passport format, and flip order', () => {
  const engProfile = { ...PROFILE, englishLastName: 'Kim', englishFirstName: 'Minseo' };
  const { dom, w, app } = setup('https://company.example.com/apply', `<form>
    <div><label for="el">영문 성</label><input id="el" name="engLastName">
         <label for="ef">영문 이름</label><input id="ef" name="engFirstName"></div>
    <div><label for="e1">영문 이름</label><input id="e1" name="engName1" placeholder="예: Gildong Hong"></div>
    <div><label for="e2">여권 영문명</label><input id="e2" name="engName2" placeholder="예: HONG GILDONG"></div>
    <div><label for="e3">영문 이름</label><input id="e3" name="engName3" placeholder="성 이름 순서로 입력"></div>
    <div><label for="e4">English Name</label><input id="e4" name="engName4"></div>
  </form>`);
  try {
    const get = id => w.document.getElementById(id);
    assert.equal(app.inferSuggestion(get('el'), engProfile).rawValue, 'Kim');
    assert.equal(app.inferSuggestion(get('ef'), engProfile).rawValue, 'Minseo');
    assert.equal(app.inferSuggestion(get('e1'), engProfile).rawValue, 'Minseo Kim');
    assert.equal(app.inferSuggestion(get('e2'), engProfile).rawValue, 'KIM MINSEO');
    assert.equal(app.inferSuggestion(get('e3'), engProfile).rawValue, 'Kim Minseo');
    const plain = app.inferSuggestion(get('e4'), engProfile);
    assert.equal(plain.rawValue, 'Minseo Kim');
    assert.equal(plain.alternateValue, 'Kim Minseo');

    app.state.activeElement = get('e4');
    app.state.activeSuggestion = plain;
    app.renderOverlay(plain, get('e4'));
    const flip = app.state.overlay.querySelector('.paa-flip');
    assert.ok(flip);
    flip.click();
    assert.equal(app.state.activeSuggestion.rawValue, 'Kim Minseo');
  } finally { closeWindow(dom); }
});

test('Greenhouse uses saved English first/last names when available', () => {
  const engProfile = { ...PROFILE, englishLastName: 'Kim', englishFirstName: 'Minseo' };
  const { dom, w, app } = setup('https://job-boards.greenhouse.io/acme/jobs/1', fixture('greenhouse-apply.html'));
  try {
    assert.equal(app.inferSuggestion(w.document.getElementById('first_name'), engProfile).rawValue, 'Minseo');
    assert.equal(app.inferSuggestion(w.document.getElementById('last_name'), engProfile).rawValue, 'Kim');
  } finally { closeWindow(dom); }
});

test('Enter fills focused suggestion and Alt+Shift+F fills page with Undo support', async () => {
  const { dom, w, app } = setup('https://company.ninehire.site/job_posting/abc/apply', fixture('ninehire-apply.html'), { main: true });
  try {
    await new Promise(resolve => setTimeout(resolve, 40));
    const [nameInput, emailInput, phoneInput] = w.document.querySelectorAll('input');

    nameInput.focus();
    nameInput.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
    assert.equal(app.state.overlay.hidden, false);
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(nameInput.value, '김민서');

    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'F', code: 'KeyF', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    assert.equal(emailInput.value, 'minseo@example.com');
    assert.equal(phoneInput.value, '01012345678');
    assert.ok(app.state.hudRoot);
    assert.equal(app.undoLastFill(), 2);
    assert.equal(emailInput.value, '');
    assert.equal(phoneInput.value, '');
  } finally { closeWindow(dom); }
});
