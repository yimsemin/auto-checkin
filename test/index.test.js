import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { fakeFetch, WEBHOOK } from "../dev/fake-fetch.js";

const FIRST = "0 17 * * *";
const RETRY = "30 17 * * *";
const ENV = {
  GAMES: "endfield,genshin,petit",
  ACCOUNT_TOKEN: "endfield-secret",
  HOYOLAB_COOKIE: "hoyolab-secret",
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

async function runScheduled(cron, env = ENV, scheduledTime) {
  let done;
  await worker.scheduled({ cron, scheduledTime }, env, { waitUntil: (p) => (done = p) });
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
  assert.equal(reports()[0].description.match(/출석 완료/g).length, 3);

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
  const { reports } = setup(ctx, { MOCK_ENDFIELD: "expired", MOCK_GENSHIN: "already" });
  await runScheduled(FIRST);

  const [report] = reports();
  const [done, rest] = report.description.split("이번에 출석하지 않은 항목");
  assert.match(done, /쁘띠플래닛\*\* 출석 완료/);
  assert.match(rest, /엔드필드\*\* 실패/);
  assert.match(rest, /원신\*\* 오늘은 이미 출석했습니다/);

  await runScheduled(RETRY); // 실패가 남아 있으면 재시도 결과도 알린다.
  assert.equal(reports().length, 2);
});

test("게임 UID는 알림과 로그에 남기지 않는다", async (ctx) => {
  const { logs, reports } = setup(ctx, { MOCK_ENDFIELD: "unverified" });
  await runScheduled(FIRST);

  assert.match(reports()[0].description, /반영을 확인하지 못했습니다/);
  assert.doesNotMatch(`${reports()[0].description}\n${logs.join("\n")}`, /900000001/);
});

test("서버가 여러 곳이면 캐릭터마다 출석하고, 하나라도 못 하면 그 게임은 실패로 남긴다", async (ctx) => {
  const { logs, reports } = setup(ctx, { MOCK_ENDFIELD: "one_server_fails" });
  const kv = fakeKv();
  await runScheduled(FIRST, { ...ENV, HISTORY: kv, SHOW_HISTORY: "on" });

  const { description } = reports()[0];
  assert.match(description, /엔드필드 \(Asia\)\*\* 출석 완료/);
  assert.match(description, /엔드필드 \(Americas\/Europe\)\*\* 실패/);
  assert.deepEqual(Object.values(await kv.get("history"))[0], { endfield: false, genshin: true, petit: true });
  assert.doesNotMatch(`${description}\n${logs.join("\n")}`, /90000000/);
});

test("고른 게임의 토큰·쿠키가 없으면 요청하지 않고 할 일을 알린다", async (ctx) => {
  const { requests, reports } = setup(ctx);
  await runScheduled(FIRST, { ...ENV, ACCOUNT_TOKEN: undefined, HOYOLAB_COOKIE: undefined });

  assert.ok(requests.every((r) => r.url === WEBHOOK));
  assert.match(reports()[0].description, /ACCOUNT_TOKEN 시크릿이 비어 있습니다\n→ README의 'SKPORT 토큰 넣기'/);
  assert.match(reports()[0].description, /HOYOLAB_COOKIE 시크릿이 비어 있습니다\n→ README의 'HoYoLAB 쿠키 넣기'/);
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
  assert.equal(text.match(/출석 완료/g).length, 3);
  assert.equal(reports().length, 1);
});

test("HoYoLAB의 인증 만료·추가 인증은 한 실행에서 다시 시도하지 않고, 쿠키는 남지 않는다", async (ctx) => {
  const { requests, logs, reports } = setup(ctx, { MOCK_GENSHIN: "expired", MOCK_PETIT: "captcha" });
  await runScheduled(FIRST);

  const hoyolab = requests.filter((r) => r.url.includes("hoyolab.com"));
  // 원신: 상태 조회 1번. 쁘띠플래닛: 상태 조회 1번 + 출석 요청 1번.
  assert.equal(hoyolab.length, 3);
  assert.ok(hoyolab.every((r) => r.init.redirect === "manual"));
  assert.doesNotMatch(logs.join("\n") + reports()[0].description, /hoyolab-secret/);
});

test("HoYoLAB의 예상 밖 오류 메시지는 로그와 알림에 남기지 않는다", async (ctx) => {
  const { logs, reports } = setup(ctx);
  const send = globalThis.fetch;
  ctx.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.includes("hoyolab.com")) throw new TypeError("invalid header: hoyolab-secret");
    return send(url, init);
  });
  await runScheduled(FIRST);

  assert.doesNotMatch(logs.join("\n") + reports()[0].description, /hoyolab-secret/);
});

