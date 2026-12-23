// SKPORT·HoYoLAB·Discord 흉내. 네트워크에 접속하지 않는다.
// 상황은 MOCK_ENDFIELD(ok, already, expired: SKPORT 로그인 실패, none: 캐릭터 없음, unverified, two_servers, one_server_fails), MOCK_ARKNIGHTS(ok, already, no_award, none: 캐릭터 없음),
// HoYoLAB 게임별 MOCK_<게임 이름 대문자> 값(아래 HOYOLAB의 키)으로 고른다(기본 ok).
// bonus는 특별 출석 진행 중, bonus_full은 특별 출석을 이미 다 채운 상태다.

import { GAMES } from "../src/hoyolab.js";

export const WEBHOOK = "https://discord.mock/webhook";

const HOYOLAB = {
  ok: {},
  already: { signed: true },
  expired: { info: { retcode: -100 } },
  captcha: { sign: { retcode: 0, data: { risk_code: 375, is_risk: true } } },
  no_character: { sign: { retcode: -10002 } },
  fail: { sign: { retcode: -1 } },
  unverified: { sign: { retcode: 0, data: {} } },
  down: { http: 503 },
  bonus: { event: true },
  bonus_full: { event: true, full: true },
  no_rewards: { rewardsHttp: 503 },
};

export function fakeFetch(env = {}) {
  const signed = new Set();
  return async (url, init = {}) => {
    if (url === WEBHOOK) {
      const { title, description } = JSON.parse(init.body).embeds[0];
      console.log(`discord: ${title}\n${description}`);
      return new Response(null, { status: 204 });
    }

    const game = GAMES.find((g) => url.startsWith(`${g.base}/`));
    if (game) {
      const scenario = HOYOLAB[env[`MOCK_${game.id.toUpperCase()}`] || "ok"];
      if (scenario.http) return new Response("", { status: scenario.http });
      const { pathname } = new URL(url);
      const isSign = Boolean(scenario.signed || signed.has(game.id));
      // 누적 일수는 출석하면 하루 늘고, 특별 출석 일수는 다 채우면 늘지 않는다.
      const days = isSign ? 3 : 2;
      const eventDays = scenario.full ? 7 : isSign ? 1 : 0;
      if (pathname.endsWith("/info")) {
        const data = { is_sign: isSign, total_sign_day: days, short_sign_day: eventDays };
        return Response.json(scenario.info ?? { retcode: 0, data });
      }
      if (pathname.endsWith("/home") || pathname.endsWith("/extra_award")) {
        if (scenario.rewardsHttp) return new Response("", { status: scenario.rewardsHttp });
        const list = (name, cnt) => Array.from({ length: 7 }, (_, i) => ({ name, cnt, sign_day: i + 1 }));
        if (pathname.endsWith("/extra_award")) {
          // 원신은 특별 출석 아이템 이름이 비어 있다.
          const data = { has_short_act: Boolean(scenario.event), total_cnt: eventDays, awards: list("", 10000) };
          return Response.json({ retcode: 0, data });
        }
        const awards = Array.from({ length: 31 }, (_, i) => ({ name: `mock reward ${i + 1}`, cnt: 1 }));
        const short = { has_extra_award: Boolean(scenario.event), list: list("mock bonus", 5) };
        return Response.json({ retcode: 0, data: { awards, short_extra_award: short } });
      }
      if (scenario.sign) return Response.json(scenario.sign);
      signed.add(game.id);
      return Response.json({ retcode: 0, data: {} });
    }

    const endfield = env.MOCK_ENDFIELD || "ok";
    if (url.endsWith("/grant")) {
      return Response.json(endfield === "expired" ? { status: 3, msg: "mock expired" } : { status: 0, data: { code: "code" } });
    }
    if (url.endsWith("/generate_cred_by_code")) return Response.json({ code: 0, data: { cred: "cred", token: "salt" } });
    if (url.endsWith("/binding")) {
      const role = { roleId: "900000001", serverId: "7", serverName: "Asia" };
      const other = { roleId: "900000002", serverId: "8", serverName: "Americas/Europe" };
      const roles = ["two_servers", "one_server_fails"].includes(endfield) ? [role, other] : [role];
      const list = [];
      if (endfield !== "none") list.push({ appCode: "endfield", bindingList: [{ defaultRole: role, roles }] });
      if (env.MOCK_ARKNIGHTS !== "none") list.push({ appCode: "arknights", bindingList: [{ uid: "2" }] });
      return Response.json({ code: 0, data: { list } });
    }
    if (url.endsWith("/api/v1/game/attendance")) {
      if (env.MOCK_ARKNIGHTS === "already" || signed.has("arknights")) {
        return Response.json({ code: 10001, message: "Please do not sign in again!" });
      }
      if (env.MOCK_ARKNIGHTS !== "no_award") signed.add("arknights");
      const awards = env.MOCK_ARKNIGHTS === "no_award" ? [] : [{ resource: { id: "1", name: "mock" }, count: 1 }];
      return Response.json({ code: 0, data: { awards } });
    }
    if (url.endsWith("/attendance")) {
      const character = init.headers["sk-game-role"];
      if (init.method === "POST") {
        const ignored = endfield === "unverified" || (endfield === "one_server_fails" && character.endsWith("_8"));
        if (!ignored) signed.add(character);
        return Response.json({ code: 0, data: {} });
      }
      return Response.json({ code: 0, data: { hasToday: endfield === "already" || signed.has(character) } });
    }
    throw new Error("unexpected request");
  };
}
