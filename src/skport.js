// SKPORT(명일방주: 엔드필드, 명일방주) 출석 API 호출 로직.
// 비공식 API이므로 게임사 사정에 따라 언제든 바뀔 수 있다.

import { createHash, createHmac } from "node:crypto";

const GRYPHLINE = "https://as.gryphline.com";
const ZONAI = "https://zonai.skport.com";
const ATTENDANCE_PATH = "/web/v1/game/endfield/attendance";
const ARKNIGHTS_PATH = "/api/v1/game/attendance";
const BINDING_PATH = "/api/v1/game/player/binding";
const APP_CODE = "6eb76d4e13aa36e6";
const PLATFORM = "3";
const VNAME = "1.0.0";
// 웹(game.skport.com)에서 보내는 요청과 맞춘다. 앱 User-Agent와 웹 Origin을 섞으면 출석이 "성공" 응답만 오고 반영되지 않는다.
const BROWSER_HEADERS = {
  accept: "*/*",
  "content-type": "application/json",
  "sec-ch-ua": '"Google Chrome";v="143", "Chromium";v="143", "Not A(Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-site",
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  Origin: "https://game.skport.com",
  Referer: "https://game.skport.com/",
};

/**
 * 출석 과정의 실패. kind는 docs/error-codes.md의 종류 코드이고, detail은 서버가 준 원문 이유다.
 */
export class SkportError extends Error {
  constructor(kind, detail = "") {
    super(`${kind}${detail ? `: ${detail}` : ""}`);
    this.kind = kind;
    this.detail = detail;
  }
}

/**
 * 요청 서명: HMAC-SHA256(path + timestamp + headerJson, salt)의 hex를 다시 MD5 한 hex.
 */
export function makeSign(path, timestamp, salt) {
  const headerJson = JSON.stringify({ platform: PLATFORM, timestamp, dId: "", vName: VNAME });
  const hmacHex = createHmac("sha256", salt).update(`${path}${timestamp}${headerJson}`).digest("hex");
  return createHash("md5").update(hmacHex).digest("hex");
}

/** ACCOUNT_TOKEN 시크릿 값을 정리한다. URL 인코딩된 값(%2B 등)은 풀어준다. */
export function parseToken(raw) {
  const token = String(raw ?? "").trim();
  if (!token.includes("%")) return token;
  try {
    return decodeURIComponent(token);
  } catch {
    return token;
  }
}

async function readJson(res, step) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new SkportError("bad_response", `${step}, HTTP ${res.status}: ${text.slice(0, 120)}`);
  }
}

/** 서버 응답에서 사람이 읽을 이유를 뽑는다. 서버마다 필드 이름이 다르다. */
function reason(json, res) {
  return json.msg ?? json.message ?? `HTTP ${res.status}`;
}

