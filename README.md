# visual-qa

화면 작업이 끝나면 Claude가 **브라우저를 직접 눌러 검사**하고, 같은 흐름을 **장면별 자막(✅/❌)이 붙은 MP4 영상**으로 만들어 주는 Claude Code 플러그인입니다.
코드를 실행하지 않는 사람(기획자 · 디자이너 · QA)에게 "무엇을 확인했고 결과가 어떤지"를 영상 하나로 보여 줄 수 있습니다.

```
장면 (scene.json + clipN.body.js)  ← 한 번 써 두면
  ├─ 검사:  Playwright 테스트로 돌림 → 장면별 ✅/❌ · 콘솔 에러 · 실패한 요청
  ├─ 영상:  실제로 누르며 녹화 → 시작 화면 · 자막 · 강조 테두리 · 끝 요약이 들어간 MP4
  └─ 비교:  바뀌기 전 ↔ 지금을 좌우로 붙인 영상
```

## 특징

- **판정은 화면에서 읽은 값으로만** — 장면마다 `done(id, pass)` 로 실제 값을 확인해 ✅/❌
- **장면 하나로 검사 · 영상 · 비교** — 흐름을 테스트용 · 영상용으로 두 번 쓰지 않음
- **선명한 자막** — 녹화 화면에 띄우지 않고, 영상을 조립할 때 글꼴로 입힘 (1920 폭)
- **클립 이어 찍기** — 역할 · 화면 크기별 클립을 순서대로 찍고, 브라우저 저장소 데이터를 다음 클립에 넘김
- **기본 1.5배속** — 느리게 찍고 빠르게 보여 줌 (`--speed 1` 이면 그대로)
- **확인하는 곳을 확대** — `look()` 한 곳으로 영상이 부드럽게 확대됐다가 돌아옴 (화면 녹화 앱의 자동 확대처럼, 녹화 중 화면은 그대로)
- **실패하면 그 순간 사진** — ❌ 장면은 스크린샷이 같이 남음
- **메신저용 작은 파일** — `--small on`
- **선명 모드** — `--sharp on` · 「선명하게 찍어줘」: 2배 해상도로 찍어 작은 글씨 · 1px 선 · 확대한 곳까지 또렷 (빠른 애니메이션은 조금 끊김)
- **보기 페이지 (원할 때만, `--page on`)** — 영상 옆에 HTML 한 장: 장면 목록을 누르면 그 장면부터 재생 · 판정 · 확인한 값 · ❌ 사진
- **눌러서 장면 만들기** — 앱을 직접 눌러 보면(Playwright codegen) 그 동작이 장면 초안이 됨. 녹화 창에서 찍은 「확인」 하나가 장면 하나
- **MCP 없이 녹화** — 따로 띄운 브라우저에서 찍어 MCP 호출 시간 한도 · 다른 세션 브라우저와 부딪히지 않음
- **문구가 바뀌어도 장면 고침** — 버튼 이름 · 안내 문구가 바뀌어 장면이 깨지면, 실패 순간 화면에서 닮은 것을 찾아 고침을 제안 (`기간 줄여서 빨리 끝내기` → `기간 줄이기`)
- **빠른 녹화** — 보는 사람을 위한 멈춤은 실제로 기다리지 않고 조립 때 화면을 늘려 붙임 · 장면의 대기 `W()` 도 화면이 잠잠해지면 바로 넘어감 (녹화 2 ~ 3배 빠름, 영상은 같음)
- **움직이는 커서** — 화살표 커서가 누를 곳으로 미끄러져 간 뒤 누름
- **전후 비교에 달라진 곳 표시** — 장면 판정 순간의 두 화면을 픽셀로 비교해 달라진 자리에 분홍 테두리, 「화면 N곳 다름」
- **코드 리뷰도 같이** — 검사할 때 바뀐 코드를 리뷰하고(`/code-review`, 없으면 직접), "빈 목록이면 에러" 같은 지적은 장면으로 실제로 눌러 재현됐는지까지 확인 (「리뷰 빼고」로 끄기)
- **회사 화면 가리기** — `scene.json` 의 `mask` 로 이메일 · 전화번호 · 이름 · 지정한 요소를 영상 · 사진 · 자막에서 가림

## 필요한 것

