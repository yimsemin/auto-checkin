// 게임 일일 출석 Cloudflare Worker: SKPORT와 HoYoLAB의 게임. 게임마다 계정 하나(SKPORT는 그 계정의 모든 캐릭터).
// - 출석할 게임: GAMES 시크릿(쉼표로 구분한 게임 이름)에 적은 것만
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
const ALL_GAMES = [
  ...SKPORT_GAMES.map((game) => ({ ...game, platform: "skport" })),
  ...HOYOLAB_GAMES.map((game) => ({ ...game, platform: "hoyolab" })),
];

// 실패 알림의 이유 문구. 키는 오류 종류 코드(docs/error-codes.md)다.
const ERROR_REASON = {
  no_games: () => "출석할 게임을 고르지 않았습니다",
  unknown_game: (detail) => `모르는 게임 이름입니다 (${detail})`,
  no_tokens: () => "ACCOUNT_TOKEN 시크릿이 비어 있습니다",
  token_invalid: (detail) => `ACCOUNT_TOKEN이 만료되었거나 잘못되었습니다 (${detail})`,
  login_failed: (detail) => `SKPORT 로그인에 실패했습니다 (${detail})`,
  role_lookup_failed: (detail) => `캐릭터 조회에 실패했습니다 (${detail})`,
  role_not_found: (_, name) => `이 계정에 연결된 ${name} 캐릭터를 찾지 못했습니다`,
  status_failed: (detail) => `출석 상태 조회에 실패했습니다 (${detail})`,
  claim_failed: (detail) => `출석에 실패했습니다 (${detail})`,
  claim_unverified: (detail) => `출석 요청은 성공으로 응답했지만 반영을 확인하지 못했습니다 (${detail})`,
  bad_response: (detail) => `SKPORT 응답을 해석하지 못했습니다 (${detail})`,
  unknown: (detail) => `예상하지 못한 오류가 발생했습니다 (${detail})`,
};

const HOYOLAB_REASON = {
  no_cookie: "HOYOLAB_COOKIE 시크릿이 비어 있습니다",
  auth_expired: "HOYOLAB_COOKIE가 만료되었거나 잘못되었습니다",
  verification_required: "추가 인증이 필요합니다. 공식 출석 페이지에서 직접 출석하세요",
  no_character: "계정에서 게임 캐릭터를 찾지 못했습니다",
  request_failed: "HoYoLAB 요청이 실패했습니다",
  bad_response: "HoYoLAB 응답을 해석하지 못했습니다",
  claim_unverified: "출석 요청 후에도 출석이 반영되지 않았습니다",
  unknown: "예상하지 못한 오류가 발생했습니다",
};

// 사용자가 직접 해결할 수 있는 실패에 붙이는 안내. 따옴표 안은 README의 제목이다.
const NEXT_STEP = {
  no_games: "README의 '게임 고르기'를 따라 하는 게임을 등록하세요",
  unknown_game: "README의 '게임 고르기'에 있는 이름으로 다시 등록하세요",
  no_tokens: "README의 'SKPORT 토큰 넣기'를 따라 하세요",
  token_invalid: "README의 'SKPORT 토큰 넣기'를 따라 다시 넣으세요",
  no_cookie: "README의 'HoYoLAB 쿠키 넣기'를 따라 하세요",
  auth_expired: "README의 'HoYoLAB 쿠키 넣기'를 따라 다시 넣으세요",
  role_not_found: "하지 않는 게임이면 README의 '게임 고르기'를 따라 빼세요",
  no_character: "하지 않는 게임이면 README의 '게임 고르기'를 따라 빼세요",
};

