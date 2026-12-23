import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("오류 종류 코드마다 알림 문구와 docs/error-codes.md 항목이 있다", () => {
  const worker = read("../src/index.js");
  const doc = read("../docs/error-codes.md");
  const check = (source, errorClass, table, extra) => {
    const thrown = [...read(source).matchAll(new RegExp(`${errorClass}\\([^"\\n]*"(\\w+)"`, "g"))].map((m) => m[1]);
    const block = worker.split(`const ${table} = {`)[1].split("\n};")[0];
    // 캐릭터가 없다는 코드는 알림에 나오지 않아 문구가 없다.
    const hidden = ["role_not_found", "no_character"];
    for (const kind of new Set([...thrown, ...extra].filter((k) => !hidden.includes(k)))) {
      assert.match(block, new RegExp(`^  ${kind}: `, "m"), `index.js의 ${table}에 ${kind} 없음`);
      assert.ok(doc.includes(`\`${kind}\``), `docs/error-codes.md에 ${kind} 없음`);
    }
  };
  check("../src/skport.js", "new SkportError", "ERROR_REASON", ["unknown"]);
  check("../src/hoyolab.js", "new HoyolabError", "HOYOLAB_REASON", [
    "auth_expired",
    "verification_required",
    "request_failed",
    "unknown",
  ]);
});

test("알림이 안내하는 제목은 README에 있다", () => {
  const quoted = [...read("../src/index.js").matchAll(/README의 '([^']+)'/g)].map((m) => m[1]);
  assert.ok(quoted.length);
  for (const title of quoted) assert.match(read("../README.md"), new RegExp(`^#+ (?:\\d\\S*: )?${title}\\r?$`, "m"), title);
});
