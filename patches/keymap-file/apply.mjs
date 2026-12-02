#!/usr/bin/env node
// Adds keymap export/import (JSON file) to the built LandsFall Harbour bundle.
// Usage (from the repository root): node patches/keymap-file/apply.mjs
// It finds assets/index-*.js referenced by index.html, injects the feature,
// writes the result under a new content-hashed name and updates index.html.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const indexPath = join(root, "index.html");
const html = readFileSync(indexPath, "utf8");
const m = html.match(/assets\/(index-[\w-]+\.js)/);
if (!m) throw new Error("index.html does not reference assets/index-*.js");
const oldName = m[1];
const oldPath = join(root, "assets", oldName);
let js = readFileSync(oldPath, "utf8");
if (js.includes("lfhKeymapFile")) {
  console.log(`${oldName} is already patched.`);
  process.exit(0);
}

const helpers = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "helpers.js"),
  "utf8",
).trim();

function replaceOnce(anchor, replacement) {
  const first = js.indexOf(anchor);
  if (first < 0 || js.indexOf(anchor, first + 1) >= 0)
    throw new Error(`anchor not found exactly once: ${anchor.slice(0, 80)}`);
  js = js.slice(0, first) + replacement + js.slice(first + anchor.length);
}

// 1. Module-level helpers (they use the bundle's own di / dv / Jd).
replaceOnce(
  "function e_({settingsRegistry:n}){",
  `${helpers}\nfunction e_({settingsRegistry:n}){`,
);

// 2. Component state for the file-operation status message.
replaceOnce(
  "[xe,it]=B.useState(null),",
  "[xe,it]=B.useState(null),[lfhMsg,lfhSetMsg]=B.useState(null),",
);

// 3. Handlers inside the main component (y = keymap state, te = behavior
//    details, fe = behavior names, Z/E = pending drafts, j/D = draft setters,
//    l = device name, dn = editable, Te = behavior loading, we = busy).
replaceOnce(
  "Oi=new Set,Ti=new Set,",
  "lfhExport=()=>{if(y.status!==\"ready\")return;try{lfhKeymapFile.download(lfhKeymapFile.build(y.data,te,fe,l));lfhSetMsg(\"キーマップをファイルに書き出しました。\")}catch(N){lfhSetMsg(N instanceof Error?N.message:\"書き出せませんでした。\")}}," +
    "lfhImport=()=>{lfhKeymapFile.pick().then(N=>{if(N===null)return;if(y.status!==\"ready\"||!dn||Z.length||Object.keys(E).length){lfhSetMsg(\"読み込み中に状態が変わったため中止しました。もう一度お試しください。\");return}const X=lfhKeymapFile.plan(N,y.data,te,fe);it(null),V(!1),j(X.drafts),D(X.nameDrafts),lfhSetMsg(lfhKeymapFile.summary(X))}).catch(N=>lfhSetMsg(N instanceof Error?N.message:\"読み込めませんでした。\"))}," +
    "Oi=new Set,Ti=new Set,",
);

// 4. Buttons in the keymap action bar (keymap page only, not gestures).
const saveButton =
  'h.jsx("button",{className:"primary-button",type:"button",disabled:!ls,onClick:()=>{Ri(!0)},children:"保存"})';
replaceOnce(
  saveButton,
  'Be==="#/keymap"&&h.jsx("button",{className:"secondary-button",type:"button",title:"現在のキーマップを JSON ファイルに保存します",disabled:we||Te||$e>0,onClick:lfhExport,children:"書き出し"}),' +
    'Be==="#/keymap"&&h.jsx("button",{className:"secondary-button",type:"button",title:"JSON ファイルのキーマップを読み込み、未保存の変更として反映します",disabled:!dn||Te||$e>0,onClick:lfhImport,children:"読み込み"}),' +
    saveButton,
);

// 5. Status message for file operations.
replaceOnce(
  'xe&&h.jsx("p",{role:"status",className:"keymap-help",children:xe})',
  'xe&&h.jsx("p",{role:"status",className:"keymap-help",children:xe}),Be==="#/keymap"&&lfhMsg&&h.jsx("p",{role:"status",className:"keymap-help",children:lfhMsg})',
);

const hash = createHash("sha256").update(js).digest("base64url").slice(0, 8);
const newName = `index-${hash}.js`;
writeFileSync(join(root, "assets", newName), js);
writeFileSync(indexPath, html.replace(oldName, newName));
if (newName !== oldName) unlinkSync(oldPath);
console.log(`patched ${oldName} -> ${newName}`);