/** 캐릭터마다 결과 하나. 한 캐릭터의 실패는 다른 캐릭터의 출석을 막지 않는다. */
async function runSkport(game, token, session) {
  const base = { game: game.id, name: game.name, platform: game.platform };
  const failed = (e, name = game.name) => {
    const known = e instanceof SkportError;
    return {
      ...base,
      name,
      status: "failed",
      kind: known ? e.kind : "unknown",
      detail: known ? e.detail : String(e?.message ?? e),
    };
  };
  if (!token) return [failed(new SkportError("no_tokens"))];

  let characters;
  try {
    characters = game.characters(await session());
  } catch (e) {
    return [failed(e)];
  }
  const results = [];
  for (const [index, character] of characters.entries()) {
    const label = character.server || `${index + 1}번째 캐릭터`;
    const name = characters.length > 1 ? `${game.name} (${label})` : game.name;
    try {
      const r = await character.checkIn();
      results.push({ ...base, name, status: r.status, rewards: r.rewards });
    } catch (e) {
      results.push(failed(e, name));
    }
  }
  return results;
}

async function runHoyolab(env, game) {
  const base = { game: game.id, name: game.name, platform: game.platform };
  if (!env.HOYOLAB_COOKIE) return { ...base, status: "failed", kind: "no_cookie", detail: "" };
  try {
    const send = (url, init) => fetch(url, init);
    return { ...base, ...(await checkInHoyolab(send, game, env.HOYOLAB_COOKIE)) };
  } catch (e) {
    const known = e instanceof HoyolabError;
    // 알 수 없는 오류의 메시지에는 요청 헤더(쿠키)가 섞일 수 있어 종류 이름만 남긴다.
    return { ...base, status: "failed", kind: known ? e.kind : "unknown", detail: known ? e.detail : String(e?.name) };
  }
}

function log(results) {
  for (const r of results) console.log(`[${r.name}] ${r.status}${r.kind ? ` ${r.kind}: ${r.detail}` : ""}`);
}

/** GAMES 값에서 출석할 게임을 고른다. 비었거나 모르는 이름은 조용히 넘기지 않고 실패로 알린다. */
function selectGames(raw) {
  const wanted = [...new Set(String(raw ?? "").toLowerCase().split(/[,\s]+/).filter(Boolean))];
  const problem = (kind, detail = "") => ({ name: "GAMES", status: "failed", kind, detail });
  const problems = wanted.length
    ? wanted.filter((id) => !ALL_GAMES.some((game) => game.id === id)).map((id) => problem("unknown_game", id.slice(0, 20)))
    : [problem("no_games")];
  return { games: ALL_GAMES.filter((game) => wanted.includes(game.id)), problems };
}

/** 게임마다 따로 처리하므로 한 게임의 실패는 다른 게임에 영향을 주지 않는다. */
async function runAll(env) {
  const { games, problems } = selectGames(env.GAMES);
  const token = parseToken(env.ACCOUNT_TOKEN);
  // SKPORT 로그인은 한 번만 하고 SKPORT 게임들이 함께 쓴다.
  let opened;
  const session = () => (opened ??= openSession(token));
  const results = (
    await Promise.all(
      games.map((game) => (game.platform === "skport" ? runSkport(game, token, session) : runHoyolab(env, game))),
    )
  ).flat();
  results.push(...problems);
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
    r.platform === "hoyolab"
      ? `${HOYOLAB_REASON[r.kind]}${r.detail ? ` (${r.detail})` : ""}`
      : ERROR_REASON[r.kind](r.detail, r.name);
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

async function notifyDiscord(env, results) {
  if (!env.DISCORD_WEBHOOK) return;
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
        const news = results.some((r) => r.status === "claimed" || r.status === "failed");
        if (event.cron !== (env.RETRY_CRON || DEFAULT_RETRY_CRON) || news) await notifyDiscord(env, results);
      })(),
    );
  },

  // 수동 실행: 결과를 화면에 보여주고, 알림도 항상 보낸다.
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/history" && historyOn(env)) {
      return new Response(await historyText(env.HISTORY, ALL_GAMES), { headers: TEXT });
    }
    if (url.pathname !== "/run" || !env.RUN_KEY) return new Response("auto-checkin 동작 중", { headers: TEXT });
    if (!keyMatches(url.searchParams.get("key"), env.RUN_KEY)) {
      return new Response("key가 맞지 않습니다", { status: 403, headers: TEXT });
    }
    const results = await runAll(env);
    await notifyDiscord(env, results);
    return new Response(report(results).replaceAll("**", ""), { headers: TEXT });
  },
};
