# Profile Autofill Assistant ✨🧩📝

Chrome과 Microsoft Edge에서 사용할 수 있는 확장 프로그램으로 폼 필드 의미를 추론하고, 저장한 프로필 값을 빠르게 추천/자동 입력하는 프로젝트입니다.  
현재 구조는 `extension-load` 없이 **루트 폴더 하나만 그대로 로드**하는 방식입니다. 🚀📦

## 한눈에 보기 👀💡

- 🧠 `name`, `id`, `placeholder`, `label`, 주변 문맥을 보고 필드 의미를 추론합니다. 라벨이 입력칸보다 여러 단계 위에 있는 React형 채용 양식(나인하이어 등)도 인식합니다.
- 💾 팝업에서 프로필 정보를 입력하면 **자동 저장**됩니다. 여러 프로필(개인/회사 지원용 등)을 전환할 수 있습니다.
- 🪄 입력칸을 누르면 추천 카드가 뜨고, 같은 지원서의 빈 칸을 **한 번에 채우기**할 수 있습니다.
- ⚡ 팝업 상단에서 현재 페이지에 채울 수 있는 칸 수를 보여 주고, **모두 채우기**와 **다시 연결**을 제공합니다.
- 👤 Greenhouse 등의 First/Last name 칸에는 성과 이름을 나눠 넣습니다. 학교명·회사명·보호자 연락처·영문 이름 칸에는 추천하지 않습니다.
- 🔒 비밀번호/인증번호/숨김 필드는 건너뜁니다.

## 현재 파일 구조 🗂️📚

```text
프로젝트 루트/
├─ README.md
├─ manifest.json
├─ assets/
│  ├─ fonts/
│  └─ icons/
├─ background/
│  └─ storage-access.js
├─ content/
│  ├─ content.css
│  ├─ content-constants.js
│  ├─ content-settings.js
│  ├─ content-inference.js
│  ├─ content-normalizers.js
│  ├─ content-consent.js
│  ├─ content-overlay.js
│  ├─ content-choice.js
│  ├─ content-controller.js
│  └─ content-main.js
├─ docs/
│  └─ design/
│     ├─ popup-preview/       # 기존 팝업 캡처
│     └─ reference-round-4/  # 디자인 시안과 브리프
├─ popup/
│  ├─ popup.html
│  ├─ popup.css
│  ├─ popup-constants.js
│  ├─ popup-domain.js
│  ├─ popup-repository.js
│  ├─ popup-page.js
│  ├─ popup-view.js
│  ├─ popup-controller.js
│  └─ popup-main.js
├─ shared/
│  └─ site-policy.js
├─ tests/
│  ├─ RECRUITMENT-SUPPORT.md
│  └─ fixtures/
└─ tools/
   ├─ demo-form.html
   └─ preview-server.cjs
```

## 폴더/파일 역할 설명 🧭🛠️

### 루트 파일 🌟

- `manifest.json` 📄
  Chrome Extension Manifest V3 설정 파일입니다. 팝업, 아이콘, 권한, content script 등록 정보가 들어 있습니다.

### `content/` 폴더 🔍⌨️

웹페이지에 직접 주입되는 content script 모듈들입니다.

- `content.css` 🖌️
  웹페이지에 표시되는 추천 오버레이의 스타일입니다.
- `content-constants.js` 📌
  공통 상수 모음입니다.
- `content-settings.js` ⚙️
  저장된 설정/프로필을 불러오는 로직입니다.
- `content-inference.js` 🧠
  입력 필드 의미를 추론하는 핵심 규칙 로직입니다.
- `content-normalizers.js` 🧹
  텍스트 정규화 관련 유틸입니다.
- `content-consent.js` ✅
  자동 입력 전 사용자 의도/동의 흐름을 다룹니다.
- `content-overlay.js` 💬
  추천 카드를 닫힌 Shadow DOM과 브라우저 최상위 레이어(popover)에 렌더링합니다. 페이지 CSS나 모달 창에 가려지지 않습니다. 팝업의 "모두 채우기"도 여기서 처리합니다.
