// 로컬에서 예약 실행을 가짜 응답으로 확인하는 진입점. 배포하지 않는다.
// .env의 실제 값은 쓰지 않고 가짜 값으로 덮어쓴다.

import worker from "../src/index.js";
import { fakeFetch, WEBHOOK } from "./fake-fetch.js";

export default {
  scheduled(event, env, ctx) {
    globalThis.fetch = fakeFetch(env);
    const mock = {
      ...env,
      ACCOUNT_TOKEN: "mock",
      HOYOLAB_COOKIE: "mock",
      DISCORD_WEBHOOK: WEBHOOK,
      SHOW_HISTORY: "on",
    };
    return worker.scheduled(event, mock, ctx);
  },
  // /history 확인용
  fetch: (request, env) => worker.fetch(request, { ...env, SHOW_HISTORY: "on" }),
};
