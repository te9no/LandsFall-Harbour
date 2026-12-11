#!/usr/bin/env node
// The firmware source is private. This repository may carry built UF2 images
// and their manifest, never firmware source files. Fails when one is tracked.
import { execFileSync } from "node:child_process";

const banned = /\.(c|h|cc|cpp|hpp|proto|options|dts|dtsi|overlay|keymap|conf|defconfig)$|(^|\/)(Kconfig[^/]*|CMakeLists\.txt|west\.yml)$/i;
const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
const found = tracked.filter((path) => banned.test(path));
if (found.length) {
  console.error("Firmware source files must not be committed to this repository:");
  for (const path of found) console.error(`  ${path}`);
  process.exit(1);
}
console.log(`ok: ${tracked.length} tracked files, no firmware source.`);