test("GAMES로 고른 게임만 출석하고, SKPORT 로그인은 한 번만 한다", async (ctx) => {
  const { requests, reports } = setup(ctx);
  await runScheduled(FIRST, { ...ENV, GAMES: "endfield, Arknights,starrail,zzz,honkai3rd" });

  const { description } = reports()[0];
  assert.equal(description.match(/출석 완료/g).length, 5);
  assert.doesNotMatch(description, /원신|쁘띠플래닛/);
  assert.equal(requests.filter((r) => r.url.endsWith("/grant")).length, 1);
});

test("GAMES에 SKPORT 게임이 없으면 토큰 없이 동작하고, 모르는 이름은 실패로 알린다", async (ctx) => {
  const { requests, reports } = setup(ctx);
  await runScheduled(FIRST, { ...ENV, ACCOUNT_TOKEN: undefined, GAMES: "genshin,starail" });

  assert.ok(requests.every((r) => !/skport|gryphline/.test(r.url)));
  assert.match(reports()[0].description, /원신\*\* 출석 완료/);
  assert.match(reports()[0].description, /모르는 게임 이름입니다 \(starail\)/);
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

const HOYOLAB_IDS = ["genshin", "starrail", "zzz", "honkai3rd", "petit"];
const scenarios = (value) => Object.fromEntries(HOYOLAB_IDS.map((id) => [`MOCK_${id.toUpperCase()}`, value]));

test("HoYoLAB은 받은 일반 보상과 특별 출석 보상을 함께 알린다", async (ctx) => {
  const { requests, reports } = setup(ctx, scenarios("bonus"));
  await runScheduled(FIRST, { ...ENV, GAMES: `endfield,arknights,${HOYOLAB_IDS}` });

  const { description } = reports()[0];
  assert.match(description, /원신\*\* 출석 완료\n- mock reward 3 x1\n- 특별 출석 1일째 보상 x10000/);
  assert.match(description, /쁘띠플래닛\*\* 출석 완료\n- mock reward 3 x1\n- mock bonus \(특별 출석\) x5/);
  assert.ok(requests.length <= 50, `외부 요청 ${requests.length}번`);
});

test("특별 출석 일수가 늘지 않으면 특별 보상을 받았다고 알리지 않는다", async (ctx) => {
  const { reports } = setup(ctx, scenarios("bonus_full"));
  await runScheduled(FIRST);

  assert.match(reports()[0].description, /mock reward 3/);
  assert.doesNotMatch(reports()[0].description, /특별 출석/);
});

test("보상 조회가 실패해도 성공한 출석은 성공이다", async (ctx) => {
  const { reports } = setup(ctx, scenarios("no_rewards"));
  await runScheduled(FIRST);

  assert.equal(reports()[0].description.match(/출석 완료/g).length, 3);
});

function fakeKv() {
  const store = new Map();
  return {
    get: async (key) => (store.has(key) ? JSON.parse(store.get(key)) : null),
    put: async (key, value) => void store.set(key, value),
  };
}

test("출석 기록은 날짜별로 재시도 결과까지 반영하고, 실행이 없던 날도 보여준다", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-11T00:00:00Z") });
  setup(ctx);
  const env = { ...ENV, HISTORY: fakeKv(), SHOW_HISTORY: "on\n" };
  const fetchOk = globalThis.fetch;
  const down = (url, init) => (url.includes("hoyolab.com") ? Promise.reject(new TypeError()) : fetchOk(url, init));

  // 12-08: HoYoLAB 실패로 끝남. 12-09: 실행 없음. 12-10: 첫 실행 실패 후 재시도 성공.
  ctx.mock.method(globalThis, "fetch", down);
  await runScheduled(FIRST, env, Date.parse("2026-12-07T17:00:00Z"));
  await runScheduled(FIRST, env, Date.parse("2026-12-09T17:00:00Z"));
  ctx.mock.method(globalThis, "fetch", fetchOk);
  await runScheduled(RETRY, env, Date.parse("2026-12-09T17:30:00Z"));

  const text = await (await worker.fetch(new Request("https://worker.test/history"), env)).text();
  assert.deepEqual(text.split("\n").slice(2), [
    "2026-12-10  ✅ 엔드필드  ✅ 원신  ✅ 쁘띠플래닛",
    "2026-12-09  기록 없음",
    "2026-12-08  ✅ 엔드필드  ❌ 원신  ❌ 쁘띠플래닛",
  ]);
});

test("출석 기록 저장이 실패해도 알림은 보내고, 켜지 않으면 기록도 /history도 없다", async (ctx) => {
  const { reports } = setup(ctx);
  const broken = { get: async () => Promise.reject(new Error("kv down")) };
  await runScheduled(FIRST, { ...ENV, HISTORY: broken, SHOW_HISTORY: "on" });
  assert.equal(reports().length, 1);

  const kv = fakeKv();
  const off = { ...ENV, HISTORY: kv };
  await runScheduled(FIRST, off);
  assert.equal(await kv.get("history"), null);
  const res = await worker.fetch(new Request("https://worker.test/history"), off);
  assert.equal(await res.text(), "auto-checkin 동작 중");
});
