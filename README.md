# KeepThis CLI

<img src="docs/assets/wordmark-terminal.png" alt="KeepThis CLI wordmark in a terminal" width="640">

**Edit with AI. Keep the UX you intended.**
A UX regression guard for AI-powered UI changes.

> 코딩 에이전트가 화면을 고칠 때마다, 사용자가 승인한 UX Guardrail이 지켜졌는지 **코드가 측정·판정**해 에이전트에게 돌려주는 터미널용 UX 회귀 가드.

KeepThis는 두 가지 형태로 제공됩니다. Claude가 앱(claude.ai)과 터미널(Claude Code)에서 같은 모델을 쓰듯, **하나의 측정 엔진을 두 표면에서** 씁니다.

| | KeepThis for Chrome | **KeepThis CLI** (이 저장소) |
|---|---|---|
| 쓰는 방식 | 사람이 Side Panel에서 보고 누름 | 에이전트가 작업을 끝낼 때마다 자동 실행 |
| 사람이 하는 일 | Baseline 저장 · Check · Fix 복사 · Accept | Baseline 승인 · Accept (그 외엔 없음) |
| 판정 | Gemini가 해석 | **코드가 판정** (AI 호출 0회) |
| AI | Gemini (BYOK) | 연결된 에이전트가 설명·수정 |

---

## 원칙 — AI는 판사가 아니라 번역가

```
측정 + 판정          →   번역                     →   결정
KeepThis core (코드)     코딩 에이전트                 사람
무엇이 바뀌었고,         왜 중요한지 설명하고          기준 승인 · Accept
Guardrail을 어겼는가     직접 다시 고침                (에이전트는 불가)
```

- **판정은 코드.** 같은 입력이면 항상 같은 결과이고, 네트워크 호출이 없습니다.
- **AI는 양 끝에서 번역.** 사람의 말로 쓴 Guardrail을 검사 조건으로 옮기고(사람 승인 필요), 측정 결과를 수정으로 옮깁니다.
- **기준은 사람만.** 에이전트는 Baseline이나 Guardrail을 바꾸거나 승인할 수 없습니다.

---

## 설치

Node.js 20 이상이 필요합니다. 아직 npm 배포 전이라 내려받아서 빌드합니다. **설치 경로에 공백이 없어야 합니다.**

### 1. CLI 설치 (복사해서 붙여 넣기)

**Windows (PowerShell)**

```powershell
git clone https://github.com/thvlou/keepthis-cli.git C:\tools\keepthis-cli; cd C:\tools\keepthis-cli; npm install; npm run build
```

**macOS / Linux**

```bash
git clone https://github.com/thvlou/keepthis-cli.git ~/tools/keepthis-cli && cd ~/tools/keepthis-cli && npm install && npm run build
```

### 2. 내 프로젝트에 연결 (개발 서버를 켠 상태에서, 내 프로젝트 폴더에서)

**Windows (PowerShell)**

```powershell
$CLI = "C:/tools/keepthis-cli/packages/cli/dist/cli.js"
node $CLI init --dev-server http://localhost:5173 --command "node $CLI"
node $CLI baseline /
```

**macOS / Linux**

```bash
CLI="$HOME/tools/keepthis-cli/packages/cli/dist/cli.js"
node "$CLI" init --dev-server http://localhost:5173 --command "node $CLI"
node "$CLI" baseline /
```

`http://localhost:5173`은 내 개발 서버 주소로 바꿉니다. 끝나면 Claude Code를 프로젝트 폴더에서 새로 시작합니다.

### 에이전트에게 맡기기

Claude Code를 내 프로젝트 폴더에서 열고 이렇게 붙여 넣으면 됩니다. 에이전트는 설치·빌드·점검까지만 하고, 연결(`init`)과 기준 승인(`baseline`)은 경로를 채운 명령으로 사람에게 넘깁니다.

```text
https://github.com/thvlou/keepthis-cli/blob/main/docs/AGENT-INSTALL.md 의 "설치 프롬프트"를 읽고 그대로 따라 KeepThis CLI를 설치해 줘.
```

### 자세한 안내

