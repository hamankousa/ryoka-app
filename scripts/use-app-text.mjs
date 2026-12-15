// Codemod: make files import Text/TextInput from src/ui/fonts/Text (font-aware)
// instead of react-native. Usage: node scripts/use-app-text.mjs <file>...
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const target = path.join(root, "src/ui/fonts/Text");

for (const file of process.argv.slice(2)) {
  const abs = path.resolve(file);
  if (abs.startsWith(path.join(root, "src/ui/fonts"))) continue;
  let src = readFileSync(abs, "utf8");
  const re = /import\s*\{([^}]*)\}\s*from\s*"react-native";/m;
  const m = src.match(re);
  if (!m) continue;
  const names = m[1].split(",").map((s) => s.trim()).filter(Boolean);
  const moved = names.filter((n) => n === "Text" || n === "TextInput");
  if (moved.length === 0) continue;
  const kept = names.filter((n) => !moved.includes(n));
  let rel = path.relative(path.dirname(abs), target).split(path.sep).join("/");
  if (!rel.startsWith(".")) rel = "./" + rel;
  const rnImport = kept.length ? `import { ${kept.join(", ")} } from "react-native";` : "";
  const appImport = `import { ${moved.join(", ")} } from "${rel}";`;
  src = src.replace(re, [rnImport, appImport].filter(Boolean).join("\n"));
  writeFileSync(abs, src);
  console.log("updated", file, moved.join(","));
}
