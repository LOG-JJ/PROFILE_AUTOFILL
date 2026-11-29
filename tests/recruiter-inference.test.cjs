const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

// Minimal DOM for the observed applicant form; no saved user data is used.
class Element {
  constructor(attrs = {}) { Object.assign(this, { id: '', name: '', placeholder: '', className: '', textContent: '', ...attrs }); }
  getAttribute(name) { return this[name] ?? null; }
  matches(selector) { return selector === ':disabled' && this.disabled === true; }
  closest(selector) { return selector === 'form' ? this.form : null; }
  querySelectorAll(selector) {
    if (selector === "input[type='password']") return this.controls.filter(e => e.type === 'password');
    if (selector.startsWith('button,')) return [new Element({ textContent: '로그인' })];
    return this.controls || [];
  }
}
class Input extends Element {
  constructor(attrs) { super({ type: 'text', value: '', maxLength: -1, ...attrs }); }
}

function setup(host = 'hec.recruiter.co.kr', pathname = '/v1/applicant/modify-resume/login', customControls = null) {
  const scope = new Element({ textContent: '이메일 이름 핸드폰 번호 비밀번호 로그인', controls: [] });
  const email = new Input({ name: 'email', placeholder: '이메일을 입력해주세요.', autocomplete: 'off', form: scope });
  const name = new Input({ name: 'name', placeholder: '이름을 입력해주세요.', form: scope });
  const phone = new Input({ name: 'phone', placeholder: '핸드폰 번호를 입력해주세요.', form: scope });
  const password = new Input({ name: 'password', type: 'password', form: scope });
  scope.controls = customControls || [email, name, phone, password];
  for (const control of scope.controls) control.form = scope;
  const context = vm.createContext({
    HTMLElement: Element, Element, HTMLInputElement: Input,
    HTMLTextAreaElement: class extends Element {}, HTMLSelectElement: class extends Element {},
    location: { hostname: host, pathname },
    document: {
      body: new Element(),
      createTreeWalker: () => ({ nextNode: () => false }),
      querySelectorAll: () => scope.controls
    },
    NodeFilter: { SHOW_TEXT: 4 },
    ProfileAutofillContent: {
      toSafeText: value => String(value ?? ''),
      normalizeLooseToken: value => String(value ?? '').toLowerCase().replace(/\s+/g, ''),
      isElementVisible: () => true,
      isOverlayElement: () => false,
      getElementMaxLength: element => element.maxLength > 0 ? element.maxLength : 0,
      findPhoneGroupScope: () => null,
      normalizePhoneNumber: value => String(value ?? '').replace(/\D/g, '')
    }
  });
  for (const file of ['content-constants.js', 'content-inference.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../content', file), 'utf8'), context);
  }
  return { app: context.ProfileAutofillContent, email, name, phone, password, controls: scope.controls };
}

test('recruiter modify-resume fields are inferred despite the login context', () => {
  const { app, email, name, phone, password } = setup();
  assert.equal(app.isLoginCredentialContext(email), true);
  assert.equal(app.isLoginCredentialContext(name), true);
  assert.equal(app.inferFieldType(email), 'email');
  assert.equal(app.inferFieldType(name), 'fullName');
  assert.equal(app.inferFieldType(phone), 'phone');
  assert.equal(app.isFillableElement(password), false);
  assert.equal(app.shouldIgnoreElement(password), true);
});

test('recruiter write-resume fields use the same exception', () => {
  const { app, email, name, phone, password } = setup(
    'vieworks.recruiter.co.kr',
    '/v1/applicant/write-resume/login'
  );
  assert.equal(app.inferFieldType(email), 'email');
  assert.equal(app.inferFieldType(name), 'fullName');
  assert.equal(app.inferFieldType(phone), 'phone');
  assert.equal(app.shouldIgnoreElement(password), true);
});

test('ordinary login pages and lookalike hosts keep their existing exclusion', () => {
  for (const [host, route] of [
    ['example.com', '/v1/applicant/modify-resume/login'],
    ['evilrecruiter.co.kr', '/v1/applicant/modify-resume/login'],
    ['recruiter.co.kr.example.com', '/v1/applicant/modify-resume/login'],
    ['hec.recruiter.co.kr', '/login'],
    ['hec.recruiter.co.kr', '/v1/applicant/read-resume/login']
  ]) {
    const { app, email, name } = setup(host, route);
    assert.equal(app.shouldIgnoreElement(email), true);
    assert.equal(app.shouldIgnoreElement(name), true);
  }
});

test('credential hints, security codes and non-editable fields cannot use the exception', () => {
  const { app, email } = setup();
  for (const autocomplete of ['username', 'current-password', 'one-time-code']) {
    email.autocomplete = autocomplete;
    assert.equal(app.shouldIgnoreElement(email), true);
  }
  email.autocomplete = 'off';
  email.placeholder = '인증번호';
  assert.equal(app.shouldIgnoreElement(email), true);
  email.placeholder = '이메일을 입력해주세요.';
  email.readOnly = true;
  assert.equal(app.shouldIgnoreElement(email), true);
  email.readOnly = false;
  email.disabled = true;
  assert.equal(app.shouldIgnoreElement(email), true);
});

test('NICE PASS push fields are inferred and security codes stay excluded', () => {
  const controls = [
    new Input({ name: 'userName' }),
    new Input({ name: 'mobileNo', type: 'tel' }),
    new Input({ name: 'captchaNo', placeholder: '보안문자 입력' })
  ];
  const { app } = setup(
    'nice.checkplus.co.kr',
    '/cert/mobileCert/push/certification',
    controls
  );
  assert.equal(app.inferFieldType(controls[0]), 'fullName');
  assert.equal(app.inferFieldType(controls[1]), 'phone');
  assert.equal(app.shouldIgnoreElement(controls[2]), true);
});

test('NICE SMS identity fields support opaque field names by safe page order', () => {
  const controls = [
    new Input({ name: 'input1' }),
    new Input({ name: 'input2', maxLength: 6 }),
    new Input({ name: 'input3', maxLength: 1 }),
    new Input({ name: 'input4', type: 'tel' }),
    new Input({ name: 'captcha', placeholder: '보안문자' })
  ];
  const { app } = setup(
    'nice.checkplus.co.kr',
    '/cert/mobileCert/sms/certification',
    controls
  );
  assert.deepEqual(
    controls.slice(0, 4).map(control => app.inferFieldType(control)),
    ['fullName', 'birthDate', 'residentRegistrationDigit', 'phone']
  );
  assert.equal(app.shouldIgnoreElement(controls[4]), true);
});

test('NICE field-order fallback does not apply off the certification route', () => {
  const controls = [new Input({ name: 'input1' }), new Input({ name: 'input2' })];
  const { app } = setup('nice.checkplus.co.kr', '/cert/mobileCert/push/confirm', controls);
  assert.equal(app.inferFieldType(controls[0]), null);
  assert.equal(app.inferFieldType(controls[1]), null);
});
