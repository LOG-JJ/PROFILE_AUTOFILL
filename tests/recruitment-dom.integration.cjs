// NODE_PATH must include jsdom. Synthetic fixtures, not live-site certification.
const { JSDOM } = require('jsdom');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
function setup(url, markup) {
  const dom = new JSDOM(markup, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.CSS = { escape: value => value };
  for (const file of JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'))).content_scripts[0].js) {
    if (!file.endsWith('content-main.js')) w.eval(fs.readFileSync(path.join(root, file), 'utf8'));
  }
  const app = w.ProfileAutofillContent;
  app.isElementVisible = element => element.type !== 'hidden';
  return { dom, w, app };
}
for (const host of ['company.greetinghr.com', 'company.ninehire.site', 'apply.ninehire.com',
  'company.saramin.co.kr', 'www.jobkorea.co.kr', 'company.incruit.com', 'company.recruiter.co.kr', 'company.recruitment.kr']) {
  test(`${host}: application beside password fields infers and fills only profile fields`, () => {
    const { dom, w, app } = setup(`https://${host}/application`, `<form id="loginForm">
      <label>지원자 성명<input name="applicantNm"></label>
      <label>이메일 주소<input name="candidateEmail" type="email"></label>
      <label>휴대전화 번호<input name="mobileNo" type="tel"></label>
      <label>생년월일<input name="birthYmd"></label>
      <input type="password"><input placeholder="인증번호" autocomplete="one-time-code">
      <button>지원서 제출</button></form>`);
    try {
      const fields = [...w.document.querySelectorAll('input')];
      const types = ['fullName', 'email', 'phone', 'birthDate'];
      const values = ['홍길동', 'applicant@example.com', '01012345678', '19950102'];
      fields.slice(0, 4).forEach((field, index) => {
        assert.equal(app.inferFieldType(field), types[index]);
        const events = [];
        for (const event of ['input', 'change']) field.addEventListener(event, () => events.push(event));
        app.assignValue(field, values[index], types[index]);
        assert.equal(index >= 2 ? field.value.replace(/\D/g, '') : field.value, values[index]);
        assert.deepEqual(events, ['input', 'change']);
      });
      assert.equal(app.isFillableElement(fields[4]), false);
      assert.equal(app.shouldIgnoreElement(fields[5]), true);
      assert.equal(fields[4].value, '');
      assert.equal(fields[5].value, '');
    } finally { dom.window.close(); }
  });
}
test('dynamic custom-domain fields use their own labels without sibling contamination', () => {
  const { dom, w, app } = setup('https://careers.example.com/jobs/123/apply', '<main></main>');
  try {
    w.document.querySelector('main').innerHTML = `<div><div>이름<input id="q1"></div>
      <div>이메일<input id="q2"></div><div>연락처<input id="q3"></div></div>`;
    assert.deepEqual([...w.document.querySelectorAll('input')].map(field => app.inferFieldType(field)),
      ['fullName', 'email', 'phone']);
  } finally { dom.window.close(); }
});
test('legacy recruiter and recruitment.kr forms support dynamic name/email fields', () => {
  for (const host of ['welcome.recruiter.co.kr', 'company.recruitment.kr']) {
    const { dom, w, app } = setup(`https://${host}/app/applicant/modifyResume`, '<form id="loginForm"></form>');
    try {
      w.document.querySelector('form').innerHTML = '<input name="name"><input name="email"><input type="password"><button>로그인</button>';
      const fields = w.document.querySelectorAll('input');
      assert.equal(app.inferFieldType(fields[0]), 'fullName');
      assert.equal(app.inferFieldType(fields[1]), 'email');
    } finally { dom.window.close(); }
  }
});
test('login, password recovery, lookalike hosts and explicit credentials stay excluded', () => {
  for (const url of ['https://company.greetinghr.com/login', 'https://company.ninehire.site/signin',
    'https://rpm.incruit.com/apply/SearchPWD.asp', 'https://greetinghr.com.example.com/apply']) {
    const { dom, w, app } = setup(url, '<form id="login"><input name="email" type="email"><input type="password"><button>지원서 제출</button></form>');
    try { assert.equal(app.shouldIgnoreElement(w.document.querySelector('input')), true); }
    finally { dom.window.close(); }
  }
  const { dom, w, app } = setup('https://company.greetinghr.com/apply', '<form><input name="email" autocomplete="username"><button>지원하기</button></form>');
  try { assert.equal(app.shouldIgnoreElement(w.document.querySelector('input')), true); }
  finally { dom.window.close(); }
});

for (const [version, searchMarkup] of [
  ['current', '<div><input data-search placeholder="예 : 반포대로 201, 국립중앙도서관, 삼성동 25"><button type="button">검색</button></div>'],
  ['Postcodify', '<div class="postcodify_search_controls"><input class="keyword" data-search><button class="search_button" type="button">검색</button></div>'],
  ['Midas address', '<div class="midas-address-form"><input data-address-input data-search><button type="button">검색</button></div>']
]) {
  test(`JOBDA ATS ${version}: filling an address lookup changes only the search query`, async () => {
    const { dom, w, app } = setup('https://company.recruiter.co.kr/app/applicant/writeResume', '<main></main>');
    try {
      w.document.querySelector('main').innerHTML = `<form>
        <input name="applicantNm">
        <input id="selectedZip" readonly>
        <input id="selectedAddress" readonly>
        <section role="dialog" aria-label="우편번호 찾기">
          ${searchMarkup}
          <button type="button">저장</button>
        </section>
        <input name="currentDetailAddress" placeholder="상세주소를 입력하세요.">
      </form>`;
      const search = w.document.querySelector('[data-search]');
      const profile = { addressLine1: '서울특별시 서초구 반포대로 201', addressLine2: '2층', postalCode: '06579', fullName: '테스트' };
      const events = [];
      search.addEventListener('input', () => events.push('input'));
      search.addEventListener('change', () => events.push('change'));
      let siteActionCount = 0;
      w.document.querySelector('section').addEventListener('click', () => siteActionCount++);

      app.state.settings = { profile, enableSuggestions: true, autoAgreeTerms: false };
      app.state.activeElement = search;
      search.focus();
      app.refreshSuggestion(search);
      assert.equal(app.inferFieldType(search), 'addressLine1');
      assert.equal(app.state.activeSuggestion.relatedFields.length, 0);
      assert.equal(app.state.overlay.querySelector('.paa-card__button--primary').textContent, '주소 입력');
      await app.fillSuggestedValue();
      assert.equal(search.value, profile.addressLine1);
      assert.deepEqual(events, ['input', 'change']);
      assert.equal(siteActionCount, 0);
      for (const field of w.document.querySelectorAll('input:not([data-search])')) {
        assert.equal(field.value, '');
      }
      app.refreshSuggestion(search);
      assert.equal(app.state.activeSuggestion, null);

      const detail = w.document.querySelector('[name=currentDetailAddress]');
      const detailSuggestion = app.inferSuggestion(detail, profile);
      assert.equal(detailSuggestion?.fieldType, 'addressLine2');
      assert.equal(detailSuggestion?.value, profile.addressLine2);
    } finally { dom.window.close(); }
  });
}

test('JOBDA address inference excludes other searches and locked or credential fields', () => {
  for (const host of ['company.recruiter.co.kr', 'company.recruitment.kr', 'recruiter.co.kr.example.com']) {
    const { dom, w, app } = setup(`https://${host}/application`, `
      <input type="search" name="keyword" placeholder="채용공고 검색">
      <div class="midas-address-form"><input data-address-input></div>
      <div class="midas-address-form"><input data-address-input readonly></div>
      <div class="midas-address-form"><input data-address-input autocomplete="one-time-code"></div>
    `);
    try {
      const [unrelated, address, locked, credential] = w.document.querySelectorAll('input');
      const profile = { addressLine1: '서울특별시 서초구 반포대로 201' };
      assert.equal(app.inferSuggestion(unrelated, profile), null);
      assert.equal(app.inferSuggestion(locked, profile), null);
      assert.equal(app.inferSuggestion(credential, profile), null);
      if (host.endsWith('.example.com')) {
        assert.equal(app.inferSuggestion(address, profile), null);
      } else {
        assert.equal(app.inferSuggestion(address, profile)?.value, profile.addressLine1);
        assert.equal(app.inferSuggestion(address, { postalCode: '06579' }), null);
      }
    } finally { dom.window.close(); }
  }
});
