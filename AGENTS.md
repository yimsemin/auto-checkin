# AGENTS.md

## 프로젝트

- **의도**: SKPORT와 HoYoLAB 게임([지원 게임](README.md#지원-게임))의 일일 웹 출석을 Cloudflare Workers 하나의 예약 실행(Cron)으로 매일 자동 처리해, 컴퓨터를 켜두지 않아도 출석 보상을 받게 한다. 로그인 정보를 등록한 쪽의 모든 게임이 대상이다(게임마다 계정 하나, 서버가 여러 곳이면 모두). 캐릭터가 없는 게임과 사용자가 숨긴 게임은 알리지 않는다.
- **사용자**: 지원 게임 플레이어(비개발자 포함). AI 에이전트의 도움을 받거나 README를 따라 `wrangler login` → 배포 → 토큰·쿠키 등록을 한 번 하고, 이후에는 Discord 알림만 본다.
- **성공 기준**: 배포 후 매일 정한 시각(기본 KST 02:00, 재시도 02:30)에 출석이 되고, 한 게임의 실패가 다른 게임을 막지 않으며, 실패·토큰·쿠키 만료 시 Discord 알림으로 이유와 할 일을 알 수 있다.
- **하지 않을 것**: 출석 외 게임 기능(스태미나·미션 알림 등), 웹 UI(글자로만 보여 주는 출석 기록 `/history`는 예외), 토큰을 대신 받아 주는 공용 서비스, 다계정 처리, CAPTCHA·추가 인증 우회, GitHub Actions 배포.

## 설정을 부탁받았을 때

사용자가 자동 출석을 쓰게 해 달라고 하거나 게임·토큰·쿠키·알림 설정을 부탁하면 [docs/agent-setup.md](docs/agent-setup.md)를 읽고 그 순서대로 진행한다. 코드를 훑거나 절차를 새로 설계하지 않는다.

## 실행과 검증

- 설치: `npm install` (Node 버전은 `.node-version`), `wrangler.toml`이 없으면 `wrangler.sample.toml`을 복사
- 테스트: `npm test` (서명·토큰 파싱·오류 문구·예약 실행·알림·출석 기록·로그인 정보 등록·배포 확인 명령)
- 로컬 실행: `.env.example`을 `.env`로 복사해 값을 넣고 `npm run dev` → `http://127.0.0.1:8787/run?key=<RUN_KEY>`(수동 실행) 또는 `http://127.0.0.1:8787/__scheduled?cron=0+17+*+*+*`(예약 실행 흉내)
- 가짜 응답 실행(실계정 불필요): `npx wrangler dev dev/mock-worker.js --test-scheduled`
- 배포 번들 확인: `npx wrangler deploy --dry-run`
- 배포: `npx wrangler deploy` (사용자의 `wrangler login` 필요). 실제 출석 확인은 배포 후 `/run?key=`로만 할 수 있다.
- 배포된 Worker 확인: `npm run check` (`/run`을 불러 결과를 출력. 실제 출석과 Discord 알림이 일어난다). 에이전트는 **사용자가 명시적으로 요청한 때에만** 실행한다. 코드 변경 검증이나 배포 뒤 확인이라는 이유로 알아서 실행하지 않는다.

## 작업 방식

- 커밋·PR 제목은 한국어로 쓴다.
- 사용자 문구의 용어는 [용어집](docs/glossary.md)을 따르고, 분기는 문구가 아니라 [오류 종류 코드](docs/error-codes.md)로 한다.
- 모든 지원 게임은 동등하다. 게임 선택 설정을 두지 않고, 등록한 로그인 정보로 대상을 정한다. 실제 계정으로 검증할 수 있는 게임은 개발자 계정에 캐릭터가 있는 엔드필드·원신·젠레스 존 제로·쁘띠플래닛뿐이다.
- SKPORT·HoYoLAB API는 비공식이다. 호출 방식(엔드포인트·서명·필수 헤더)은 `src/skport.js`와 `src/hoyolab.js`에만 두고, 바뀌면 거기만 고친다.
- 참고한 프로젝트(README의 '개발')는 동작만 참고한다. 라이선스가 없거나 AGPL-3.0(`hoyolab-auto`)인 곳이 있어, 코드를 가져오려면 라이선스를 먼저 검토한다.
- 자동 출석은 SKPORT·HoYoLAB 모두 약관상 허용이 확인되지 않았다.
- HoYoLAB의 하루는 KST 01:00에 바뀐다(원신 공식 출석 페이지 기준). 예약 실행은 그 뒤에 둔다. 출석 요청에는 서버 지정이 없어 게임마다 한 번만 보낸다.
- `wrangler.toml`은 계정별 값(KV ID)이 적히는 개인 설정이라 커밋하지 않는다. 모두에게 적용할 설정 변경은 `wrangler.sample.toml`에 한다.
- 출석 기록(`/history`)은 원하는 사용자 누구나 켤 수 있는 선택 기능이다. 켜기·끄기는 `SHOW_HISTORY` 시크릿으로 정하고, `HISTORY` KV 바인딩은 `wrangler.sample.toml`에 항상 둔다.
- 예약 실행은 Cron을 임시로 바꿔 확인하지 않는다(반영에 최대 15분이 걸린다). 가짜 응답 실행으로 확인하고, 실계정 확인은 위의 `npm run check` 규칙을 따른다.
- 배포는 예약 실행(Cron)이 필요해 Cloudflare Workers를 쓰며 `npx wrangler deploy`로 직접 한다. GitHub 푸시는 배포를 일으키지 않는다.
- `ACCOUNT_TOKEN`·`HOYOLAB_COOKIE`·`DISCORD_WEBHOOK`·`RUN_KEY`은 Cloudflare 시크릿에만 둔다. 예외로 `RUN_KEY`는 `npm run check`가 쓰도록 `.env`에도 둘 수 있다. 에이전트는 `.env`를 열지 않고, 이 값들을 입력·출력하지 않으며 사용자에게 등록 명령(토큰·쿠키는 `node scripts/set-login.js`, 나머지는 `npx wrangler secret put`)을 안내한다.

<!-- ysm-baseline:start rev=3062316474 -->
## 공통 작업 규칙

이 구역은 [`ysm-skills` 프로젝트 적용 표준](https://github.com/yimsemin/ysm-skills/blob/main/baseline/project-standard.md)에 따라 갱신한다. 프로젝트 고유 규칙과 채택한 [조건부 기준](https://github.com/yimsemin/ysm-skills/blob/main/baseline/conditional-rules.md)은 관리 구역 밖에 둔다.

- Git 훅은 `core.hooksPath=.githooks`로 활성화한다. 커밋 메시지와 PR 제목·본문에는 기여자와 봇 모두 AI 표식·트레일러를 넣지 않는다.
- 저장소 내부 작업 브랜치는 `feat/`, `fix/`, `docs/`, `chore/`, `ci/` 뒤에 kebab-case를 권장한다. 커밋·PR 제목은 `<type>(<선택 scope>): <요약>` 형식을 따른다.
- `main`과 `develop`은 PR로 갱신한다. `main`의 첫 커밋과 쓰기 권한자가 한 명인 저장소의 직행 선언은 예외다. 보호 브랜치와 태그의 강제 변경은 팀의 승인과 [표준에 명시된 보호 절차](https://github.com/yimsemin/ysm-skills/blob/main/baseline/project-standard.md#git-예외와-프로젝트별-설정)를 따른다.
- Dependabot이 지원하는 의존성 또는 외부 GitHub Actions를 실제로 사용하는 활성 저장소에는 Dependabot을 설정한다. Dependabot PR은 유지관리자가 검토 후 승인해 병합하고 작업 브랜치를 정리한다. 자동 병합은 금지한다.
- 프로젝트 전용 의존성, 가상환경, 캐시와 생성물을 프로젝트 폴더에 둔다. 폴더를 삭제하면 프로젝트 전용 설치물과 파일도 함께 삭제되는 구성을 유지한다.
- 비밀값과 개인·운영 데이터는 Git에 넣지 않는다. GitHub Actions는 기본 읽기 권한을 쓰고 필요한 작업에만 쓰기 권한을 준다. 포크 PR에 시크릿을 노출하지 않는다.
<!-- ysm-baseline:end -->
