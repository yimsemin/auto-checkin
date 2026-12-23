# 오류 종류 코드

출석이 실패하면 게임별 결과(SKPORT 게임은 캐릭터별)에 아래 종류 코드(`kind`)가 붙는다. 프로그램은 문구가 아니라 이 코드로 분기한다. 사용자에게 보이는 문구는 [src/index.js](../src/index.js)에 있다: 이유는 `ERROR_REASON`(SKPORT 게임·설정)과 `HOYOLAB_REASON`(HoYoLAB 게임), `COMMON_REASON`(`no_login`·`no_characters`), 할 일(`→`)은 `NEXT_STEP`.

## 설정과 계정

| 코드 | 뜻 | 사용자가 할 일 |
|---|---|---|
| `no_login` | `ACCOUNT_TOKEN`과 `HOYOLAB_COOKIE`가 모두 비어 있다 | [로그인 정보를 넣는다](../README.md#로그인-정보-넣기) |
| `no_characters` | 등록한 SKPORT 또는 HoYoLAB 계정에서 캐릭터를 하나도 찾지 못했다 | 게임을 하는 계정의 값인지 확인하고 다시 넣는다 |

## 게임 대신 SKPORT·HoYoLAB으로 알리는 실패

어떤 게임을 하는지 알 수 없는 실패는 게임마다 되풀이하지 않고 `SKPORT`나 `HoYoLAB` 이름으로 한 번만 알린다: SKPORT 로그인·캐릭터 목록 조회의 실패, HoYoLAB의 모든 게임이 같은 이유로 실패한 경우(쿠키 만료·접속 장애 등).

## SKPORT 게임 (엔드필드·명일방주)

| 코드 | 뜻 | 사용자가 할 일 |
|---|---|---|
| `token_invalid` | 계정 서버가 토큰을 거부했다(만료·로그아웃·잘못 복사) | 토큰을 새로 복사해 다시 넣는다 |
| `login_failed` | 토큰은 통과했지만 SKPORT 로그인(cred 발급)이 실패했다 | 잠시 뒤 다시 시도하고, 반복되면 API 변경을 의심한다 |
| `role_lookup_failed` | 계정에 연결된 캐릭터 목록 조회가 실패했다 | 잠시 뒤 다시 시도한다 |
| `role_not_found` | 계정에 그 게임의 캐릭터가 연결되어 있지 않다. 알리지 않는다 | 하는 게임인데 알림에 안 나오면 SKPORT 출석 페이지에서 직접 한 번 출석해 본다 |
| `status_failed` | 출석 상태 조회가 실패했다 | 잠시 뒤 다시 시도한다 |
| `claim_failed` | 출석 요청이 거부되었다(예: 코드 19001) | 토큰을 새로 넣어 보고, 반복되면 API 변경을 의심한다 |
| `claim_unverified` | 출석 요청은 성공으로 응답했지만 반영이 확인되지 않는다(엔드필드: 다시 조회하니 출석이 안 되어 있음, 명일방주: 받은 보상이 없음) | 공식 페이지에서 확인하고, 로그를 남겨 개발자에게 알린다 |
| `bad_response` | 서버 응답이 JSON이 아니다(차단·점검 페이지 등) | 잠시 뒤 다시 시도하고, 반복되면 차단을 의심한다 |
| `unknown` | 위에 없는 오류(네트워크 오류 등) | 로그(Cloudflare Observability)를 확인한다 |

## HoYoLAB 게임

| 코드 | 뜻 | 사용자가 할 일 |
|---|---|---|
| `auth_expired` | HoYoLAB 로그인 정보가 만료되었거나 잘못되었다 | 공식 페이지에서 직접 출석하고, 쿠키를 다시 넣는다 |
| `verification_required` | CAPTCHA 등 추가 인증을 요구한다(우회하지 않는다) | 공식 페이지에서 직접 출석한다 |
| `no_character` | 계정에 게임 캐릭터가 없다. 알리지 않는다 | 하는 게임인데 알림에 안 나오면 공식 페이지에서 계정의 캐릭터를 확인한다 |
| `request_failed` | HTTP 오류이거나 HoYoLAB이 거절했다 | 공식 페이지에서 확인한다 |
| `bad_response` | 응답 형식이 예상과 다르다 | 반복되면 API 변경을 의심한다 |
| `claim_unverified` | 성공 응답 뒤에도 출석이 반영되지 않았다 | 공식 페이지에서 직접 출석한다 |
| `unknown` | 위에 없는 오류(네트워크 오류·시간 초과 등) | 로그(Cloudflare Observability)를 확인한다 |
