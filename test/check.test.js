import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { check } from "../scripts/check.js";

const ENV = { WORKER_URL: "https://worker.test/", RUN_KEY: "secret-key" };

test("Worker의 /run 결과를 그대로 보여 준다", async (ctx) => {
  ctx.mock.method(console, "log", () => {});
  const send = (url) => worker.fetch(new Request(url), { RUN_KEY: ENV.RUN_KEY });

  const { ok, text } = await check(ENV, send);
  assert.equal(ok, true);
  assert.match(text, /로그인 정보가 없습니다/);
});

test("열쇠가 틀리거나 Worker에 열쇠가 없으면 실패다", async () => {
  for (const env of [{ RUN_KEY: "other" }, {}]) {
    const result = await check(ENV, (url) => worker.fetch(new Request(url), env));
    assert.equal(result.ok, false);
  }
});

test("열쇠는 출력에 남기지 않고, https가 아니면 보내지 않는다", async () => {
  const failed = await check(ENV, async (url) => {
    throw new TypeError(`fetch failed: ${url}`);
  });
  assert.doesNotMatch(failed.text, /secret-key/);

  const send = () => assert.fail("요청하면 안 된다");
  assert.equal((await check({ ...ENV, WORKER_URL: "http://worker.test" }, send)).ok, false);
  assert.match((await check({ RUN_KEY: "k" }, send)).text, /WORKER_URL/);
});
