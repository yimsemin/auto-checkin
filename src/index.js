// 게임 일일 출석 Cloudflare Worker: SKPORT와 HoYoLAB의 게임. 게임마다 계정 하나(SKPORT는 그 계정의 모든 캐릭터).
// - 출석할 게임: 로그인 정보(ACCOUNT_TOKEN·HOYOLAB_COOKIE)를 등록한 곳의 모든 게임. 캐릭터가 없는 게임은 알리지 않는다
// - 숨긴 게임(선택): HIDE_GAMES 시크릿에 적은 게임은 출석하되 Discord 알림에서만 뺀다
// - 예약 실행(Cron): wrangler.toml의 [triggers]에 적힌 시각에 자동 출석
// - 수동 실행: https://<워커 주소>/run?key=<RUN_KEY>
// - 출석 기록(선택): SHOW_HISTORY 시크릿이 on이면 예약 실행 결과를 HISTORY(KV)에 남기고 /history로 보여 준다

import { timingSafeEqual } from "node:crypto";
import { historyText, recordHistory } from "./history.js";
import { checkIn as checkInHoyolab, GAMES as HOYOLAB_GAMES, HoyolabError } from "./hoyolab.js";
import { openSession, parseToken, GAMES as SKPORT_GAMES, SkportError } from "./skport.js";

// 두 번째 Cron(재시도). 시각을 바꾼 설치는 wrangler.toml의 RETRY_CRON 값을 쓴다.
const DEFAULT_RETRY_CRON = "30 17 * * *";
const COLOR = { claimed: 0xffd700, already: 0x3498db, failed: 0xe74c3c };
const TEXT = { "Content-Type": "text/plain; charset=utf-8" };
// 알림에 표시할 이름과 이미지. Discord 웹후크에 설정한 값보다 우선한다.
const SENDER = {
  username: "출석냥이 (Check-in Cat)",
  avatar_url: "https://raw.githubusercontent.com/yimsemin/auto-checkin/main/assets/avatar.png",
};
const PLATFORMS = { skport: "SKPORT", hoyolab: "HoYoLAB" };
// 계정에 그 게임의 캐릭터가 없다는 종류 코드. 하지 않는 게임이므로 알리지 않는다.
const NO_CHARACTER = ["role_not_found", "no_character"];
// 출석 기록에 표시할 이름. 게임을 특정할 수 없는 실패는 SKPORT·HoYoLAB 이름으로 남는다.
const HISTORY_NAMES = [
  ...SKPORT_GAMES,
  ...HOYOLAB_GAMES,
  ...Object.entries(PLATFORMS).map(([id, name]) => ({ id, name })),
];

// 실패 알림의 이유 문구. 키는 오류 종류 코드(docs/error-codes.md)다.
const ERROR_REASON = {
  token_invalid: (detail) => `ACCOUNT_TOKEN이 만료되었거나 잘못되었습니다 (${detail})`,
  login_failed: (detail) => `SKPORT 로그인에 실패했습니다 (${detail})`,
  role_lookup_failed: (detail) => `캐릭터 조회에 실패했습니다 (${detail})`,
  status_failed: (detail) => `출석 상태 조회에 실패했습니다 (${detail})`,
  claim_failed: (detail) => `출석에 실패했습니다 (${detail})`,
  claim_unverified: (detail) => `출석 요청은 성공으로 응답했지만 반영을 확인하지 못했습니다 (${detail})`,
  bad_response: (detail) => `SKPORT 응답을 해석하지 못했습니다 (${detail})`,
  unknown: (detail) => `예상하지 못한 오류가 발생했습니다 (${detail})`,
};

const HOYOLAB_REASON = {
  auth_expired: "HOYOLAB_COOKIE가 만료되었거나 잘못되었습니다",
  verification_required: "추가 인증이 필요합니다. 공식 출석 페이지에서 직접 출석하세요",
  request_failed: "HoYoLAB 요청이 실패했습니다",
  bad_response: "HoYoLAB 응답을 해석하지 못했습니다",
  claim_unverified: "출석 요청 후에도 출석이 반영되지 않았습니다",
  unknown: "예상하지 못한 오류가 발생했습니다",
};

// SKPORT·HoYoLAB에 공통인 설정 문제의 이유 문구.
const COMMON_REASON = {
  no_login: "로그인 정보가 없습니다 (ACCOUNT_TOKEN, HOYOLAB_COOKIE)",
  no_characters: "등록한 계정에서 게임 캐릭터를 하나도 찾지 못했습니다",
};

