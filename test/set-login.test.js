import { test } from "node:test";
import assert from "node:assert/strict";
import { run, TARGETS } from "../scripts/set-login.js";

async function register(ctx, target, clipboard, putOk = true) {
  const output = [];
  for (const level of ["log", "error"]) ctx.mock.method(console, level, (line) => output.push(line));
  const stored = [];
  let cleared = false;
  const ok = await run(TARGETS[target], {
    waitForCopy: async () => {},
    readClipboard: () => clipboard,
    clearClipboard: () => (cleared = true),
    putSecret: (name, value) => {
      stored.push([name, value]);
      return putOk;
    },
  });
  assert.doesNotMatch(output.join("\n"), /secret/);
  return { ok, stored, cleared };
}

const TOKEN = "secret%2Btoken%2Fvalue1234";
test("SKPORT 토큰을 등록하고 클립보드를 비운다", async (ctx) => {
  assert.deepEqual(await register(ctx, "skport", `${TOKEN}\r\n`), {
    ok: true,
    stored: [["ACCOUNT_TOKEN", TOKEN]],
    cleared: true,
  });
});

test("복사한 것이 로그인 정보가 아니면 등록하지 않는다", async (ctx) => {
  const wrong = [
    ["skport", "node scripts/set-login.js skport"],
    ["skport", "https://game.skport.com/endfield/sign-in"],
    ["skport", ""],
  ];
  for (const [target, clipboard] of wrong) {
    assert.deepEqual(await register(ctx, target, clipboard), { ok: false, stored: [], cleared: false }, clipboard);
  }
});

test("등록에 실패하면 클립보드를 남겨 둔다", async (ctx) => {
  const { ok, cleared } = await register(ctx, "skport", TOKEN, false);
  assert.deepEqual({ ok, cleared }, { ok: false, cleared: false });
});
