const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const popupPath = "/" + require("../manifest.json").action.default_popup;
const fixture = {
  enableSuggestions: true, autoAgreeTerms: false, activeProfileId: "qa-default",
  profiles: [
    {
      id: "qa-default",
      name: "내 정보",
      updatedAt: 1,
      profile: {
        fullName: "김민서",
        englishLastName: "Kim",
        englishFirstName: "Minseo",
        email: "minseo@example.com",
        phone: "01012345678",
        carrier: "SKT",
        company: "비바리퍼블리카",
        gender: "여성",
        birthDate: "1995-03-14",
        postalCode: "06236",
        addressLine1: "서울특별시 강남구 테헤란로 142",
        addressLine2: "아크플레이스 12층"
      }
    }
  ]
};
const previewScript = 'globalThis.chrome ||= {}; chrome.storage = { local: { async get(key) { const saved = localStorage.getItem(key); return { [key]: saved ? JSON.parse(saved) : ' + JSON.stringify(fixture) + ' }; }, async set(value) { for (const [key, data] of Object.entries(value)) localStorage.setItem(key, JSON.stringify(data)); } } };';
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
const previewServer = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  res.setHeader("Cache-Control", "no-store");
  if (url.pathname === "/__preview/storage.js") {
    res.setHeader("Content-Type", types[".js"]);
    res.end(previewScript); return;
  }
  if (url.pathname === "/" || url.pathname === "/popup.html") {
    res.writeHead(302, { Location: popupPath + url.search });
    res.end(); return;
  }
  const file = path.resolve(root, "." + decodeURIComponent(url.pathname));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (error, data) => {
    if (error) { res.writeHead(404); res.end("Not found"); return; }
    res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
    if (url.pathname === popupPath && url.searchParams.has("preview")) {
      data = data.toString().replace("</head>", '    <script src="/__preview/storage.js"></script>\n  </head>');
    }
    res.end(data);
  });
}).listen(0, "127.0.0.1", () => process.stdout.write(`Popup preview: http://127.0.0.1:${previewServer.address().port}${popupPath}?preview=1\n`));
