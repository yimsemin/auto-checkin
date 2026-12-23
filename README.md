# auto-checkin: 서브컬쳐게임 자동 출석

**SKPORT·HoYoLAB의 일일 웹 출석**을 매일 새벽 대신 해주는 프로그램입니다.
Cloudflare 서버에서 실행되므로 **처음 한 번만 설정하면 컴퓨터를 꺼둬도 됩니다.**

[개발자 계정 출석 기록](https://auto-checkin.subproject.workers.dev/history) (엔드필드·원신·젠레스 존 제로·쁘띠플래닛)

## 시작하기

AI 코딩 에이전트(Claude Code, Codex 등)에게 이렇게 말하세요.

```text
https://github.com/yimsemin/auto-checkin 받아서 나도 자동 출석을 쓸 수 있게 설정해 줘
```

설치와 배포는 에이전트가 합니다. 직접 할 일은 Cloudflare 로그인 허용, [로그인 정보 넣기](#로그인-정보-넣기),  [Discord 알림 켜기(선택)](#discord-알림-켜기)입니다.

## 지원 게임

| 게임 | 필요한 로그인 정보 |
|---|---|
| 명일방주: 엔드필드, 명일방주 | SKPORT 토큰 |
| 원신, 붕괴: 스타레일, 젠레스 존 제로, 붕괴3rd, 쁘띠플래닛 | HoYoLAB 쿠키 |

게임을 고를 필요는 없습니다. 로그인 정보를 넣은 쪽의 모든 게임을 확인하고, 캐릭터가 없는 게임은 알리지 않습니다.

- ✅ 매일 **한국 시간 02:00** 자동 출석, **02:30**에 한 번 더 확인(첫 시도가 실패했을 때 재시도). 시각은 바꿀 수 있습니다
- ✅ 한 게임이 실패해도 나머지는 계속 출석하고, 출석하지 않은 항목을 모아서 알림
- ✅ 서버·UID 입력 없음. 서버가 여러 곳이면 캐릭터마다 출석합니다
- ✅ Discord 알림(선택): 출석 결과, 실패 이유와 할 일
- ✅ Cloudflare Workers 무료 플랜으로 충분합니다

> [!WARNING]
> - 공식 기능이 아닌 **비공식 도구**입니다.
> - SKPORT 토큰과 HoYoLAB 쿠키는 **계정에 접근할 수 있는 열쇠**입니다. 다른 사람에게 보여주거나 코드·채팅에 붙여넣지 마세요.
> - 게임사가 API를 바꾸면 갑자기 동작하지 않을 수 있습니다.

## 의존성

- [Cloudflare 계정](https://dash.cloudflare.com/sign-up) (무료계정으로 충분)
- [Node.js](https://nodejs.org/) 26 (LTS)

## 로그인 정보 넣기

하는 게임에 필요한 것만 넣습니다. 둘 다 **이 프로젝트 폴더에서 연 터미널**에서 명령을 먼저 실행하고, 브라우저에서 값을 복사한 뒤 `Enter`를 누르는 순서입니다. 필요한 값만 등록하고 클립보드를 비웁니다. Windows 클립보드 기록(`Win`+`V`)을 켜 두었다면 거기서도 지우세요.

### SKPORT 토큰 넣기

1. 아래 명령을 실행하고, `Enter를 누르세요`가 나오면 그대로 둡니다.

   ```powershell
   node scripts/set-login.js skport
   ```

2. SKPORT 출석 페이지([엔드필드](https://game.skport.com/endfield/sign-in) 또는 [명일방주](https://game.skport.com/arknights/sign-in))에 로그인합니다.
3. `F12` → **Application**(애플리케이션, Firefox는 **Storage**) → **Cookies** → `https://game.skport.com`
4. `ACCOUNT_TOKEN`의 **값만** 복사합니다. `%`가 섞여 있어도 그대로 쓰면 됩니다.
5. 터미널로 돌아와 `Enter`를 누릅니다.

SKPORT에서 **로그아웃하면 토큰이 무효**가 됩니다. 로그아웃하지 말고 창을 닫으세요.

### HoYoLAB 쿠키 넣기

1. 아래 명령을 실행하고, `Enter를 누르세요`가 나오면 그대로 둡니다.

   ```powershell
   node scripts/set-login.js hoyolab
   ```

2. [HoYoLAB 프로필](https://www.hoyolab.com/accountCenter/postList)에 로그인합니다.
3. `F12` → **Network**(네트워크) 탭을 열고 새로고침한 뒤, 검색 칸에 `getGameRecordCard`를 입력해 나온 요청을 누릅니다.
4. **Request Headers**(요청 헤더)의 `cookie` **값만** 복사합니다.
5. 터미널로 돌아와 `Enter`를 누릅니다.

## Discord 알림 켜기

토큰·쿠키 만료를 바로 알 수 있으니 켜두기를 권합니다.

1. Discord에서 알림 받을 채널의 ⚙️(채널 편집) → **연동** → **웹후크** → **새 웹후크** → **웹후크 URL 복사**
2. 아래 명령을 실행하고 붙여넣습니다. Windows에서 `npx.ps1`을 로드할 수 없다는 오류가 나면 `npx` 대신 `npx.cmd`를 쓰세요.

```powershell
npx wrangler secret put DISCORD_WEBHOOK
```


## 알림에서 게임 숨기기

숨긴 게임은 출석과 출석 기록은 그대로이고, Discord 알림에서만 빠집니다(실패 포함). 아래 명령에 숨길 이름을 쉼표로 이어 **전부** 적습니다(예: `zzz,petit`).

```powershell
npx wrangler secret put HIDE_GAMES
```

이름: `endfield`(엔드필드), `arknights`(명일방주), `genshin`(원신), `starrail`(붕괴: 스타레일), `zzz`(젠레스 존 제로), `honkai3rd`(붕괴3rd), `petit`(쁘띠플래닛). 모두 다시 보려면 `npx wrangler secret delete HIDE_GAMES`.

## 지금 출석해서 확인하기

`.env.example`을 `.env`로 복사해 `WORKER_URL`(Worker 주소)과 `RUN_KEY`를 적어 두면, 아래 명령으로 배포된 Worker를 바로 실행해 결과를 볼 수 있습니다. 실제로 출석하고 Discord 알림도 옵니다.

```powershell
npm run check
```

## 나중에 바꾸고 싶을 때

이 폴더를 에이전트로 열고 말하면 됩니다.

- "토큰(또는 쿠키) 다시 넣어 줘": `만료되었거나 잘못되었습니다` 알림이 왔을 때
- "지금 출석해서 확인해 줘"
- "HoYoLAB(또는 SKPORT) 출석은 그만해 줘"
- "젠레스 존 제로는 알림에서 숨겨 줘"
- "출석 시각을 바꿔 줘"
- "출석 기록을 켜 줘": 날짜별 성공 여부를 `https://<Worker 주소>/history`에 보여 줍니다. (공개주소)
- "최신 버전으로 다시 배포해 줘": 다른 컴퓨터에서도 같은 Cloudflare 계정이면 설정이 남아 있습니다
- "자동 출석 그만 쓸래"

실패 알림의 원인은 [오류 종류 코드](docs/error-codes.md)에 있습니다.

## 개발

아래 프로젝트의 동작 방식을 참고했고, 코드는 새로 작성했습니다.

- SKPORT: [Areha11Fz/ArknightsEndfieldAutoCheckIn](https://github.com/Areha11Fz/ArknightsEndfieldAutoCheckIn), [torikushiii/endfield-auto](https://github.com/torikushiii/endfield-auto), [miguotw/MiYako-DCB](https://github.com/miguotw/MiYako-DCB)
- HoYoLAB: [torikushiii/hoyolab-auto](https://github.com/torikushiii/hoyolab-auto), [thesadru/genshin.py](https://github.com/thesadru/genshin.py), [BennettChina/mihoyo-sign](https://github.com/BennettChina/mihoyo-sign)

라이선스: [MIT](LICENSE)