/** ACCOUNT_TOKEN으로 로그인해 API 호출용 cred·salt를 받는다. */
async function login(accountToken) {
  const grantRes = await fetch(`${GRYPHLINE}/user/oauth2/v2/grant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: accountToken, appCode: APP_CODE, type: 0 }),
  });
  const grant = await readJson(grantRes, "oauth2/grant");
  if (grant.status !== 0 || !grant.data?.code) throw new SkportError("token_invalid", reason(grant, grantRes));

  const credRes = await fetch(`${ZONAI}/web/v1/user/auth/generate_cred_by_code`, {
    method: "POST",
    headers: { "Content-Type": "application/json", platform: PLATFORM },
    body: JSON.stringify({ code: grant.data.code, kind: 1 }),
  });
  const cred = await readJson(credRes, "generate_cred_by_code");
  if (cred.code !== 0 || !cred.data?.cred) throw new SkportError("login_failed", reason(cred, credRes));
  return { cred: cred.data.cred, salt: cred.data.token };
}

/** 서명 대상은 경로이고, 본문이 있는 요청은 경로 뒤에 본문을 이어 붙인다. */
function apiHeaders(signed, session, gameRole) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const headers = {
    ...BROWSER_HEADERS,
    cred: session.cred,
    platform: PLATFORM,
    "sk-language": "en",
    timestamp,
    vname: VNAME,
    sign: makeSign(signed, timestamp, session.salt),
  };
  if (gameRole) headers["sk-game-role"] = gameRole;
  return headers;
}

/** 로그인하고 계정에 연결된 게임 목록을 받는다. SKPORT 게임들은 이 결과 하나를 함께 쓴다. */
export async function openSession(accountToken) {
  const session = await login(accountToken);
  const res = await fetch(`${ZONAI}${BINDING_PATH}`, { headers: apiHeaders(BINDING_PATH, session) });
  const json = await readJson(res, "player/binding");
  if (json.code !== 0) throw new SkportError("role_lookup_failed", reason(json, res));
  return { ...session, apps: json.data?.list ?? [] };
}

/**
 * 계정의 엔드필드 캐릭터 전부. 서버마다 출석이 따로라 하나만 고르지 않는다.
 * server는 알림에서 캐릭터를 구분하는 이름이다. UID와 닉네임은 쓰지 않는다.
 */
function endfieldCharacters(session) {
  const roles = new Map();
  for (const app of session.apps) {
    if (app.appCode !== "endfield") continue;
    for (const binding of app.bindingList ?? []) {
      const list = binding.roles?.length ? binding.roles : [binding.defaultRole];
      for (const role of list) if (role) roles.set(`3_${role.roleId}_${role.serverId}`, role.serverName);
    }
  }
  if (!roles.size) throw new SkportError("role_not_found");
  return [...roles].map(([gameRole, server]) => ({ server, checkIn: () => checkInEndfield(session, gameRole) }));
}

/**
 * 엔드필드 출석을 처리한다.
 * @returns {{ status: "claimed" | "already", rewards: {id: string, name?: string, count?: number}[] }}
 */
async function checkInEndfield(session, gameRole) {
  const status = await getAttendance(session, gameRole);
  if (status.hasToday) return { status: "already", rewards: lastDoneReward(status) };

  const claimRes = await fetch(`${ZONAI}${ATTENDANCE_PATH}`, {
    method: "POST",
    headers: apiHeaders(ATTENDANCE_PATH, session, gameRole),
  });
  const claim = await readJson(claimRes, "attendance POST");
  console.log(`claim: code=${claim.code} data=${JSON.stringify(claim.data ?? null).slice(0, 300)}`);
  if (claim.code !== 0) throw new SkportError("claim_failed", reason(claim, claimRes));

  // 응답이 성공이어도 실제로 반영됐는지 상태를 다시 조회해 확인한다.
  const after = await getAttendance(session, gameRole);
  if (!after.hasToday) throw new SkportError("claim_unverified", "다시 조회해도 출석 전");

  const claimedIds = (claim.data?.awardIds ?? []).map((a) => a.id);
  const rewards = claimedIds.length
    ? toRewards(claimedIds, { ...after.resourceInfoMap, ...claim.data?.resourceInfoMap })
    : lastDoneReward(after);
  return { status: "claimed", rewards };
}

/** 출석 상태(오늘 출석 여부, 달력, 보상 정보)를 조회한다. */
async function getAttendance(session, gameRole) {
  const res = await fetch(`${ZONAI}${ATTENDANCE_PATH}`, { headers: apiHeaders(ATTENDANCE_PATH, session, gameRole) });
  const json = await readJson(res, "attendance GET");
  if (json.code !== 0) throw new SkportError("status_failed", reason(json, res));
  const data = json.data ?? {};
  const calendar = data.calendar ?? [];
  console.log(`attendance: hasToday=${data.hasToday} done=${calendar.filter((c) => c.done).length}/${calendar.length}`);
  return { hasToday: Boolean(data.hasToday), calendar, resourceInfoMap: data.resourceInfoMap ?? {} };
}

/** 이미 출석했을 때 오늘 받은 보상: 달력에서 마지막으로 받은 칸. */
function lastDoneReward(status) {
  const lastDone = status.calendar.filter((c) => c.done).at(-1);
  return toRewards(lastDone ? [lastDone.awardId] : [], status.resourceInfoMap);
}

function toRewards(ids, infoMap) {
  return ids.map((id) => ({ id, name: infoMap[id]?.name, count: infoMap[id]?.count }));
}

/** 계정의 명일방주 캐릭터 전부. */
function arknightsCharacters(session) {
  const bindings = session.apps.find((app) => app.appCode === "arknights")?.bindingList ?? [];
  const uids = new Map(bindings.filter((b) => b.uid).map((b) => [String(b.uid), b.channelName]));
  if (!uids.size) throw new SkportError("role_not_found");
  return [...uids].map(([uid, server]) => ({ server, checkIn: () => checkInArknights(session, uid) }));
}

/**
 * 명일방주 출석을 처리한다. 상태를 따로 조회하지 않고 출석 요청의 응답으로 판단하며,
 * 받은 보상이 없는 성공 응답은 믿지 않는다.
 */
async function checkInArknights(session, uid) {
  const body = JSON.stringify({ uid, gameId: "1" });
  const res = await fetch(`${ZONAI}${ARKNIGHTS_PATH}`, {
    method: "POST",
    headers: apiHeaders(`${ARKNIGHTS_PATH}${body}`, session),
    body,
  });
  const claim = await readJson(res, "arknights attendance POST");
  console.log(`arknights claim: code=${claim.code}`);
  // 이미 출석한 경우는 오류 코드와 문구로 온다.
  if (claim.code !== 0) {
    if (/already|sign in again|重复|重複/i.test(reason(claim, res))) return { status: "already", rewards: [] };
    throw new SkportError("claim_failed", reason(claim, res));
  }
  const awards = claim.data?.awards ?? [];
  if (!awards.length) throw new SkportError("claim_unverified", "받은 보상 없음");
  const rewards = awards.map((a) => ({ id: a.resource?.id, name: a.resource?.name, count: a.count }));
  return { status: "claimed", rewards };
}

export const GAMES = [
  { id: "endfield", name: "엔드필드", characters: endfieldCharacters },
  { id: "arknights", name: "명일방주", characters: arknightsCharacters },
];
