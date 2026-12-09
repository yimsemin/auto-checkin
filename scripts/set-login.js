// 클립보드의 로그인 정보를 시크릿에 등록한다: node scripts/set-login.js skport|hoyolab
// 값은 화면·파일·명령 인자에 남기지 않는다.

import { execFileSync, spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const COOKIE_NAMES = ["ltoken_v2", "ltmid_v2", "ltuid_v2"];

/** pick은 복사한 글에서 등록할 값을 고르고, 없으면 찾지 못한 것의 이름(missing)을 돌려준다. */
export const TARGETS = {
  skport: {
    secret: "ACCOUNT_TOKEN",
    copyWhat: "토큰을",
    pick(text) {
      const value = text.trim().replace(/^ACCOUNT_TOKEN[=\s]+/, "");
      // 명령어나 주소처럼 토큰이 아닌 것이 남아 있으면 등록하지 않는다.
      return /^(?!https?:)[^\s;]{16,}$/.test(value) ? { value } : { missing: "ACCOUNT_TOKEN 값" };
    },
  },
  hoyolab: {
    secret: "HOYOLAB_COOKIE",
    copyWhat: "쿠키를",
    pick(text) {
      const found = COOKIE_NAMES.map((name) => [name, text.match(new RegExp(`(?:^|[;:\\s])${name}=([^;\\s"']+)`))?.[1]]);
      const missing = found.filter(([, value]) => !value).map(([name]) => name);
      if (missing.length) return { missing: missing.join(", ") };
      return { value: found.map(([name, value]) => `${name}=${value}`).join("; ") };
    },
  },
};

const powershell = (command) =>
  execFileSync("powershell.exe", ["-NoProfile", "-Command", command], { encoding: "utf8" });

const system = {
  async waitForCopy(copyWhat) {
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    await prompt.question(`${copyWhat} 복사한 뒤 Enter를 누르세요. `);
    prompt.close();
  },
  readClipboard() {
    if (process.platform === "darwin") return execFileSync("pbpaste", { encoding: "utf8" });
    return powershell("Get-Clipboard -Raw");
  },
  clearClipboard() {
    if (process.platform === "darwin") execFileSync("pbcopy", { input: "" });
    else powershell("Set-Clipboard -Value $null");
  },
  putSecret(name, value) {
    const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
    const { status } = spawnSync(process.execPath, [wrangler, "secret", "put", name], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      input: value,
      stdio: ["pipe", "inherit", "inherit"],
    });
    return status === 0;
  },
};

export async function run(target, { waitForCopy, readClipboard, clearClipboard, putSecret } = system) {
  await waitForCopy(target.copyWhat);
  const { value, missing } = target.pick(readClipboard());
  if (missing) {
    console.error(`클립보드에서 찾지 못했습니다: ${missing}. 등록하지 않았습니다.`);
    return false;
  }
  if (!putSecret(target.secret, value)) {
    console.error("등록하지 못했습니다. 위의 Wrangler 안내를 확인하세요.");
    return false;
  }
  clearClipboard();
  console.log(`등록하고 클립보드를 비웠습니다: ${target.secret}`);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const name = process.argv[2];
  const target = Object.hasOwn(TARGETS, name ?? "") ? TARGETS[name] : null;
  if (!target) {
    console.error("node scripts/set-login.js 뒤에 skport 또는 hoyolab을 붙여 실행하세요.");
    process.exitCode = 1;
  } else if (!process.stdin.isTTY) {
    // 직접 연 터미널에서만 실행한다. 그 외에는 Enter를 기다릴 수 없다.
    console.error("터미널에서 직접 실행하세요.");
    process.exitCode = 1;
  } else process.exitCode = (await run(target)) ? 0 : 1;
}