// 사용자가 직접 해결할 수 있는 실패에 붙이는 안내. 따옴표 안은 README의 제목이다.
const NEXT_STEP = {
  no_login: "README의 '로그인 정보 넣기'를 따라 하세요",
  no_characters: "README의 '로그인 정보 넣기'를 따라 게임을 하는 계정의 값을 넣으세요",
  token_invalid: "README의 'SKPORT 토큰 넣기'를 따라 다시 넣으세요",
  auth_expired: "README의 'HoYoLAB 쿠키 넣기'를 따라 다시 넣으세요",
};

/** 게임을 특정할 수 없는 실패. 게임마다 되풀이하지 않고 SKPORT·HoYoLAB 이름으로 한 번만 알린다. */
const platformFailure = (platform, kind, detail = "") => ({
  game: platform,
  name: PLATFORMS[platform],
  platform,
  status: "failed",
  kind,
  detail,
});

function skportError(e) {
  const known = e instanceof SkportError;
  return { kind: known ? e.kind : "unknown", detail: known ? e.detail : String(e?.message ?? e) };
}

/** 캐릭터마다 결과 하나. 한 캐릭터의 실패는 다른 캐릭터의 출석을 막지 않는다. */
async function runSkportGame(game, session) {
  const base = { game: game.id, name: game.name, platform: "skport" };
  let characters;
  try {
    characters = game.characters(session);
  } catch (e) {
    return [{ ...base, status: "failed", ...skportError(e) }];
  }
  const results = [];
  for (const [index, character] of characters.entries()) {
    const label = character.server || `${index + 1}번째 캐릭터`;
    const name = characters.length > 1 ? `${game.name} (${label})` : game.name;
    try {
      const r = await character.checkIn();
      results.push({ ...base, name, status: r.status, rewards: r.rewards });
    } catch (e) {
      results.push({ ...base, name, status: "failed", ...skportError(e) });
    }
  }
  return results;
}

/** SKPORT 로그인은 한 번만 하고 SKPORT 게임들이 함께 쓴다. */
async function runSkport(token) {
  let session;
  try {
    session = await openSession(token);
  } catch (e) {
    const { kind, detail } = skportError(e);
    return [platformFailure("skport", kind, detail)];
  }
  return (await Promise.all(SKPORT_GAMES.map((game) => runSkportGame(game, session)))).flat();
}

async function runHoyolabGame(game, cookie) {
  const base = { game: game.id, name: game.name, platform: "hoyolab" };
  try {
    const send = (url, init) => fetch(url, init);
    return { ...base, ...(await checkInHoyolab(send, game, cookie)) };
  } catch (e) {
    const known = e instanceof HoyolabError;
    // 알 수 없는 오류의 메시지에는 요청 헤더(쿠키)가 섞일 수 있어 종류 이름만 남긴다.
    return { ...base, status: "failed", kind: known ? e.kind : "unknown", detail: known ? e.detail : String(e?.name) };
  }
}

async function runHoyolab(cookie) {
  const results = await Promise.all(HOYOLAB_GAMES.map((game) => runHoyolabGame(game, cookie)));
  // 모든 게임이 같은 이유로 실패하면(쿠키 만료·접속 장애 등) 어떤 게임을 하는지 알 수 없어 한 번만 알린다.
  const [first] = results;
  const allFailed = results.every((r) => r.status === "failed" && r.kind === first.kind);
  if (!allFailed || NO_CHARACTER.includes(first.kind)) return results;
  return [platformFailure("hoyolab", first.kind, first.detail)];
}

/** 캐릭터가 없는 게임은 뺀다. 하나도 남지 않으면 다른 계정의 값일 수 있어 알린다. */
function withCharacters(platform, results) {
  const found = results.filter((r) => !NO_CHARACTER.includes(r.kind));
  return found.length ? found : [platformFailure(platform, "no_characters")];
}

function log(results) {
  for (const r of results) console.log(`[${r.name}] ${r.status}${r.kind ? ` ${r.kind}: ${r.detail}` : ""}`);
}

/** SKPORT와 HoYoLAB, 게임마다 따로 처리하므로 한쪽의 실패는 다른 쪽에 영향을 주지 않는다. */
async function runAll(env) {
  const token = parseToken(env.ACCOUNT_TOKEN);
  const cookie = env.HOYOLAB_COOKIE;
  const runs = [];
  if (token) runs.push(runSkport(token).then((r) => withCharacters("skport", r)));
  if (cookie) runs.push(runHoyolab(cookie).then((r) => withCharacters("hoyolab", r)));
  const results = runs.length
    ? (await Promise.all(runs)).flat()
    : [{ name: "설정", status: "failed", kind: "no_login", detail: "" }];
  log(results);
  return results;
}

