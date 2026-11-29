const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

class Element {
  constructor(attrs = {}) {
    Object.assign(this, { id: '', name: '', placeholder: '', textContent: '', innerText: '', parentElement: null, events: [], ...attrs });
  }
  getAttribute(name) { return this[name] ?? null; }
  setAttribute(name, value) { this[name] = value; }
  removeAttribute(name) { delete this[name]; }
  dispatchEvent(event) { this.events.push(event.type); return true; }
  focus() { this.focused = true; }
}

class Input extends Element {
  constructor(attrs = {}) { super({ type: 'text', value: '', maxLength: -1, ...attrs }); }
}

class TextArea extends Input {}

class Select extends Element {
  constructor(attrs = {}) {
    super({ value: '', options: [], selectedIndex: 0, ...attrs });
  }
}

class Scope extends Element {
  constructor(text, controls) {
    super({ innerText: text, textContent: text });
    this.controls = controls;
    for (const control of controls) control.parentElement = this;
  }
  querySelectorAll() { return this.controls; }
}

function setup(text, controls) {
  const body = new Element();
  const scope = new Scope(text, controls);
  scope.parentElement = body;
  const context = vm.createContext({
    HTMLElement: Element,
    HTMLInputElement: Input,
    HTMLTextAreaElement: TextArea,
    HTMLSelectElement: Select,
    Event: class Event { constructor(type, options) { this.type = type; this.options = options; } },
    InputEvent: class InputEvent { constructor(type, options) { this.type = type; this.options = options; } },
    KeyboardEvent: class KeyboardEvent { constructor(type, options) { this.type = type; this.options = options; } },
    navigator: { clipboard: { writeText: async value => { context.copiedText = value; } } },
    document: { body },
    window: {
      setTimeout: callback => { callback(); return 1; },
      clearTimeout: () => {},
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      innerHeight: 900,
      innerWidth: 1200
    },
    ProfileAutofillContent: {
      toSafeText: value => String(value ?? ''),
      normalizePhoneNumber: value => String(value ?? '').replace(/\D/g, ''),
      isElementVisible: () => true,
      inferFieldType: control => /email|mail/i.test(control.name) ? 'email' : 'phone',
      hasPhonePrefixSibling: () => false,
      queueAutoAgree: () => {}
    }
  });
  for (const file of ['content-constants.js', 'content-normalizers.js', 'content-overlay.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../content', file), 'utf8'), context);
  }
  return { app: context.ProfileAutofillContent, scope };
}

test('secure keyboard fields are copied for a real paste instead of being assigned', async () => {
  const phone = new Input({ name: 'mobileNo', 'data-enc': 'on' });
  const { app } = setup('휴대폰 번호', [phone]);
  app.state.activeSuggestion = {
    element: phone,
    fieldType: 'phone',
    rawValue: '01012345678',
    value: '01012345678',
    relatedFields: []
  };

  assert.equal(await app.fillSuggestedValue(), undefined);
  assert.equal(phone.value, '');
  assert.equal(phone.focused, true);
  assert.deepEqual(phone.events, []);
});

test('three phone inputs receive 3-4-4 segments', () => {
  const controls = [
    new Input({ name: 'phone1' }),
    new Input({ name: 'phone2' }),
    new Input({ name: 'phone3' })
  ];
  const { app } = setup('휴대폰 번호 - -', controls);
  assert.deepEqual(Array.from(app.getSegmentedFieldGroup(controls[1], 'phone', '01012345678')), controls);
  assert.deepEqual(
    controls.map(control => app.normalizeElementValue(control, '01012345678', 'phone')),
    ['010', '1234', '5678']
  );
});

test('one fill action populates every input in a segmented phone group', () => {
  const controls = [
    new Input({ name: 'phone1' }),
    new Input({ name: 'phone2' }),
    new Input({ name: 'phone3' })
  ];
  const { app } = setup('휴대폰 번호 - -', controls);
  app.state.activeSuggestion = {
    element: controls[1],
    fieldType: 'phone',
    rawValue: '01012345678',
    value: '1234',
    relatedFields: []
  };
  app.fillSuggestedValue();
  assert.deepEqual(controls.map(control => control.value), ['010', '1234', '5678']);
  assert.deepEqual(controls.map(control => control.events), [
    ['input', 'keyup', 'change'],
    ['input', 'keyup', 'change'],
    ['input', 'keyup', 'change']
  ]);
});

test('a phone field in an identity form never groups with name and birth-date fields', () => {
  const controls = [
    new Input({ name: 'userName', value: '홍길동' }),
    new Input({ name: 'birthDate', value: '990101', maxLength: 6 }),
    new Input({ name: 'residentDigit', value: '1', maxLength: 1 }),
    new Input({ name: 'mobileNo', type: 'tel' })
  ];
  const { app } = setup('이름 생년월일 통신사 휴대폰 번호', controls);
  assert.equal(app.getSegmentedFieldGroup(controls[3], 'phone', '01012345678'), null);
  app.state.activeSuggestion = {
    element: controls[3],
    fieldType: 'phone',
    rawValue: '01012345678',
    value: '01012345678',
    relatedFields: []
  };
  app.fillSuggestedValue();
  assert.deepEqual(controls.map(control => control.value),
    ['홍길동', '990101', '1', '01012345678']);
});

