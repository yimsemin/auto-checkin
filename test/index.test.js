import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { fakeFetch, WEBHOOK } from "../dev/fake-fetch.js";

const FIRST = "0 17 * * *";
const RETRY = "30 17 * * *";
const ENV = {
  GAMES: "endfield,arknights",
  ACCOUNT_TOKEN: "endfield-secret",
  DISCORD_WEBHOOK: WEBHOOK,
  RUN_KEY: "k",
};

function setup(ctx, scenarios = {}) {
  const fake = fakeFetch(scenarios);
  const requests = [];
  const logs = [];
  for (const level of ["log", "error"]) ctx.mock.method(console, level, (line) => logs.push(line));
  ctx.mock.method(globalThis, "fetch", (url, init = {}) => {
    requests.push({ url, init });
    return fake(url, init);
  });
  const reports = () => requests.filter((r) => r.url === WEBHOOK).map((r) => JSON.parse(r.init.body).embeds[0]);
  return { requests, logs, reports };
}

async function runScheduled(cron, env = ENV) {
  let done;
  await worker.scheduled({ cron }, env, { waitUntil: (p) => (done = p) });
  await done;
}

test("예약 시각은 KST 02:00과 02:30이다", () => {
  const toml = readFileSync(new URL("../wrangler.sample.toml", import.meta.url), "utf8");
  assert.ok(toml.includes(`crons = ["${FIRST}", "${RETRY}"]`));
  assert.ok(toml.includes(`RETRY_CRON = "${RETRY}"`));
});

test("모두 되면 알림을 한 번 보내고, 재시도는 조용히 끝난다", async (ctx) => {
  const { reports } = setup(ctx);
  await runScheduled(FIRST);
  assert.equal(reports()[0].description.match(/출석 완료/g).length, 2);

  await runScheduled(RETRY);
  assert.equal(reports().length, 1);
});

test("시각을 바꾸면 설정한 재시도 시각을 따른다", async (ctx) => {
  const { reports } = setup(ctx);
  const env = { ...ENV, RETRY_CRON: "30 20 * * *" };
  await runScheduled("0 20 * * *", env);
  await runScheduled("30 20 * * *", env);
  assert.equal(reports().length, 1);
});

test("한 게임이 실패해도 나머지는 출석하고, 못 한 것을 한 알림에 모은다", async (ctx) => {
  const { reports } = setup(ctx, { MOCK_ENDFIELD: "unverified" });
  await runScheduled(FIRST);

  const [report] = reports();
  const [done, rest] = report.description.split("이번에 출석하지 않은 항목");
  assert.match(done, /명일방주\*\* 출석 완료/);
  assert.match(rest, /엔드필드\*\* 실패/);

  await runScheduled(RETRY); // 실패가 남아 있으면 재시도 결과도 알린다.
  assert.equal(reports().length, 2);
});

test("게임 UID는 알림과 로그에 남기지 않는다", async (ctx) => {
  const { logs, reports } = setup(ctx, { MOCK_ENDFIELD: "unverified" });
  await runScheduled(FIRST);

  assert.match(reports()[0].description, /반영을 확인하지 못했습니다/);
  assert.doesNotMatch(`${reports()[0].description}\n${logs.join("\n")}`, /900000001/);
});

test("서버가 여러 곳이면 캐릭터마다 출석하고, 하나가 실패해도 알린다", async (ctx) => {
  const { logs, reports } = setup(ctx, { MOCK_ENDFIELD: "one_server_fails" });
  await runScheduled(FIRST);

  const { description } = reports()[0];
  assert.match(description, /엔드필드 \(Asia\)\*\* 출석 완료/);
  assert.match(description, /엔드필드 \(Americas\/Europe\)\*\* 실패/);
  assert.doesNotMatch(`${description}\n${logs.join("\n")}`, /90000000/);
});

test("고른 게임의 토큰이 없으면 요청하지 않고 할 일을 알린다", async (ctx) => {
  const { requests, reports } = setup(ctx);
  await runScheduled(FIRST, { ...ENV, ACCOUNT_TOKEN: undefined });

  assert.ok(requests.every((r) => r.url === WEBHOOK));
  assert.match(reports()[0].description, /ACCOUNT_TOKEN 시크릿이 비어 있습니다\n→ README의 'SKPORT 토큰 넣기'/);
});

test("게임을 고르지 않으면 아무 게임도 요청하지 않고 알린다", async (ctx) => {
  const { requests, reports } = setup(ctx);
  await runScheduled(FIRST, { ...ENV, GAMES: undefined });

  assert.ok(requests.every((r) => r.url === WEBHOOK));
  assert.match(reports()[0].description, /출석할 게임을 고르지 않았습니다/);
});

test("수동 실행은 열쇠가 맞을 때만 고른 게임을 처리하고 결과를 보여준다", async (ctx) => {
  const { requests, reports } = setup(ctx);
  const run = (key) => worker.fetch(new Request(`https://worker.test/run?key=${key}`), ENV);

  assert.equal((await run("wrong")).status, 403);
  assert.equal(requests.length, 0);

  const text = await (await run("k")).text();
  assert.equal(text.match(/출석 완료/g).length, 2);
  assert.equal(reports().length, 1);
});

test("GAMES로 고른 게임만 출석하고, SKPORT 로그인은 한 번만 한다", async (ctx) => {
  const { requests, reports } = setup(ctx);
  await runScheduled(FIRST, { ...ENV, GAMES: "endfield, Arknights" });

  const { description } = reports()[0];
  assert.equal(description.match(/출석 완료/g).length, 2);
  assert.equal(requests.filter((r) => r.url.endsWith("/grant")).length, 1);
});

test("모르는 게임 이름은 실패로 알리고, 나머지는 출석한다", async (ctx) => {
  const { reports } = setup(ctx);
  await runScheduled(FIRST, { ...ENV, GAMES: "arknights,arknigts" });

  assert.match(reports()[0].description, /명일방주\*\* 출석 완료/);
  assert.match(reports()[0].description, /모르는 게임 이름입니다 \(arknigts\)/);
});

test("명일방주의 이미 출석 응답은 실패로 알리지 않는다", async (ctx) => {
  const { reports } = setup(ctx, { MOCK_ARKNIGHTS: "already" });
  await runScheduled(FIRST, { ...ENV, GAMES: "arknights" });

  assert.match(reports()[0].description, /명일방주\*\* 오늘은 이미 출석했습니다/);
});

test("명일방주는 받은 보상이 없는 성공 응답을 출석 완료로 알리지 않는다", async (ctx) => {
  const { reports } = setup(ctx, { MOCK_ARKNIGHTS: "no_award" });
  await runScheduled(FIRST, { ...ENV, GAMES: "arknights" });

  assert.match(reports()[0].description, /명일방주\*\* 실패: .*반영을 확인하지 못했습니다/);
});