| 무엇 | 왜 | 설치 |
|---|---|---|
| Claude Code | 스킬 실행 | https://claude.com/claude-code |
| Node.js 18+ | 스크립트 실행 | https://nodejs.org |
| Playwright + Chromium | 검사 · 녹화 | **프로젝트에 없어도 됨** — 처음 부를 때 사용자 폴더(`~/.visual-qa/runtime`)에 한 번 설치할지 물어봄. 프로젝트 `package.json` 은 그대로 |
| ffmpeg | 영상 조립 | Windows `winget install Gyan.FFmpeg` · macOS `brew install ffmpeg` · Linux `apt install ffmpeg` |
| Playwright MCP (선택) | Claude가 화면을 들여다보며 장면 쓰기 · Playwright 가 없을 때 녹화 | **플러그인에 같이 들어 있음** — 설치 후 Claude Code 재시작 |

**몰라도 됩니다** — 처음 부를 때 준비물을 확인하고, 없는 것이 있으면 **쓰는 PC의 운영체제에 맞는 명령**(Mac이면 `brew …`, Windows면 `winget …`, Linux면 `apt …`)을 보여 주며 "설치할까요?" 하고 묻습니다.
좋다고 하면 Claude가 설치하고 다시 확인합니다 (Linux의 `sudo` 명령처럼 비밀번호가 필요한 것만 직접 실행하도록 안내).
설치하지 않으면 없는 것 때문에 못 하는 단계만 건너뛰고 나머지는 계속합니다 (예: ffmpeg가 없어도 검사 결과는 나옴).

플러그인에 든 Playwright MCP는 다른 playwright 플러그인과 부딪히지 않게 따로 뜹니다(`--isolated`). 그래서 브라우저 로그인 상태가 남지 않으니, 로그인은 장면 폴더의 `helpers.js` 에 함수로 두세요. 직접 확인하려면:

```
node <플러그인 폴더>/skills/visual-qa/scripts/doctor.mjs
```

## 설치

Claude Code에서:

```
/plugin marketplace add Leeseunghwan7305/visual-qa
/plugin install visual-qa@visual-qa
```

업데이트: `/plugin marketplace update visual-qa`

## 처음 써 보기 (5분) — 공개 예시로

플러그인에 공개 TodoMVC 데모(`https://demo.playwright.dev/todomvc`)용 예시 장면이 들어 있습니다. 회사 앱 없이 바로 돌려 볼 수 있습니다.

```
/visual-qa 예시 장면으로 영상 만들어줘
```

장면 5개(할 일 추가 · 남은 수 · 완료 체크 · Active 필터 · 휴대폰 폭)를 녹화해 `<바탕화면>/qa/TodoMVC_예시_E2E_영상_<날짜>.mp4` 가 생깁니다.

## 내 프로젝트에 쓰는 순서

> **직접 부를 때만 동작합니다** — `/visual-qa …` 로 부르세요. "화면 확인해줘" 같은 말에 Claude가 알아서 켜지 않습니다 (녹화 · 브라우저 실행이 원치 않을 때 돌지 않게).

1. **앱을 띄운다** — 로컬 개발 서버 (예: `npm run dev`)
2. **검사를 부탁한다**
   ```
   /visual-qa 로그인 화면
   ```
   Claude가 바뀐 화면을 찾아 장면(S1, S2 …)을 제안하고, 확인한 뒤 장면 폴더를 만듭니다.
   기본 위치는 `~/.visual-qa/scenes/<프로젝트>/<기능>/` (저장소 밖, 개인 폴더)
3. **검사 + 영상이 한 번에** — 검사가 끝나면 묻지 않고 바로 영상까지 만듭니다 (`<바탕화면>/qa/<제목>_E2E_영상_<날짜>.mp4`)
4. **결과를 받는다** — 장면별 ✅/❌, 코드 리뷰 지적(화면에서 재현됐는지), 콘솔 에러, 실패한 요청, 스크린샷, 🎬 영상 경로 (보기 페이지는 원할 때만). 검사만 원하면 "검사만"이라고 말하면 됩니다
5. **화면이 바뀌면** "다시 찍어줘" — 저장된 장면으로 바로 다시 녹화
6. **무엇이 바뀌었는지 보여 줄 때** "develop이랑 전후 비교 영상 만들어줘"

장면을 Claude 대신 **직접 눌러서** 만들고 싶으면 "내가 눌러서 장면 만들게" — 브라우저와 녹화 창이 뜨고, 확인할 곳은 녹화 창의 확인(assert) 버튼으로 찍으면 됩니다.