test('explicit adjacent phone segments still fill inside a mixed form', () => {
  const controls = [
    new Input({ name: 'userName', value: '홍길동' }),
    new Input({ name: 'phone1' }),
    new Input({ name: 'phone2' }),
    new Input({ name: 'phone3' })
  ];
  const { app } = setup('이름 휴대폰 번호', controls);
  assert.deepEqual(Array.from(app.getSegmentedFieldGroup(controls[1], 'phone', '01012345678')),
    controls.slice(1));
  app.state.activeSuggestion = {
    element: controls[1],
    fieldType: 'phone',
    rawValue: '01012345678',
    value: '010',
    relatedFields: []
  };
  app.fillSuggestedValue();
  assert.deepEqual(controls.map(control => control.value),
    ['홍길동', '010', '1234', '5678']);
});

test('a contact name beside a phone number is not treated as a phone segment', () => {
  const controls = [
    new Input({ name: 'contactName', value: '홍길동' }),
    new Input({ name: 'contactPhone' })
  ];
  const { app } = setup('연락처', controls);
  assert.equal(app.getSegmentedFieldGroup(controls[1], 'phone', '01012345678'), null);
});

test('two complete phone fields are not split into number segments', () => {
  const controls = [
    new Input({ name: 'mobileNo', value: '01099998888' }),
    new Input({ name: 'homeTel' })
  ];
  const { app } = setup('휴대폰 번호 집 전화번호', controls);
  assert.equal(app.getSegmentedFieldGroup(controls[1], 'phone', '0212345678'), null);
  app.state.activeSuggestion = {
    element: controls[1],
    fieldType: 'phone',
    rawValue: '0212345678',
    value: '0212345678',
    relatedFields: []
  };
  app.fillSuggestedValue();
  assert.deepEqual(controls.map(control => control.value),
    ['01099998888', '0212345678']);
});

test('ten-digit phone numbers receive 3-3-4 segments', () => {
  const controls = [
    new Input({ name: 'phone1', maxLength: 3 }),
    new Input({ name: 'phone2', maxLength: 4 }),
    new Input({ name: 'phone3', maxLength: 4 })
  ];
  const { app } = setup('전화번호 - -', controls);
  assert.deepEqual(
    controls.map(control => app.normalizeElementValue(control, '0101234567', 'phone')),
    ['010', '123', '4567']
  );
});

test('two email inputs receive local and domain parts', () => {
  const controls = [new Input({ name: 'email1' }), new Input({ name: 'email2' })];
  const { app } = setup('이메일 @', controls);
  assert.deepEqual(Array.from(app.getSegmentedFieldGroup(controls[0], 'email', 'hello@example.com')), controls);
  assert.deepEqual(
    controls.map(control => app.normalizeElementValue(control, 'hello@example.com', 'email')),
    ['hello', 'example.com']
  );
});

test('one fill action populates every input in a segmented email group', () => {
  const controls = [new Input({ name: 'email1' }), new Input({ name: 'email2' })];
  const { app } = setup('이메일 @', controls);
  app.state.activeSuggestion = {
    element: controls[0],
    fieldType: 'email',
    rawValue: 'hello@example.com',
    value: 'hello',
    relatedFields: []
  };
  app.fillSuggestedValue();
  assert.deepEqual(controls.map(control => control.value), ['hello', 'example.com']);
});

test('three email inputs receive local, domain, and top-level domain parts', () => {
  const controls = [
    new Input({ name: 'email1' }),
    new Input({ name: 'email2' }),
    new Input({ name: 'email3' })
  ];
  const { app } = setup('이메일 @ .', controls);
  assert.deepEqual(
    controls.map(control => app.normalizeElementValue(control, 'hello@example.co.kr', 'email')),
    ['hello', 'example.co', 'kr']
  );
});

test('email domain selects use the matching option value', () => {
  const controls = [
    new Input({ name: 'emailId' }),
    new Select({
      name: 'emailDomain',
      options: [
        { value: '', textContent: '직접 입력' },
        { value: 'gmail', textContent: 'gmail.com' },
        { value: 'naver', textContent: 'naver.com' }
      ]
    })
  ];
  const { app } = setup('이메일 @', controls);
  assert.equal(app.normalizeElementValue(controls[0], 'hello@gmail.com', 'email'), 'hello');
  assert.equal(app.normalizeElementValue(controls[1], 'hello@gmail.com', 'email'), 'gmail');
});
