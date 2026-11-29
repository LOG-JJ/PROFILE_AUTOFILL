// Run with jsdom installed: node tests/nice-dom.integration.cjs
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const dom = new JSDOM(`<form><div class="inner"><div class="group_smsway"><ul class="step_list">
<li class="step_item on"><div class="step_box"><input id="userName" name="userName" placeholder="이름"><label for="userName">이름</label></div></li>
<li class="step_item step_tel"><div class="step_box"><input id="mobileNo" name="mobileNo" placeholder="휴대폰번호" maxlength="11" data-enc="on"><label for="mobileNo">휴대폰번호</label></div></li>
<li class="step_item step_captcha"><div class="step_box"><input id="captchaAnswer" name="captchaAnswer" placeholder="보안문자 입력"><label for="captchaAnswer">보안문자 입력</label></div></li>
</ul><button class="btnUserName">다음</button></div></div></form>`, {
  url: 'https://nice.checkplus.co.kr/cert/mobileCert/push/certification',
  runScripts: 'outside-only', pretendToBeVisual: true
});
const w = dom.window;
// jsdom lacks CSS.escape; all fixture identifiers are plain ASCII.
w.CSS = { escape: value => value };
let copiedText = '';
Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async value => { copiedText = value; } } });
(async () => {
try {
  const files = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'))).content_scripts[0].js;
  for (const file of files.filter(file => !file.endsWith('content-main.js'))) {
    w.eval(fs.readFileSync(path.join(root, file), 'utf8'));
  }
  const app = w.ProfileAutofillContent;
  app.state.settings = app.normalizeSettings({ profile: { fullName: '테스트', phone: '01012345678' } });
  const nameButton = w.document.querySelector('.btnUserName');
  const phoneStep = w.document.querySelector('.step_tel');
  const captchaStep = w.document.querySelector('.step_captcha');
  w.document.getElementById('userName').addEventListener('keyup', () => nameButton.classList.add('show'));
  w.document.getElementById('mobileNo').addEventListener('keyup', () => captchaStep.classList.add('on'));
  const name = w.document.getElementById('userName');
  assert.equal(app.inferFieldType(name), 'fullName');
  app.state.activeElement = name;
  app.refreshSuggestion(name);
  app.state.overlay.querySelector('button').click();
  assert.equal(name.value, '테스트');
  console.log('userName: inference, overlay, Fill and resulting value verified');

  const phone = w.document.getElementById('mobileNo');
  assert.equal(app.inferFieldType(phone), 'phone');
  app.state.activeElement = phone;
  app.refreshSuggestion(phone);
  await app.fillSuggestedValue();
  assert.equal(phone.value, '');
  assert.equal(copiedText, '01012345678');
  phone.value = copiedText;
  phone.dispatchEvent(new w.Event('input', { bubbles: true }));
  phone.dispatchEvent(new w.KeyboardEvent('keyup', { bubbles: true, key: '8' }));
  assert.equal(phone.value, '01012345678');
  console.log('mobileNo: secure value copied and real-paste path verified');
  assert.equal(nameButton.classList.contains('show'), true);
  assert.equal(phoneStep.classList.contains('on'), false);
  assert.equal(captchaStep.classList.contains('on'), true);
  console.log('NICE keyup-driven button and next-field transitions verified');
  assert.equal(app.shouldIgnoreElement(w.document.getElementById('captchaAnswer')), true);
  console.log('Sibling CAPTCHA remains excluded');
} finally {
  w.close();
}
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