- [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md): 준비물부터 첫 차단, 문제 해결, 제거까지 단계별 안내
- [docs/AGENT-INSTALL.md](docs/AGENT-INSTALL.md): 에이전트용 설치 프롬프트 전문과 MCP 도구
- [bench/README.md](bench/README.md): 확장과 CLI를 비교한 측정 하네스

---

## 바이브 코딩 중에 쓰는 흐름

```bash
npx keepthis init               # 1회: .keepthis/ 생성 + Claude Code 연결 (변경 내용을 보여주고 동의를 받음)
npx keepthis baseline /         # 마음에 드는 화면이 나왔을 때 — 관찰된 후보 중 지킬 것만 체크
```

그다음은 평소처럼 Claude Code와 대화하면 됩니다.

```
> 상단에 카테고리 필터랑 "요즘 뜨는 작품" 섹션 추가해줘
● Claude: FilterBar.tsx, Trending.tsx 추가
● [hook] KeepThis ✗ 3 held · 2 violated — asking the agent to fix (attempt 1/2)
    ✗ MUST · Approved content pushed off the first screen
      measured: Approved content items still in the first screen: 3 (required at least 9) [9 → 3, -6]
      added since baseline: trending-section (820×386px), …
● Claude: Trending을 그리드 아래로 옮기겠습니다 … 수정
● [hook] KeepThis ✓ 5 held across 1 route(s)
```

- 무관한 수정은 한 줄만 출력하고 지나갑니다.
- 같은 위반으로 2번 연속 막히면 더 막지 않고 사람에게 넘깁니다.
- 페이지가 아직 로딩 중이면 판정하지 않고 통과시킵니다.
- 의도한 변화라면 사람이 `npx keepthis accept /`로 새 기준을 승인합니다.

결과는 `npx keepthis report / --open`으로 KeepThis 디자인 시스템 리포트(HTML)에서 볼 수 있습니다.

---

## 명령

| 명령 | 설명 | 에이전트 |
|---|---|---|
| `init` | `.keepthis/` 생성, Claude Code에 Stop hook · MCP · 차단 규칙 설치 | 차단 |
| `baseline [route]` | 현재 화면을 기준으로 승인, 관찰 후보에서 Guardrail 선택 | 차단 |
| `check [route]` | 기준과 비교. 종료 코드 0 통과 · 1 must 위반 · 2 판정 보류 · 3 설정 오류 | 허용 |
| `check --json` | 구조화 결과 (에이전트 · CI용) | 허용 |
| `check --hook` | Claude Code Stop hook 모드 | (hook이 실행) |
| `accept [route]` | 현재 화면 전체를 새 기준으로 | 차단 |
| `guardrails [list\|toggle\|priority\|add\|remove\|review]` | Guardrail 보기·편집, 에이전트가 번역한 검사 조건 승인 | 편집 차단 |
| `report [route] [--open]` | 마지막 검사의 HTML 리포트 | 허용 |
| `doctor` | 개발 서버 · 브라우저 · hook · 권한 점검 | 허용 |

"차단"은 두 겹입니다: `init`이 설치하는 Claude Code deny 규칙, 그리고 대화형 터미널이 아니면 실행을 거부하는 CLI 자체 검사.

### MCP 도구 (`keepthis-mcp`)

| 도구 | 설명 |
|---|---|
| `list_guardrails` | 승인된 Guardrail 읽기 (작업 전에) |
| `check` | 실제 브라우저에서 측정 · 판정 |
| `get_last_result` | 마지막 결과 |
| `get_page_structure` | 기준 화면의 요소와 측정값 (검사 조건 번역용) |
| `propose_guardrail_check` | 사람 말로 쓴 Guardrail을 검사 조건으로 **제안** — 대기열에만 들어가고, 사람이 `keepthis guardrails review`에서 현재 값을 보고 승인해야 활성화 |

---

## 무엇을 판정하나

`baseline`이 실제 화면에서 관찰해 제안하는 Guardrail 5종은 모두 코드 검사 조건을 갖습니다.

