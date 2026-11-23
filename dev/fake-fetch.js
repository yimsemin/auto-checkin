// SKPORT·Discord 흉내. 네트워크에 접속하지 않는다.
// 상황은 MOCK_ENDFIELD(ok, already, expired: SKPORT 로그인 실패, unverified, two_servers, one_server_fails), MOCK_ARKNIGHTS(ok, already, no_award)로 고른다(기본 ok).

export const WEBHOOK = "https://discord.mock/webhook";

export function fakeFetch(env = {}) {
  const signed = new Set();
  return async (url, init = {}) => {
    if (url === WEBHOOK) {
      const { title, description } = JSON.parse(init.body).embeds[0];
      console.log(`discord: ${title}\n${description}`);
      return new Response(null, { status: 204 });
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
      const list = [
        { appCode: "endfield", bindingList: [{ defaultRole: role, roles }] },
        { appCode: "arknights", bindingList: [{ uid: "2" }] },
      ];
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