로그인이 필요한 앱은 장면 폴더의 `helpers.js` 에 로그인 함수를 만들어 두면 모든 장면에서 씁니다 (예시 폴더 참고). 테스트 · 데모 계정을 쓰세요.

### 영상은 어디에?

- 기본: **바탕화면의 `qa` 폴더** (없으면 자동으로 만듦). Windows 에서 OneDrive 가 바탕화면을 옮겼으면 그쪽 바탕화면에 만듭니다
- 바탕화면이 없는 PC(서버 등): `~/visual-qa/`
- 바꾸려면: 환경변수 `VISUAL_QA_OUT=<폴더>` 를 두거나, "영상은 D:\videos 에 저장해줘" 처럼 말하면 됩니다

## 장면 폴더 모양

```
<기능>/
  scene.json      제목 · 앱 주소 · 클립 목록 · 다음 클립으로 넘길 저장소 키
  helpers.js      (선택) 로그인 등 공통 함수
  clip1.body.js   장면 S1 ~ S2
  clip2.body.js   장면 S3 ~ S4
```

```json
{
  "title": "TodoMVC 예시",
  "base": "https://demo.playwright.dev/todomvc",
  "keep": ["react-todos"],
  "mask": ["개인정보", ".user-name", { "word": "우리회사" }],
  "clips": [
    { "name": "clip1", "size": "1280x800", "who": "처음 쓰는 사람" },
    { "name": "clip3", "size": "390x844", "who": "휴대폰", "fresh": true }
  ]
}
```

```js
// clip1.body.js
await p.goto(BASE); await W(1000);
await rule('S1', '할 일을 입력하고 Enter 를 누르면 목록에 추가된다');
await addTodo('기획서 읽기');                 // helpers.js
const items = p.getByTestId('todo-item');
await look(items.first());                    // 주황 테두리로 강조
await done('S1', (await items.count()) === 1, '할 일 1개');
```

## 스크립트 (Claude가 부르지만 직접 써도 됩니다)

| 스크립트 | 하는 일 |
|---|---|
| `scripts/test.mjs <장면폴더>` | 장면을 Playwright 테스트로 실행 · 장면별 결과 JSON. `--emit <파일>` 로 CI용 테스트 파일 생성 |
| `scripts/repair.mjs <장면폴더>` | 요소를 못 찾아 깨진 장면의 고침 제안 (`--apply on` 으로 적용, `--run on` 이면 검사부터) |
| `scripts/record.mjs <장면폴더>` | 녹화 (따로 띄운 브라우저 — 기본). `--tag before|after --base <주소>` 로 전후 비교용, `--sharp on` 선명 모드 |
| `scripts/scene-new.mjs <장면폴더> --base <주소> --codegen on` | 직접 눌러 장면 초안 만들기 (`--from <codegen.js>` 로 바꾸기만) |
| `scripts/runtime.mjs [install]` | 쓸 Playwright 찾기 · 사용자 폴더에 전용 설치 |
| `scripts/doctor.mjs` | 준비물 확인 · 운영체제별 설치 명령 |
| `scripts/wrap.mjs <장면폴더>` | MCP 로 녹화할 때 실행 파일 생성 (`browser_run_code_unsafe` 로 실행 — Playwright 를 못 쓸 때만) |
| `scripts/build.mjs <장면폴더>` | 녹화본을 MP4 하나로 조립 (`--small on`, `--out`, `--font`, `--page on` 이면 보기 페이지 html 도) |
| `scripts/compare.mjs <장면폴더>` | 전 · 후 녹화를 좌우로 붙인 비교 영상 (`--page on` 이면 보기 페이지도) |

## 주의

- 영상 · 스크린샷은 내 PC 파일입니다. 어디에 올릴지는 직접 정하세요 (회사 화면이 담길 수 있음)
- 실제 고객 · 개인 정보가 나오는 화면은 찍지 마세요 — 테스트 · 데모 데이터로. 어쩔 수 없으면 `mask` 로 가리고, 결과 영상을 한 번 직접 보고 보내세요
- 녹화는 사람이 보기 좋게 일부러 느립니다. 빠른 검사는 `test.mjs` 를 쓰세요
- CI에서 돌리려면 `test.mjs --emit` 으로 만든 테스트 파일을 저장소에 넣습니다 (MCP 녹화는 CI에서 돌지 않음)

## 라이선스

MIT
