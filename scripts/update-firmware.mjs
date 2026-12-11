#!/usr/bin/env node
// Replaces the bundled firmware with the UF2 files of one build.
// Usage (from the repository root):
//   node scripts/update-firmware.mjs <directory with the four UF2s> <branch> <commit>
// Expects landsfall_{left,right}-{central,peripheral}-xiao-ble-zmk.uf2, and
// takes settings_reset-xiao-ble-zmk.uf2 as well when the directory has it.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [source, branch, commit] = process.argv.slice(2);
if (!source || !branch || !/^[0-9a-f]{40}$/.test(commit ?? ""))
  throw new Error("usage: update-firmware.mjs <directory> <branch> <full commit sha>");
const target = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "firmware");
const files = [];
for (const central of ["left", "right"])
  for (const side of ["left", "right"]) {
    const role = side === central ? "central" : "peripheral";
    const name = `landsfall_${side}-${role}-xiao-ble-zmk.uf2`;
    const bytes = readFileSync(join(source, name));
    files.push({ central, side, role, name, size: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex") });
  }
const describe = (name) => {
  const bytes = readFileSync(join(source, name));
  return { name, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
};
const resetName = "settings_reset-xiao-ble-zmk.uf2";
const reset = existsSync(join(source, resetName)) ? describe(resetName) : undefined;
for (const old of readdirSync(target)) if (old.endsWith(".uf2")) unlinkSync(join(target, old));
for (const file of reset ? [...files, reset] : files) copyFileSync(join(source, file.name), join(target, file.name));
writeFileSync(join(target, "manifest.json"), JSON.stringify({
  format: "landsfall-harbour-firmware", version: 1,
  board: "xiao_ble//zmk", softdevice: "S140 v7", appStart: "0x27000",
  source: { branch, commit },
  builtAt: new Date().toISOString().slice(0, 10), files, reset,
}, null, 2) + "\n");
console.log(`public/firmware/ now holds ${files.length + (reset ? 1 : 0)} UF2 files from ${branch} ${commit.slice(0, 7)}`);
