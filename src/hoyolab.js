// HoYoLAB 웹 출석 요청. 비공식 API이므로 호출 방식은 이 파일에만 둔다.
// 주소·act_id·필드 이름은 공개 프로젝트(README의 '개발'에 적은 목록)의 동작을 참고해 새로 작성했다.

export const GAMES = [
  {
    id: "genshin",
    name: "원신",
    base: "https://sg-hk4e-api.hoyolab.com/event/sol",
    actId: "e202102251931481",
    signGame: "hk4e",
    // 특별 출석 보상을 /extra_award로 알려 준다. 다른 게임은 /home의 short_extra_award를 쓴다.
    extraAward: true,
  },
  {
    id: "starrail",
    name: "붕괴: 스타레일",
    base: "https://sg-public-api.hoyolab.com/event/luna/os",
    actId: "e202303301540311",
    signGame: "hkrpg",
  },
  {
    id: "zzz",
    name: "젠레스 존 제로",
    base: "https://sg-public-api.hoyolab.com/event/luna/zzz/os",
    actId: "e202406031448091",
    signGame: "zzz",
  },
  {
    id: "honkai3rd",
    name: "붕괴3rd",
    base: "https://sg-public-api.hoyolab.com/event/mani",
    actId: "e202110291205111",
    signGame: "bh3",
  },
  {
    id: "petit",
    name: "쁘띠플래닛",
    base: "https://sg-act-public-api.hoyolab.com/event/luna/hyg/os",
    actId: "e202611201450041",
    signGame: "hyg",
  },
];

const RETCODE_KIND = {
  "-100": "auth_expired",
  10001: "auth_expired",
  1034: "verification_required",
  10035: "verification_required",
  "-10002": "no_character",
};
const ALREADY_SIGNED = -5003;

/** kind는 docs/error-codes.md의 종류 코드다. detail에는 쿠키나 서버 응답 원문을 넣지 않는다. */
export class HoyolabError extends Error {
  constructor(kind, detail = "") {
    super(kind);
    this.kind = kind;
    this.detail = detail;
  }
}

async function request(send, game, cookie, action) {
  const post = action === "sign";
  const res = await send(`${game.base}/${action}?lang=ko-kr&act_id=${game.actId}`, {
    method: post ? "POST" : "GET",
    headers: {
      Cookie: cookie,
      Origin: "https://act.hoyolab.com",
      Referer: "https://act.hoyolab.com/",
      "x-rpc-signgame": game.signGame,
      ...(post && { "Content-Type": "application/json" }),
    },
    body: post ? JSON.stringify({ act_id: game.actId }) : undefined,
    // 다른 주소로 쿠키가 따라가지 않게 한다.
    redirect: "manual",
    // 한 게임의 응답 지연이 다음 게임을 막지 않게 한다.
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new HoyolabError("request_failed", `${action} HTTP ${res.status}`);

  let json;
  try {
    json = await res.json();
  } catch {
    throw new HoyolabError("bad_response", action);
  }
  if (typeof json?.retcode !== "number") throw new HoyolabError("bad_response", action);
  return json;
}

function ensureOk(json, action) {
  if (json.retcode !== 0) {
    throw new HoyolabError(RETCODE_KIND[json.retcode] ?? "request_failed", `${action} retcode ${json.retcode}`);
  }
  return json.data ?? {};
}

/** CAPTCHA 같은 추가 인증을 요구하는 응답인지 본다. 풀거나 우회하지 않는다. */
function needsVerification(data) {
  return Boolean(data.is_risk || data.risk_code || data.gt || data.gt_result?.is_risk);
}

async function getData(send, game, cookie, action) {
  return ensureOk(await request(send, game, cookie, action), action);
}

async function getInfo(send, game, cookie) {
  const data = await getData(send, game, cookie, "info");
  if (typeof data.is_sign !== "boolean") throw new HoyolabError("bad_response", "info");
  return data;
}

/** 보상 조회는 알림에 표시하기 위한 것이다. 실패해도 출석 결과를 바꾸지 않는다. */
async function optional(game, lookup) {
  try {
    return await lookup();
  } catch (e) {
    console.log(`[${game.id}] reward lookup failed: ${e?.kind ?? e?.name}`);
    return null;
  }
}

const toRewards = (item, name = item?.name) => (item && name ? [{ name, count: item.cnt }] : []);

/**
 * 이번 출석으로 받은 특별 출석 보상. 특별 출석 일수가 늘었을 때만 받은 것으로 본다
 * (기간 보상을 다 채우면 일수가 더 늘지 않는다). 받는 요청은 따로 없고 출석 한 번으로 지급된다.
 */
async function specialRewards(send, game, cookie, { before, after, home, extraBefore }) {
  let day, item;
  if (game.extraAward) {
    if (!extraBefore?.has_short_act) return [];
    const extra = await getData(send, game, cookie, "extra_award");
    if (!(extra.total_cnt > extraBefore.total_cnt)) return [];
    day = extra.total_cnt;
    item = extra.awards?.find((a) => a.sign_day === day);
  } else {
    if (!home?.short_extra_award?.has_extra_award || !(after.short_sign_day > before.short_sign_day)) return [];
    day = after.short_sign_day;
    item = home.short_extra_award.list?.[day - 1];
  }
  // 서버가 아이템 이름을 비워 보내는 경우가 있다.
  return toRewards(item, item?.name ? `${item.name} (특별 출석)` : `특별 출석 ${day}일째 보상`);
}

/** 오늘 받은 일반 보상: 이번 달 보상 목록에서 누적 출석 일수 번째. */
async function todayRewards(send, game, cookie, info) {
  const home = await optional(game, () => getData(send, game, cookie, "home"));
  return { home, rewards: toRewards(home?.awards?.[info.total_sign_day - 1]) };
}

/**
 * 게임 하나를 출석한다. 어떤 실패에도 다시 시도하지 않는다.
 * 특별 출석 보상은 이번에 출석한 경우에만 알 수 있다.
 * @returns {Promise<{ status: "claimed" | "already", rewards: { name: string, count: number }[] }>}
 */
export async function checkIn(send, game, cookie) {
  const already = async (info) => ({ status: "already", rewards: (await todayRewards(send, game, cookie, info)).rewards });

  const before = await getInfo(send, game, cookie);
  if (before.is_sign) return already(before);

  const extraBefore = game.extraAward
    ? await optional(game, () => getData(send, game, cookie, "extra_award"))
    : null;
  const json = await request(send, game, cookie, "sign");
  if (json.retcode === ALREADY_SIGNED) return already((await optional(game, () => getInfo(send, game, cookie))) ?? {});
  if (needsVerification(ensureOk(json, "sign"))) throw new HoyolabError("verification_required", "sign");

  // 성공 응답만 믿지 않고 반영됐는지 다시 확인한다.
  const after = await getInfo(send, game, cookie);
  if (!after.is_sign) throw new HoyolabError("claim_unverified", "info");

  const { home, rewards } = await todayRewards(send, game, cookie, after);
  const special = await optional(game, () => specialRewards(send, game, cookie, { before, after, home, extraBefore }));
  return { status: "claimed", rewards: [...rewards, ...(special ?? [])] };
}