function describe(r) {
  const rewards = (r.rewards ?? [])
    .map((x) => (x.name ? `- ${x.name} x${x.count}` : `- 보상 ID ${x.id}`))
    .join("\n");
  const withRewards = (head) => (rewards ? `${head}\n${rewards}` : head);
  if (r.status === "claimed") return withRewards(`✅ **${r.name}** 출석 완료`);
  if (r.status === "already") return withRewards(`☑️ **${r.name}** 오늘은 이미 출석했습니다`);
  const reason =
    COMMON_REASON[r.kind] ??
    (r.platform === "hoyolab"
      ? `${HOYOLAB_REASON[r.kind]}${r.detail ? ` (${r.detail})` : ""}`
      : ERROR_REASON[r.kind](r.detail));
  const next = NEXT_STEP[r.kind];
  return `❌ **${r.name}** 실패: ${reason}${next ? `\n→ ${next}` : ""}`;
}

/** 출석한 것을 먼저, 이번에 출석하지 않은 것(실패·이미 출석)을 모아서 뒤에 적는다. */
function report(results) {
  const done = results.filter((r) => r.status === "claimed").map(describe);
  const rest = ["failed", "already"].flatMap((s) => results.filter((r) => r.status === s)).map(describe);
  if (rest.length) rest.unshift("**이번에 출석하지 않은 항목**");
  return [...done, ...rest].join("\n\n");
}

/** Discord 알림에 넣을 결과. HIDE_GAMES의 게임은 뺀다. SKPORT·HoYoLAB 전체의 실패는 남는다. */
function visible(env, results) {
  const hidden = String(env.HIDE_GAMES ?? "").toLowerCase().split(/[,\s]+/);
  return results.filter((r) => !hidden.includes(r.game));
}

async function notifyDiscord(env, results) {
  if (!env.DISCORD_WEBHOOK || !results.length) return;
  const failed = results.some((r) => r.status === "failed");
  const claimed = results.some((r) => r.status === "claimed");
  const body = {
    ...SENDER,
    embeds: [
      {
        title: failed ? "게임 출석 실패 있음" : "게임 출석 결과",
        description: report(results),
        color: failed ? COLOR.failed : claimed ? COLOR.claimed : COLOR.already,
        footer: { text: "auto-checkin (Cloudflare Workers)" },
        timestamp: new Date().toISOString(),
      },
    ],
  };
  const res = await fetch(env.DISCORD_WEBHOOK, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) console.log(`discord webhook failed: HTTP ${res.status}`);
}

// 켜기·끄기는 서버에 남는 시크릿으로 정한다. 어느 컴퓨터에서 배포해도 설정이 유지된다.
const historyOn = (env) => Boolean(env.HISTORY) && String(env.SHOW_HISTORY ?? "").trim().toLowerCase() === "on";

function keyMatches(given, expected) {
  const a = Buffer.from(String(given ?? ""));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

export default {
  // 예약 실행: 첫 실행은 항상 알리고, 재시도는 새로 출석했거나 실패했을 때만 알린다.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const results = await runAll(env);
        if (historyOn(env)) {
          // 기록 실패는 알림에 영향을 주지 않는다.
          await recordHistory(env.HISTORY, results, event.scheduledTime).catch((e) => console.log(`history failed: ${e?.name}`));
        }
        const shown = visible(env, results);
        const news = shown.some((r) => r.status === "claimed" || r.status === "failed");
        if (event.cron !== (env.RETRY_CRON || DEFAULT_RETRY_CRON) || news) await notifyDiscord(env, shown);
      })(),
    );
  },

  // 수동 실행: 모든 결과를 화면에 보여주고, 알림도 보낸다.
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/history" && historyOn(env)) {
      return new Response(await historyText(env.HISTORY, HISTORY_NAMES), { headers: TEXT });
    }
    if (url.pathname !== "/run" || !env.RUN_KEY) return new Response("auto-checkin 동작 중", { headers: TEXT });
    if (!keyMatches(url.searchParams.get("key"), env.RUN_KEY)) {
      return new Response("key가 맞지 않습니다", { status: 403, headers: TEXT });
    }
    const results = await runAll(env);
    await notifyDiscord(env, visible(env, results));
    return new Response(report(results).replaceAll("**", ""), { headers: TEXT });
  },
};