| Guardrail (예) | 검사 |
|---|---|
| 본문의 주요 액션에 스크롤 없이 닿을 수 있다 | 그 요소가 첫 화면 안에 있는가 (스크롤 위치·sticky 보정) |
| 본문의 주요 섹션이 페이지에 남아 있다 | 그 요소가 렌더링되어 있는가 |
| 첫 화면에 주요 콘텐츠가 N개 이상 보인다 | **승인된** 콘텐츠 중 첫 화면에 남은 개수 ≥ N (새로 들어온 콘텐츠는 세지 않음) |
| 첫 화면의 컨트롤이 N개를 넘지 않는다 | 첫 화면 버튼·링크·입력 수 ≤ N |
| 페이지 섹션의 현재 순서가 유지된다 | 기존 섹션의 상대 순서 (새 섹션 추가는 허용) |

판정과 별개로 **삭제된 요소는 항상 보고**합니다. 에이전트가 숫자를 맞추려고 기능을 지우는 경우를 잡기 위해서입니다. 접근성(axe-core) 신규 위반도 함께 보고하지만 차단 조건은 아닙니다.

---

## 데모 (이 저장소에서 바로)

```bash
npm install
npm run build
npm test            # 단위 테스트 (확장에서 가져온 127개 + CLI 31개)
npm run e2e         # 실제 브라우저로 init → baseline → 회귀 → hook 차단 → 판정 보류 → MCP까지
```

데모 페이지만 띄우려면 `npm run demo` (기준 상태) / `npm run demo:changed` (17.1 회귀 상태) — `http://localhost:4173`.

브라우저는 Playwright 내장 Chromium을 먼저 쓰고, 없으면 설치된 Chrome이나 Edge를 씁니다. 둘 다 없으면 `npx playwright install chromium`.

### 다른 프로젝트에서 써 보기 (npm 배포 전)

```bash
# keepthis-cli 저장소에서 한 번
npm install && npm run build

# 내 앱 폴더에서 — hook과 MCP가 빌드된 CLI를 절대 경로로 부르도록 연결
cd /path/to/your-app
node /abs/path/keepthis-cli/packages/cli/dist/cli.js init --command "node /abs/path/keepthis-cli/packages/cli/dist/cli.js"
node /abs/path/keepthis-cli/packages/cli/dist/cli.js baseline /
```

---

## 저장 구조

```
.keepthis/
  config.json              커밋 — 개발 서버, 뷰포트
  baselines/<route>.json   커밋 — 승인된 UX 계약 (Guardrail + 검사 조건 + 스냅샷)
  baselines/*.jpg          무시 — 스크린샷
  proposals/               무시 — 에이전트가 제안한 검사 조건 (승인 대기)
  state/ · reports/        무시
```

확장에서 저장한 v1 Baseline도 읽어서 v2로 변환합니다. 확장 Guardrail은 검사 조건이 없으므로 "수동 확인 필요"로 표시되고, 에이전트가 검사 조건을 제안하면 승인할 수 있습니다.

---

## 범위와 한계

- `http://localhost` · `http://127.0.0.1`만 측정합니다.
- 로그인이 필요한 페이지는 아직 지원하지 않습니다.
- 사람 말로 쓴 Guardrail은 검사 조건이 승인되기 전까지 판정하지 않습니다.
- 데이터로 조립되는 텍스트(필터 선택값이 들어간 제목 등)는 삭제+추가로 잡힐 수 있습니다 (확장에서 넘어온 미해결 과제).
- 실사용 수치(자가 수정 성공률, 거짓 차단 비율, 검사 지연)는 아직 측정하지 않았습니다. PRD 12장의 지표는 목표치입니다.

자세한 요구사항은 [PRD.md](PRD.md), 디자인 시스템은 [design.md](design.md), 확장과 공유하는 엔진의 출처는 [packages/core/ORIGIN.md](packages/core/ORIGIN.md).

---

## 글꼴 출처

CLI 워드마크의 글자 모양은 KeepThis 확장의 UI 글꼴에서 가져왔습니다. 글꼴 파일은 이 저장소에 포함하지 않으며, "KeepThis" 8글자를 그린 도트 데이터만 들어 있습니다.

- 둥근모꼴+Fixedsys 1.3 (CACTUS, 길형진, http://cactus.tistory.com/193), Public Domain
- 원본 둥근모꼴: 김중태
- Fixedsys Excelsior: Darien Gavin Valentine
