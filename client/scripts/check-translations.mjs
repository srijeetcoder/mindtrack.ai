import fs from "node:fs";
import path from "node:path";

const sourceRoot = path.resolve("src");
const enPath = path.join(sourceRoot, "locales", "en.json");
const bnPath = path.join(sourceRoot, "locales", "bn.json");
const en = JSON.parse(fs.readFileSync(enPath, "utf8"));
const bn = JSON.parse(fs.readFileSync(bnPath, "utf8"));

function flatten(value, prefix = "", output = new Map()) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, output);
    }
  } else {
    output.set(prefix, value);
  }
  return output;
}

const enFlat = flatten(en);
const bnFlat = flatten(bn);
const errors = [];

for (const key of enFlat.keys()) {
  if (!bnFlat.has(key)) errors.push(`Missing Bengali key: ${key}`);
}
for (const key of bnFlat.keys()) {
  if (!enFlat.has(key)) errors.push(`Missing English key: ${key}`);
}

// Technical tokens that are intentionally identical in both languages.
const identicalAllowed = new Set(["langToggle", "history.generatedQuestionId", "settings.deleteTypePlaceholder"]);
const hasBengali = (text) => /[\u0980-\u09FF]/.test(text);

for (const [key, enValue] of enFlat.entries()) {
  const bnValue = bnFlat.get(key);
  if (typeof enValue !== "string" || typeof bnValue !== "string") {
    errors.push(`Key is not a string in both locales: ${key}`);
    continue;
  }
  if (!enValue.trim()) errors.push(`Empty English value: ${key}`);
  if (!bnValue.trim()) {
    errors.push(`Empty Bengali value: ${key}`);
    continue;
  }
  if ((!hasBengali(bnValue) || bnValue === enValue) && !identicalAllowed.has(key)) {
    errors.push(`Untranslated Bengali value (English fallback leak): ${key} => "${bnValue}"`);
  }
  const enVars = [...enValue.matchAll(/\{\{([^}]+)\}\}/g)].map((match) => match[1].trim()).sort();
  const bnVars = [...bnValue.matchAll(/\{\{([^}]+)\}\}/g)].map((match) => match[1].trim()).sort();
  if (enVars.join(",") !== bnVars.join(",")) {
    errors.push(`Interpolation variable mismatch at ${key}: en=[${enVars}] bn=[${bnVars}]`);
  }
}

const files = [];
function visit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) visit(fullPath);
    else if (/\.(tsx?|jsx?)$/.test(entry.name)) files.push(fullPath);
  }
}
visit(sourceRoot);

const usedKeys = new Set();
const namespaces = new Set();
for (const key of enFlat.keys()) namespaces.add(key.split(".")[0]);

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  for (const match of source.matchAll(/\bt\(\s*["']([^"']+)["']/g)) {
    usedKeys.add(match[1]);
  }
  // Keys stored in data structures and passed to t(label) at render time.
  const namespacePattern = new RegExp(`["']((?:${[...namespaces].join("|")})\\.[A-Za-z0-9_.]+)["']`, "g");
  for (const match of source.matchAll(namespacePattern)) {
    usedKeys.add(match[1]);
  }
  // Dynamic template keys such as t(`status.${value}`): verify the prefix exists.
  for (const match of source.matchAll(/\bt\(\s*`([A-Za-z0-9_.]+)\.\$\{/g)) {
    const prefix = match[1];
    const hasChild = [...enFlat.keys()].some((key) => key.startsWith(`${prefix}.`));
    if (!hasChild) errors.push(`Missing translation namespace prefix: ${prefix}`);
  }
}

for (const key of usedKeys) {
  if (!enFlat.has(key)) errors.push(`Used key missing from English locale: ${key}`);
  if (!bnFlat.has(key)) errors.push(`Used key missing from Bengali locale: ${key}`);
}

if (errors.length) {
  console.error("Translation completeness check failed:\n" + errors.map((error) => ` - ${error}`).join("\n"));
  process.exit(1);
}

console.log(
  `Translation completeness passed: ${enFlat.size} keys in parity, ${usedKeys.size} used keys verified, no English fallback leaks.`
);
