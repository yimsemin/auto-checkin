// 배포된 Worker를 한 번 수동 실행하고 결과를 보여 준다: npm run check
// 실제로 출석하고 Discord 알림도 간다.
// 주소(WORKER_URL)와 열쇠(RUN_KEY)는 환경변수나 .env에서 읽고, 화면에는 출력하지 않는다.

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

function readDotEnv() {
  try {
    return parseEnv(readFileSync(new URL("../.env", import.meta.url), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
}

export async function check(env, send = fetch) {
  const missing = ["WORKER_URL", "RUN_KEY"].filter((name) => !env[name]);
  if (missing.length) return { ok: false, text: `.env에 값이 없습니다: ${missing.join(", ")}` };

  let url;
  try {
    url = new URL("/run", env.WORKER_URL);
  } catch {
    url = null;
  }
  if (url?.protocol !== "https:") return { ok: false, text: "WORKER_URL은 https://로 시작하는 Worker 주소여야 합니다" };
  url.searchParams.set("key", env.RUN_KEY);

  try {
    // 다른 주소로 열쇠가 따라가지 않게 한다.
    const res = await send(url, { redirect: "manual", signal: AbortSignal.timeout(60_000) });
    const body = await res.text();
    // 열쇠를 처리하지 않은 응답(RUN_KEY 미등록 등)은 실행으로 보지 않는다.
    const ran = res.ok && !body.startsWith("auto-checkin 동작 중");
    return { ok: ran, text: ran ? body : `실행되지 않았습니다 (HTTP ${res.status}): ${body.slice(0, 200)}` };
  } catch (e) {
    // 오류 메시지에는 열쇠가 든 주소가 섞일 수 있어 종류 이름만 남긴다.
    return { ok: false, text: `Worker에 연결하지 못했습니다 (${e.name})` };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ok, text } = await check({ ...readDotEnv(), ...process.env });
  console.log(text);
  process.exitCode = ok ? 0 : 1;
}