- `content-choice.js` 📶
  통신사 선택 버튼형 본인인증 화면에서 저장한 통신사를 추천합니다.
- `content-controller.js` 🎮
  포커스 변화, 입력 이벤트, 오버레이 동작을 조정합니다.
- `content-main.js` 🚀
  content script 시작점입니다. 확장 업데이트 후 남아 있던 이전 버전 스크립트를 새 스크립트가 대체합니다.

### `popup/` 폴더 🪟🧾

확장 프로그램 팝업 내부 동작을 담당하는 모듈들입니다.

- `popup.html` / `popup.css` 🎛️🎨
  확장 프로그램 팝업의 마크업과 스타일입니다.
- `popup-constants.js` 📌
  팝업 전용 상수 정의입니다.
- `popup-domain.js` 🧠
  프로필 데이터 해석/가공 로직입니다.
- `popup-repository.js` 💾
  Chrome storage 저장/불러오기 로직입니다.
- `popup-page.js` 🔌
  현재 탭의 연결 상태 확인, 다시 연결, 모두 채우기를 담당합니다.
- `popup-view.js` 🎨
  팝업 UI 렌더링 및 DOM 반영 로직입니다.
- `popup-controller.js` 🎛️
  버튼 클릭, 저장, 삭제, 프로필 전환 같은 사용자 액션을 제어합니다.
- `popup-main.js` ▶️
  팝업 시작점입니다.

### 정적 리소스 🎁🖼️

- `assets/icons/` 🟦
  확장 아이콘 및 브랜드 이미지입니다.
- `assets/fonts/` 🔤
  팝업/오버레이에 사용하는 폰트 파일입니다.

### 테스트와 디자인 자료

- [데모 폼](tools/demo-form.html)은 브라우저에서 자동 입력을 직접 확인할 때 사용합니다.
- [채용 양식 호환성](tests/RECRUITMENT-SUPPORT.md)에는 테스트 범위와 사이트별 동작을 기록합니다.
- [디자인 자료](docs/design/)에는 보관할 팝업 캡처와 시안을 둡니다. 새 자동화 결과는 Git에서 제외되는 `output/`에 저장할 수 있습니다.
- 팝업을 미리 보려면 `node tools/preview-server.cjs`를 실행하고 터미널에 표시되는 주소를 엽니다.

## 설치 방법 🧷🚀

1. Chrome은 `chrome://extensions`, Microsoft Edge는 `edge://extensions` 를 엽니다. 🌐
2. 오른쪽 위에서 **개발자 모드**를 켭니다. 🛠️
3. **압축해제된 확장 프로그램을 로드합니다** 를 누릅니다. 📂
4. **`manifest.json`이 있는 프로젝트 루트 폴더를 선택**합니다. ✅
5. 확장 프로그램이 로드되면 팝업을 열어 프로필 정보를 저장합니다. 💾
6. 필요하면 `tools/demo-form.html`을 브라우저에서 열어 바로 테스트합니다. 🧪

### Microsoft Edge 사용 안내

- 최신 데스크톱 Microsoft Edge에서 **개발자 모드 → 압축 풀린 확장 로드(Load unpacked)**를 선택하고, `manifest.json`이 들어 있는 이 프로젝트 루트 폴더를 지정합니다. Chrome과 Edge에서 같은 폴더를 사용합니다.
- Edge의 확장 프로그램 메뉴에서 **Profile Autofill Assistant**를 열고 프로필을 저장하세요. `chrome.storage.local`은 브라우저별 저장소이므로 Chrome에 저장한 프로필이 Edge로 자동 이전되지는 않습니다.
- 사용하려는 채용 사이트에 대한 확장 프로그램의 사이트 접근 권한을 허용한 뒤 페이지를 새로고침합니다.
- 코드를 업데이트한 뒤에는 각 브라우저의 확장 프로그램 관리 화면에서 확장을 **새로고침**하고, 열려 있던 채용 사이트도 새로고침합니다.
- 로컬 `tools/demo-form.html`을 사용할 때는 확장 프로그램의 **세부 정보 → 파일 URL에 대한 액세스 허용**을 켜야 합니다.

