import fs from "node:fs";
import path from "node:path";

const sourceRoot = path.resolve("src");
const i18nPath = path.join(sourceRoot, "i18n.ts");
const dictionary = fs.readFileSync(i18nPath, "utf8");
const files = [];

function visit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) visit(fullPath);
    else if (/\.(tsx?|jsx?)$/.test(entry.name) && fullPath !== i18nPath) files.push(fullPath);
  }
}

visit(sourceRoot);
const usedKeys = new Set();
for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  for (const match of source.matchAll(/\bt\(["']([^"']+)["']\)/g)) usedKeys.add(match[1]);
}

const missing = [...usedKeys].filter((key) => {
  const leaf = key.split(".").at(-1);
  const property = new RegExp(`\\b${leaf.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:`, "g");
  return [...dictionary.matchAll(property)].length < 2;
});

if (missing.length) {
  console.error(`Missing bilingual translation entries: ${missing.join(", ")}`);
  process.exit(1);
}
console.log(`Translation key check passed for ${usedKeys.size} literal keys.`);
