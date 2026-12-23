// 출석 기록(선택): SHOW_HISTORY 시크릿이 on일 때만 KV(HISTORY)에 남기고 /history로 보여 준다.
// 누구나 볼 수 있으므로 날짜·게임·성공 여부만 저장한다.

const KEY = "history";
const KEEP_DAYS = 365;
const DAY = 86_400_000;

const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
const kstDate = (ms) => isoDate(ms + 9 * 3_600_000);

/** 한 번의 실행에서 모든 캐릭터가 성공해야 성공이다. 같은 날 한 번이라도 성공하면 성공으로 남긴다(재시도). */
export async function recordHistory(kv, results, time = Date.now()) {
  const days = (await kv.get(KEY, "json")) ?? {};
  const day = (days[kstDate(time)] ??= {});
  const run = {};
  for (const r of results) if (r.game) run[r.game] = (run[r.game] ?? true) && r.status !== "failed";
  for (const [game, ok] of Object.entries(run)) day[game] ||= ok;
  // 재시도에서 게임이 출석되면 앞서 남긴 SKPORT·HoYoLAB 전체 실패는 지운다.
  for (const r of results) if (r.game && r.status !== "failed") delete day[r.platform];
  await kv.put(KEY, JSON.stringify(Object.fromEntries(Object.entries(days).sort().slice(-KEEP_DAYS))));
}

/** 최신 날짜부터 한 줄씩. 실행이 없었던 날도 빠뜨리지 않는다. */
export async function historyText(kv, games, now = Date.now()) {
  const days = (await kv.get(KEY, "json")) ?? {};
  const dates = Object.keys(days).sort();
  const lines = ["게임 자동 출석 기록 (날짜는 한국 시간)", ""];
  if (!dates.length) return [...lines, "아직 기록이 없습니다."].join("\n");

  // 오늘은 아직 실행 전일 수 있어 기록이 있을 때만 보여 준다.
  const last = Date.parse([kstDate(now - DAY), dates.at(-1)].sort().at(-1));
  const first = Math.max(Date.parse(dates[0]), last - (KEEP_DAYS - 1) * DAY);
  for (let time = last; time >= first; time -= DAY) {
    const date = isoDate(time);
    const day = days[date];
    const marks = games.filter((game) => day && game.id in day).map((game) => `${day[game.id] ? "✅" : "❌"} ${game.name}`);
    lines.push(`${date}  ${day ? marks.join("  ") || "❌ 출석한 게임 없음" : "기록 없음"}`);
  }
  return lines.join("\n");
}