현재 구현은 Chromium 기반 두 브라우저가 공유하는 Manifest V3와 `chrome.*` API를 사용합니다. 별도 Edge 전용 빌드나 API 이름 변경은 필요하지 않습니다. 코드/API 호환성을 검토했으며, Edge에 실제 설치한 뒤의 동작 검증은 별도로 필요합니다.

공식 문서: [Chrome 확장의 Edge 호환성](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/port-chrome-extension), [Edge 로컬 설치 방법](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading).

## 확장 프로그램이 반응하지 않을 때 🩺

1. 팝업을 열고 상단 카드를 확인합니다.
   - **.dev 사이트에서는 자동 입력이 꺼져 있어요** → 도메인이 `.dev`로 끝나는 사이트에서는 입력 추천, 모두 채우기, 약관 자동 동의가 비활성화됩니다.
   - **연결이 끊겼어요** → `다시 연결`을 누르면 새로고침 없이 동작합니다. (확장 업데이트 직후 열려 있던 탭에서 생깁니다. 0.2.0부터는 업데이트 시 열린 탭에 자동으로 다시 연결합니다.)
   - **이 페이지에서는 쓸 수 없어요** → `chrome://`, 웹 스토어 같은 브라우저 보호 페이지입니다.
   - **연결됨 · 채울 칸이 아직 없어요** → 지원서 화면으로 이동한 뒤 입력칸을 눌러 보세요.
2. `chrome://extensions` → 확장 프로그램 세부정보 → **사이트 액세스**가 "모든 사이트에서"인지 확인합니다.
3. 로컬 `tools/demo-form.html`은 **파일 URL에 대한 액세스 허용**이 필요합니다.

## 동작 흐름 요약 🔄⚡

1. 🪟 팝업에서 사용자 프로필을 입력합니다(자동 저장).
2. 🌍 사용자가 웹페이지의 입력창에 포커스합니다.
3. 🧠 content script가 필드 의미를 추론합니다.
4. 💬 적절한 값이 있으면 추천 카드를 보여 줍니다.
5. ✍️ `입력`으로 현재 칸만, `빈 칸 한 번에 채우기`로 같은 지원서의 빈 칸을 모두 채웁니다. 팝업의 `모두 채우기`도 같은 동작입니다.

## 테스트 🧪

```powershell
npm install --prefix "$env:TEMP/profile-autofill-test-deps" jsdom --no-audit --no-fund
$env:NODE_PATH = "$env:TEMP/profile-autofill-test-deps/node_modules"
node --test tests/*.test.cjs tests/*.integration.cjs
```

## 개발 시 참고사항 🧑‍💻📎

- 📦 현재는 빌드 산출물 폴더를 따로 두지 않고 **루트 파일을 직접 로드**하는 구조입니다.
- 🧱 content script 경로를 변경하면 `manifest.json`, `background/storage-access.js`, `popup/popup-page.js`를 함께 갱신합니다. JavaScript 파일 순서는 실행 순서와 같습니다.
- 🧪 UI를 빠르게 확인할 때는 `tools/demo-form.html`을 사용합니다.
- 🔐 `storage`, `scripting`, `webNavigation` 권한과 사이트 접근 권한을 사용하며, 프로필 데이터는 각 브라우저의 로컬 저장소에 보관됩니다.
- 🚫 `extension-load` 폴더는 제거되었으므로, 앞으로는 루트 기준으로만 관리하면 됩니다.

## 추천 작업 순서 ✅✨

- 1. `manifest.json` 확인하기 📄
- 2. `popup/` 로 저장 로직 이해하기 💾
- 3. `content/` 로 추론/오버레이 흐름 보기 🧠💬
- 4. `tools/demo-form.html`로 직접 테스트하기 🧪

## 메모 📝🌈

이 프로젝트는 MVP 성격이 강해서 구조가 비교적 단순합니다.  
대신 `popup/` 과 `content/` 역할이 명확히 나뉘어 있어서, 기능 확장이나 리팩터링도 비교적 수월한 편입니다. 🙌✨
# Account-Management
