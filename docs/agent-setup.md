# 에이전트용 설정 절차

사용자가 "나도 이거 할 수 있게 해 줘"처럼 설정을 부탁하면 이 순서대로 진행한다. 사용자는 비개발자라고 가정한다. 화면에서 누를 것과 값의 위치는 [README](../README.md)의 해당 제목을 쓴다.

## 원칙

- 한 번에 할 일 하나만 안내하고, 끝났는지 확인한 뒤 넘어간다.
- 명령은 에이전트가 실행한다. 사용자에게는 **로그인, 값 복사, 시크릿 입력**만 맡긴다.
- 시크릿 값은 묻지도, 받지도, 읽지도 않는다. 사용자가 **직접 연 터미널**에 넣는다. 채팅에 붙여넣었다면 그 값은 쓰지 말고 새로 발급받게 한다(토큰은 로그아웃 후 다시 로그인).
- Windows PowerShell에서 `npx.ps1` 실행 오류가 나면 `npx.cmd`를 쓴다. 보안 설정은 바꾸지 않는다.
- 설정만 하는 요청에서는 코드를 고치거나 커밋하지 않는다.

## 시작할 때 한 번에 알리고 확인받기

- 비공식 도구다. 자동 출석이 약관상 허용되는지 확인되지 않아 본인 책임이다.
- 어떤 게임을 하는지 묻는다([지원 게임](../README.md#지원-게임)). 게임에 따라 필요한 로그인 정보가 정해진다: SKPORT 게임은 `ACCOUNT_TOKEN`, HoYoLAB 게임은 `HOYOLAB_COOKIE`.
- Discord 알림을 켤지 묻는다(권장).
- 이미 배포해 쓰던 사용자(`npx wrangler secret list`에 `ACCOUNT_TOKEN`이나 `HOYOLAB_COOKIE`가 있음)면 아래 [설정을 바꿀 때](#설정을-바꿀-때)를 따른다.

## 절차

| 순서 | 에이전트가 할 일 | 사용자가 할 일 | 완료 확인 |
|---|---|---|---|
| 1 | `node --version`을 `.node-version`과 비교, `npm install`. `wrangler.toml`이 없으면 `wrangler.sample.toml`을 복사(있으면 덮어쓰지 않음) | Node가 없거나 낮으면 설치 | 설치 오류 없음 |
| 2 | `npx wrangler whoami`. 로그인 전이면 `npx wrangler login` | Cloudflare 가입, 브라우저에서 **Allow** | `whoami`에 계정 표시 |
| 3 | `npx wrangler deploy` | `workers.dev` 하위 도메인을 물으면 터미널에서 직접 배포 | Worker 주소 출력. 주소를 적어 둔다 |
| 4 | (SKPORT 게임) [SKPORT 토큰 넣기](../README.md#skport-토큰-넣기) 안내 | 직접 연 터미널에서 `node scripts/set-login.js skport`를 먼저 실행하고, 토큰 복사 후 Enter | `secret list`에 `ACCOUNT_TOKEN` 표시 |
| 5 | (HoYoLAB 게임) [HoYoLAB 쿠키 넣기](../README.md#hoyolab-쿠키-넣기) 안내 | 직접 연 터미널에서 `node scripts/set-login.js hoyolab`을 먼저 실행하고, 쿠키 복사 후 Enter | `secret list`에 `HOYOLAB_COOKIE` 표시 |
| 6 | (선택) [Discord 알림 켜기](../README.md#discord-알림-켜기) 안내 | `DISCORD_WEBHOOK` 입력 | `secret list`에 이름 표시 |
| 7 | 아래 `RUN_KEY` 명령 제시 | 입력 후 `/run?key=` 주소를 브라우저에서 열기 | 하는 게임이 모두 `출석 완료` 또는 `이미 출석` |

`secret list`는 이름만 보여 주므로 에이전트가 실행해도 된다. 4·5는 스크립트가 클립보드를 읽어 직접 등록하므로 에이전트가 대신 실행하지 않는다(값을 보거나 받지 않는다). 스크립트는 Windows·macOS용이다. 그 밖의 환경에서는 사용자가 `npx wrangler secret put ACCOUNT_TOKEN`(또는 `HOYOLAB_COOKIE`)에 직접 붙여넣는다.

순서 이유: 4~6을 먼저 등록하면 7의 수동 실행 한 번으로 모든 게임과 Discord 알림까지 확인된다.

### RUN_KEY 만들기

사용자가 직접 연 터미널에서 실행하면 열쇠가 화면에 보이지 않고 클립보드에 담긴다.

Windows:

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(24).toString('hex'))" | Set-Clipboard
```

macOS:

```sh
node -e "process.stdout.write(require('crypto').randomBytes(24).toString('hex'))" | pbcopy
```

이어서 `npx wrangler secret put RUN_KEY`에 붙여넣고, 같은 값을 `/run?key=` 뒤에도 붙여넣는다. 주소와 결과 중 열쇠가 든 주소는 채팅에 붙여넣지 않게 한다.

## 실패했을 때

- `/run` 결과나 Discord의 실패 문구를 받아 [오류 종류 코드](error-codes.md)에서 원인을 찾는다.
- `key가 맞지 않습니다`: `RUN_KEY`를 다시 만든다.
- 알림의 `→` 줄에 적힌 README 제목을 따른다(토큰, 쿠키 문제).
- `동작 중`만 보임: 주소의 `/run?key=` 부분이 빠졌거나 `RUN_KEY`가 등록되지 않았다.

## 지금 출석해서 확인할 때

사용자가 확인을 **명시적으로 요청한 때에만** `npm run check`를 실행한다. 실제로 출석하고 Discord 알림이 간다. `.env`의 `WORKER_URL`·`RUN_KEY`는 스크립트가 읽으므로 에이전트는 `.env`를 열지 않는다. 값이 없다고 나오면 사용자에게 직접 적게 한다.

## 설정을 바꿀 때

- **게임**: 따로 고르지 않는다. 한쪽 출석을 그만두려면 `npx wrangler secret delete ACCOUNT_TOKEN`(SKPORT) 또는 `npx wrangler secret delete HOYOLAB_COOKIE`(HoYoLAB).
- **다시 배포**(코드 업데이트·다른 컴퓨터): 절차 1~3만 한다. 시크릿은 서버에 남으므로 다시 넣게 하지 않는다. `wrangler.toml`은 컴퓨터마다 따로 있으니 출석 시각을 바꿨는지 묻는다.
- **알림에서 게임 숨기기**: `echo "zzz,petit" | npx wrangler secret put HIDE_GAMES`. 이름과 끄는 방법은 [README](../README.md#알림에서-게임-숨기기). 비밀값이 아니므로 에이전트가 넣어도 된다.
- **출석 시각**: `wrangler.toml`의 `crons`(UTC, 한국 시간 - 9시간)를 고치고, `RETRY_CRON`을 두 번째 값(재시도)과 같게 한 뒤 배포한다. 코드는 고치지 않는다. HoYoLAB 게임이 있으면 한국 시간 01:00 이후로 잡는다(그때 하루가 바뀐다).
- **출석 기록**: 켜기는 `echo on | npx wrangler secret put SHOW_HISTORY`, 끄기는 `npx wrangler secret delete SHOW_HISTORY`. 켠 뒤의 예약 실행만 최근 365일 보관하고, 꺼도 쌓인 기록은 남는다.
- **그만 쓰기**: 사용자 확인 뒤 `npx wrangler delete`. 이어서 `npx wrangler kv namespace list`로 `auto-checkin-history`의 ID를 찾아 `npx wrangler kv namespace delete --namespace-id <ID>`로 지운다(남기면 새로 설치할 때 배포가 실패할 수 있다).

## 마칠 때 알려 줄 것

- 매일 정한 시각(기본은 한국 시간 02:00, 재시도 02:30)에 출석한다. 컴퓨터는 꺼도 된다.
- 토큰·쿠키 만료 알림이 오면 이 폴더를 에이전트로 열고 "토큰(또는 쿠키) 다시 넣어 줘"라고 하면 된다. 새 게임을 시작하면 그 로그인 정보가 이미 있는 한 따로 할 일이 없다.
- 선택 항목 중 건너뛴 것과, 아직 확인하지 못한 것.
