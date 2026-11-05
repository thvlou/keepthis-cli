# PRD — KeepThis CLI (하이브리드 v2)

> 작성: 2026-11-04 · 상태: **DRAFT — 핵심 결정 승인됨 (2026-11-04, 14장·15장)** · 작성 근거: v2-cli-plan.md (확장 저장소 devlog, 비공개)
> 이 문서는 새 저장소의 PRD 초안이다. 새 저장소를 만들면 루트의 `PRD.md`로 옮기고, 여기서 작업용 `CLAUDE.md`를 파생한다.
> 표기: `FACT` / `APPROVED` / `PROPOSAL` / `INFERENCE` / `OPEN` (CLAUDE.md 20장 규칙과 동일)

---

## 0. 한 문장

**KeepThis CLI는 코딩 에이전트가 화면을 수정할 때마다, 사용자가 승인한 UX Guardrail이 지켜졌는지 코드가 측정·판정해 에이전트에게 돌려주는 터미널용 UX 회귀 가드다.**

### 0.1 브랜드 (`APPROVED`, 기존 그대로)

| 항목 | 값 |
|---|---|
| 제품명 | `KeepThis` |
| 태그라인 | `Edit with AI. Keep the UX you intended.` |
| 카테고리 설명 | `A UX regression guard for AI-powered UI changes.` |

### 0.2 하이브리드 구성

Claude가 앱(claude.ai)과 터미널(Claude Code)로 같은 모델을 다른 표면에서 제공하듯, KeepThis도 **하나의 측정 엔진을 두 표면에서 제공**한다.

| 표면 | 저장소 | 주 사용자 행동 | 역할 |
|---|---|---|---|
| **KeepThis for Chrome** (기존) | `keepthis` (현재 저장소, 유지) | 사람이 브라우저에서 보고 누름 | 사람이 보고 결정하는 화면 |
| **KeepThis CLI** (신규) | `keepthis-cli` (신규, 분리) | 에이전트가 매 턴 자동 실행, 사람은 기준·승인만 | 에이전트 루프 안의 자동 계측기 |

두 표면은 **같은 Baseline 파일 형식**을 써서 서로 내보내고 가져올 수 있다 (8장).

### 0.3 책임 분리 (`APPROVED` 2026-11-04 — 기존 0.3절의 갱신)

```
① 의도 → 검사 조건 (입력 번역)     ② 측정 + 판정            ③ 결과 → 의미·처방 (출력 번역)     ④ 결정
AI가 자연어 Guardrail을        →   KeepThis core (코드)  →   AI가 근거를 읽고              →   User
검사 조건으로 번역해 제안            무엇이 바뀌었고           왜 중요한지 설명, 수정             검사 조건 승인 · 수정
(사람이 승인해야 활성화)             Guardrail을 어겼는가       (에이전트가 직접 재수정)            Baseline Accept
```

> 기존: 코드는 측정하고, AI는 해석하고, 사용자가 결정한다.
> CLI: **코드는 측정하고 판정한다. AI는 번역하고 처방한다. 결정은 사용자가 내린다.**

**AI는 판사가 아니라 번역가다.** AI는 판정 경로(②) 밖의 양 끝, 즉 사람의 의도를 검사 조건으로 옮기는 입력 번역(①)과 측정 결과를 의미와 수정으로 옮기는 출력 번역(③)에만 쓴다.

### 0.4 AI는 누구의 것을 쓰나 (`APPROVED`)

| 표면 | 번역을 맡는 AI | KeepThis 자체 API 키 |
|---|---|---|
| Chrome 확장 | Gemini (BYOK) — 붙어 있는 에이전트가 없으므로 KeepThis가 AI를 직접 부른다 | 필요 |
| CLI + 코딩 에이전트 | **연결된 에이전트 자신** (Claude Code 등) — MCP로 근거를 받아 번역·처방 | 불필요 |
| CLI 단독 (`--explain`) | Gemini (BYOK, 선택) | 선택 |

→ CLI는 AI를 **내장하지 않고 빌려 쓴다.** 비용·할당량이 KeepThis에 생기지 않고, 에이전트가 바뀌어도(Claude Code · Codex 등) 그대로 동작한다.

---

## 1. 배경과 문제

### 1.1 기존 근거
AI로 UI를 수정하는 사용자가 겪는 문제는 생성 실패가 아니라 **검수 부담**이다.
- 요청하지 않은 변화가 함께 들어온다
- 원래 상태로 되돌리는 데 시간이 오래 걸린다
- 확인·재요청이 반복되며 작업 흐름이 끊긴다
- 의도한 변화와 아닌 변화를 구분하기 어렵다

### 1.2 확장 버전이 구조적으로 풀지 못한 것 (`INFERENCE`)

| 한계 | 원인 |
|---|---|
| **검사 누락** | 사람이 Check를 눌러야만 검사됨. 제품 전제가 "사람은 변화를 기억으로 못 잡는다"인데 검사 시점을 사람 기억에 맡김 |
| 수정 루프의 수작업 | 회귀 1건당 약 6~7회 조작 + 앱 전환 2회 (Check → Fix → Copy → 붙여넣기 → 복귀 → Check) |
| 할당량 | 판정을 Gemini에 맡겨 무료 티어 분당 20회에 묶임 (포트폴리오 P12 한계 02) |
| 뷰포트 | 지금 열린 창 크기 1개만 측정 |
| 원인 추적 불가 | 언제 어떤 수정에서 생긴 변화인지 알 수 없음 (P12 한계 04) |

### 1.3 왜 지침(CLAUDE.md)이나 브라우저 MCP만으로는 안 되나
- 지침은 권고일 뿐 강제되지 않고, 에이전트는 수정 이전 상태를 기억하지 못하며 측정 수단이 없다.
- 브라우저 MCP(Playwright · Chrome DevTools)로 에이전트가 화면을 보게 하면 **AI가 자기 결과를 판정**한다. 확장 MVP에서 실제로 관찰된 AI 오판(내비 삭제 제안, 로딩을 삭제로 오인, 안 움직인 CTA를 밀렸다고 추론)이 사람 확인 없이 반복된다.
- hook은 "반드시 실행"만 보장한다. 무엇을 재고 판정할지는 KeepThis core가 맡는다.

---

## 2. 목표와 비목표

### 2.1 목표
1. 에이전트 턴마다 Guardrail 검사가 **자동으로, 누락 없이** 실행된다.
2. Guardrail 위반 시 에이전트가 **측정 근거를 받아 스스로 재수정**한다.
3. 기준(Baseline · Guardrail) 변경과 승인은 **사람만** 할 수 있다.
4. 판정은 **결정적**이다 — 같은 입력이면 같은 결과, AI 호출 없이.
5. 확장과 같은 측정 정의를 공유한다 — 두 표면의 판정이 갈라지지 않는다.

### 2.2 비목표 (CLI v1에서 하지 않음)
- KeepThis가 직접 코드를 고치는 것 (에이전트가 고친다)
- 미적 품질 · 일반 디자인 점수 · 접근성 점수
- 로그인 필요한 페이지, localhost 외 사이트
- 서버 · 계정 · 팀 · 결제 · 텔레메트리
- 픽셀 diff, 오버레이, 비교 슬라이더
- route당 복수 Baseline · 이력
- 프로젝트 지침 파일(CLAUDE.md · README · design-system.md) 읽기 (D-03 유지)

---

## 3. 사용자와 시나리오

### 3.1 주 사용자
- Claude Code(또는 MCP를 지원하는 코딩 에이전트)로 **코드에서 직접 디자인하는** 디자이너 · 프론트엔드 개발자 · PM
- 로컬 개발 서버(`localhost`)를 띄워 놓고 대화로 화면을 반복 수정하는 사람

### 3.2 JTBD
> 에이전트에게 새 기능을 맡길 때, 이미 맞춰 둔 UX가 몰래 무너지지 않게 하고 싶다. 그래서 내가 매번 확인하지 않아도, 무너지면 에이전트가 알아서 되돌리게 하고 싶다.

### 3.3 핵심 시나리오 (요약 — 상세는 v2-cli-plan.md 5.3절)

| # | 상황 | 사람 조작 | 결과 |
|---|---|---|---|
| S1 | 최초 설정 | `keepthis init` | hook · MCP · deny 규칙 설치 |
| S2 | 마음에 드는 화면 | `keepthis baseline /` + 후보 체크 | Baseline + Guardrail 저장 |
| S3 | 무관한 수정 | 없음 | 한 줄 `✓` 출력 후 계속 |
| S4 | 요청 외 UX 회귀 | 없음 | hook 차단 → 에이전트 재수정 → 재검사 통과 |
| S5 | 의도한 변화 | 에이전트 질문에 답하거나 `keepthis accept /` + `y` | 새 Baseline |
| S6 | 로딩 중 · 측정 불가 | 없음 | 판정 보류, 차단하지 않음 |
| S7 | 같은 위반 2회 연속 | 판단 | 강제 해제, 사람에게 넘김 |
| S8 | 결과 확인 | `keepthis report /` 또는 확장에서 가져오기 | Before/Current 비교 |

---

## 4. 기존 확정 결정(D-01~D-09)의 CLI 적용

| ID | 확장 결정 | CLI 적용 | 상태 |
|---|---|---|---|
| D-01 | Guardrail 0개면 change_summary | 동일. 0개면 **변화만 보고하고 hook은 절대 차단하지 않음** | 유지 |
| D-02 | Accept는 전역, Ignore는 이슈 단위, Accept 확인 필수 | `accept`는 사람만 실행 가능(에이전트 deny) + 확인 프롬프트. `ignore <issueId> --reason`도 사람만 | 유지·강화 |
| D-03 | 프로젝트 지침 읽기 제외 | KeepThis는 지침을 읽지 않음. 단 `init`이 `.claude/settings.json`에 **쓰기**는 함 → 사용자 동의 프롬프트 필수 | 유지 + `OPEN` |
| D-04 | 실시간 감시 제외 | 파일 감시(watch)는 하지 않음. 검사는 에이전트 Stop 시점에만. **AI 호출이 없는 자동 검사**이므로 AC-07의 취지(자동 AI 호출·데이터 전송 금지)는 유지 | 재해석 · `OPEN` |
| D-05 | UI 영문 → 층위 분리로 부분 변경 | 에이전트가 읽는 hook 메시지: 영문 + 수치. 사람이 읽는 report 산문: 한국어(확장 층위 규칙과 동일) | `PROPOSAL` |
| D-06 | View change P1 | `report`의 Before/Current 나란히 보기까지. 오버레이·슬라이더·픽셀 diff 없음 | 유지 |
| D-07 | routeKey 정규화 | 동일 (`route-key.ts` 공유) | 유지 |
| D-08 | 후보는 코드가 관찰 | 동일. 터미널 체크 프롬프트, 상위 2개 기본 체크 | 유지 |
| D-09 | 첫 화면 영향 우선 | `report`와 hook 메시지 모두 첫 화면 영향 → 수치 → Guardrail 순 | 유지 |
| **D-10** | — | **관찰 Guardrail은 코드가 판정한다** (A안) | `APPROVED` |
| **D-11** | — | **에이전트는 기준을 바꾸거나 승인할 수 없다** (권한 경계) | `APPROVED` |
| **D-12** | — | **저장소 분리 + core 공유 방식** (7장) | `APPROVED` |
| **D-13** | — | **AI는 판정하지 않고 번역한다** — 입력 번역(자연어 → 검사 조건 제안, 사람 승인 필수)과 출력 번역(근거 → 설명·처방)에만 사용 (0.3 · 0.4절) | `APPROVED` |

---

## 5. 기능 요구사항

### 5.1 명령 (CLI)

| ID | 명령 | 설명 | 우선순위 |
|---|---|---|---|
| CLI-01 | `keepthis init` | 설정 파일 생성(개발 서버 주소, 뷰포트 목록), `.keepthis/` 생성, Claude Code 연동 설치(동의 후) | P0 |
| CLI-02 | `keepthis baseline [route]` | 뷰포트별 캡처 → 관찰 후보 체크 → Baseline 저장. 기존 Baseline이 있으면 교체 확인 | P0 |
| CLI-03 | `keepthis check [route \| --all]` | 현재 상태 캡처 → diff → 코드 판정 → 리포트. 종료 코드 0 통과 / 1 must 위반 / 2 측정 불가 / 3 설정 오류 | P0 |
| CLI-04 | `keepthis check --hook` | Claude Code Stop hook 전용 출력. 위반 시 `decision: "block"` + `reason`. `stop_hook_active`와 자체 재시도 상한 확인 | P0 |
| CLI-05 | `keepthis check --json` | 구조화 결과 출력 (다른 에이전트·CI용) | P0 |
| CLI-06 | `keepthis accept [route]` | 현재 상태를 새 Baseline으로. 전체 페이지가 바뀐다는 확인 프롬프트 필수. TTY가 아니면 거부 | P0 |
| CLI-07 | `keepthis guardrails [route]` | 목록 · 켜기/끄기 · 우선순위(must/should) · 문장 수정 · 직접 추가 | P0 |
| CLI-08 | `keepthis report [route]` | 마지막 검사 결과를 HTML로 (Before/Current 나란히, 첫 화면 영향 → 근거 → 측정 전체 접힘) | P1 |
| CLI-09 | `keepthis ignore <issueId> --reason` | 이번 결과에서 숨김. 사유 3종(D-02). Baseline 불변 | P1 |
| CLI-10 | `keepthis export / import` | 확장과 Baseline 파일 교환 (8장) | P1 |
| CLI-11 | `keepthis doctor` | 개발 서버 접속, Playwright 브라우저 설치, hook 설치 상태, 권한 규칙 점검 | P1 |
| CLI-12 | `keepthis check --explain` | Gemini(BYOK)로 설명·수정 지시문 생성. 기본 꺼짐. 판정은 바뀌지 않음 | P2 |

### 5.2 에이전트 연동

| ID | 항목 | 내용 | 우선순위 |
|---|---|---|---|
| AG-01 | Stop hook | `init`이 `.claude/settings.json`에 등록. 에이전트가 끝내려 할 때 `check --hook` 실행 | P0 |
| AG-02 | MCP 서버 `keepthis-mcp` | **읽기 전용 도구**: `check(route?)`, `list_guardrails(route?)`, `get_last_result(route?)`, `get_page_structure(route?)` (검사 조건 번역에 필요한 요소 목록) | P0 |
| AG-08 | 제안 도구 `propose_guardrail_check` | 에이전트가 자연어 Guardrail을 검사 조건으로 번역해 **대기 영역에만** 제출. 활성 Guardrail은 바뀌지 않음. 활성화는 사람이 `keepthis guardrails review`로 승인 (D-11 · D-13) | P1 |
| AG-03 | 권한 차단 | `init`이 deny 규칙 등록: `Edit(.keepthis/**)`, `Write(.keepthis/**)`, `Bash(keepthis accept*)`, `Bash(keepthis baseline*)`, `Bash(keepthis guardrails*)`, `Bash(keepthis ignore*)` | P0 |
| AG-04 | 재시도 상한 | 같은 Guardrail 위반으로 연속 2회 차단하면 3회째는 차단하지 않고 사람에게 넘기는 메시지 출력 | P0 |
| AG-05 | 브라우저 상주 | MCP 서버가 브라우저를 띄워 둬서 hook 검사 지연을 줄임 (hook은 MCP 서버가 살아 있으면 재사용) | P1 |
| AG-06 | 다른 에이전트 | Codex 등 MCP 지원 에이전트용 설정 안내, `--json` 출력으로 연동 | P2 |
| AG-07 | Claude Code 플러그인 배포 | hook + MCP + skill + deny 규칙을 플러그인 하나로 | P2 (플러그인 경로 Stop hook 동작을 먼저 검증) |

### 5.3 측정과 판정

| ID | 항목 | 내용 | 우선순위 |
|---|---|---|---|
| MJ-01 | 캡처 | Playwright Chromium, 설정된 고정 뷰포트별 스냅샷 + 보이는 화면 스크린샷 | P0 |
| MJ-02 | readiness | 확장의 readiness 로직 재사용 + network idle 대기. 미준비면 판정 보류(종료 코드 2) | P0 |
| MJ-03 | diff | 확장의 Local Diff Engine 그대로 (core 공유) | P0 |
| MJ-04 | 코드 판정 (D-10) | 관찰 Guardrail 5종은 `check` 필드로 결정적 판정: 주요 액션 도달 · 주요 섹션 존재 · 첫 화면 콘텐츠 N개 이상 · 컨트롤 N개 이하 · 섹션 순서 | P0 |
| MJ-05 | 삭제 감지 | 판정과 별개로 "기존 요소 삭제"를 항상 보고 — 숫자를 맞추려 기능을 지우는 수정을 잡기 위함 | P0 |
| MJ-06 | 심각도·신뢰도 | 코드 규칙: must/should × 변화 크기, 신뢰도는 CLAUDE.md 8.4절 기준(안정 매칭 수치 개수) | P0 |
| MJ-07 | 자유 문장 Guardrail | `check` 필드가 없는 사용자 문장은 **판정하지 않고 "수동 확인 필요"로 표시** (차단하지 않음). 판정 대상이 되려면 MJ-11로 검사 조건을 얻어야 함 | P0 |
| MJ-11 | 검사 조건 번역 (입력 번역) | 자연어 Guardrail → `GuardrailCheck` 제안. 번역 주체는 연결된 에이전트(AG-08) 또는 `--explain` Gemini. **승인 화면에 "이 조건을 지금 Baseline에 적용하면: 첫 화면 카드 8개 → 유지"처럼 현재 값을 보여줘** 번역이 의도와 맞는지 사람이 확인. 스키마 검증 실패·대상 요소 미발견 시 제안 거부 | P1 |
| MJ-12 | 검사 어휘 확장 | `GuardrailCheck` kind를 관찰 5종 이상으로 늘림 (요소 간 상대 위치, 영역 비율, 뷰포트별 조건 등). 번역 가능한 Guardrail 비율을 늘리는 것이 확장성의 축 | P2 |
| MJ-08 | 접근성 | axe-core(Playwright 주입), resolved/still/new 비교. 차단 조건에는 넣지 않고 보고만 | P1 |
| MJ-09 | 여러 뷰포트 | 데스크톱 + 모바일 동시 판정. Guardrail은 뷰포트별로 지정 가능 | P1 |
| MJ-10 | 상호작용 상태 | 메뉴 열림 등 스크립트 단계 후 캡처 | P2 |

---

## 6. 데이터 계약

### 6.1 `.keepthis/` 구조 (`PROPOSAL`)

```
.keepthis/
  config.json                       # devServer, viewports, retryCap, locale
  baselines/
    <routeSlug>.json                # BaselineRecord v2 (뷰포트별 snapshot 포함)
    <routeSlug>@<viewport>.jpg      # 사람이 보는 용도
  state/                            # git 제외
    last-check/<routeSlug>.json     # 마지막 검사 결과
    hook-session.json               # 연속 차단 횟수
  reports/                          # git 제외
```

### 6.2 BaselineRecord v2 (확장 v1과의 차이만)

```typescript
type Guardrail = {
  // v1 필드 전부 유지 (id, statement, priority, evidenceTypes, scope, enabled, source)
  check?: GuardrailCheck;           // 신규 — 있으면 코드 판정 (D-10)
  viewports?: string[];             // 신규 — 미지정 시 전체
};

type GuardrailCheck =
  | { kind: "reachable_without_scroll"; target: ElementFingerprint }
  | { kind: "section_present"; target: ElementFingerprint }
  | { kind: "min_visible_content"; scope: "first_viewport"; n: number }
  | { kind: "max_first_viewport_controls"; n: number }
  | { kind: "section_order"; order: ElementFingerprint[] };

type BaselineRecord = {
  schemaVersion: 2;
  baselineId: string;
  route: RouteInfo;
  createdAt: string;
  surface: "chrome" | "cli";        // 어디서 만들었는지
  captures: Array<{                 // v1의 단일 screenshot/snapshot → 뷰포트별 배열
    viewport: string;               // "1440x900"
    screenshotPath: string;
    snapshot: PageSnapshot;
  }>;
  guardrails: Guardrail[];
};
```

- v1(확장) Baseline을 가져오면 `captures` 1개로 변환하고, 관찰 후보 문장에서 `check`를 복원할 수 있으면 채운다. 복원하지 못하면 MJ-07 규칙을 따른다.
- **로드 시 스키마 검증과 마이그레이션 필수.** 확장 MVP의 "레거시 Baseline 크래시"(PROJECT-LOG 10.2절)를 반복하지 않는다.

### 6.3 git 정책 (`OPEN`)
- 권장: `config.json`과 `baselines/*.json`은 커밋(팀·브랜치 간 공유, 리뷰 가능), `*.jpg` · `state/` · `reports/`는 `.gitignore`.
- 결정 필요: 스크린샷도 커밋할지(리뷰 편의 vs 저장소 크기).

### 6.4 판정 결과 (`check --json`)

```typescript
type CheckResult = {
  routeKey: string;
  status: "pass" | "violation" | "unmeasurable" | "no_guardrails";
  viewports: Array<{
    viewport: string;
    comparable: boolean;
    verdicts: Array<{
      guardrailId: string;
      priority: "must" | "should";
      result: "held" | "violated" | "needs_manual_review";
      evidence: Array<{ evidenceId: string; statement: string; before?: string; current?: string; delta?: string }>;
      severity?: "high" | "medium" | "low";
      confidence?: "high" | "medium" | "low";
    }>;
    removedElements: Array<{ name: string; evidenceId: string }>;   // MJ-05
    firstViewportImpact: string[];                                   // D-09
  }>;
  pageStateChanged?: { baselineQuery: string | null; currentQuery: string | null };
};
```

---

## 7. 저장소 구조와 core 공유 (`APPROVED` — D-12)

### 7.1 선택지

| 안 | 방식 | 장점 | 단점 |
|---|---|---|---|
| ① 복사 | 새 저장소에 core 코드를 복사 | 가장 빠름 | **정의가 두 곳에 생겨 반드시 갈라진다** (PROJECT-LOG 11장 교훈 2) |
| ② core 패키지 | 새 저장소를 모노레포로 만들고 `@keepthis/core`를 배포, 확장이 의존 | 정의가 한 곳 | 확장 저장소에 의존성 변경 필요 |
| ③ 확장 저장소에 합치기 | 현재 저장소를 모노레포로 전환 | 단순 | "저장소 분리" 요구와 다름 |

### 7.2 권장: ② 를 단계적으로

```
keepthis-cli/                 (신규 저장소, npm workspaces)
  packages/
    core/                     # diff · predicates · observe · judge · route-key · types · schemas
                              #   출처: keepthis@fb2b97e 의 src/diff, src/shared, src/content
    cli/                      # 명령어, Playwright 캡처, 파일 저장
    mcp/                      # keepthis-mcp (읽기 전용 도구)
  fixtures/                   # 확장과 공유하는 판정 계약 fixture
  PRD.md · CLAUDE.md · README.md
```

1. **Phase 0**: core를 확장 저장소의 특정 커밋에서 가져온다(출처 커밋을 `packages/core/ORIGIN.md`에 기록). 이 시점엔 ①과 같다.
2. **계약 테스트**: 같은 fixture 입력에 대해 확장과 CLI가 같은 diff 결과를 내는지 확인하는 테스트를 양쪽에 둔다 — 갈라지면 테스트가 깨진다.
3. **Phase 4**: 확장이 `@keepthis/core`를 의존성으로 쓰도록 전환하면 복사본이 사라지고 ②가 완성된다.

### 7.3 확장 저장소에 남는 것
- Side Panel UI, Chrome 어댑터(captureVisibleTab · executeScript · storage), Gemini client, 확장 전용 결정.
- 확장은 계속 독립 제품으로 동작하며, CLI가 없어도 지금처럼 쓸 수 있다.

---

## 8. 두 표면 사이의 연결

| 흐름 | 방법 | 제약 |
|---|---|---|
| 확장 → CLI | 확장에 `Export baseline` 버튼 (사용자가 JSON 다운로드) → `keepthis import <file>` | 확장에 파일 읽기 권한을 추가하지 않음 (D-03 · AC-06) |
| CLI → 확장 | `keepthis export` → 확장의 `Import baseline`(파일 선택 대화상자) | 사용자가 직접 고르는 방식만 |
| 결과 보기 | `keepthis report`(HTML) 또는 확장에서 가져온 Baseline으로 Check | — |
| 실시간 동기화 | **하지 않음** | 서버 · companion app · Native Messaging 제외 유지 |

---

## 9. 비기능 요구사항

| ID | 항목 | 기준 |
|---|---|---|
| NFR-01 | 지연 | hook 1회 검사 목표: 브라우저 상주 시 3초 이내, 콜드 스타트 10초 이내 (**목표치 · 미측정**) |
| NFR-02 | 결정성 | 같은 Baseline + 같은 스냅샷 → 같은 판정. AI 호출 없음 (`--explain` 제외) |
| NFR-03 | 범위 제한 | `http://localhost` · `http://127.0.0.1`만 캡처 (`isSupportedRoute` 공유). 그 외 URL은 거부 |
| NFR-04 | 네트워크 | 기본 상태에서 외부 전송 0. `--explain` 사용 시에만 Gemini로 전송 + 전송 직전 경고(CLAUDE.md 8.6 문구 준용) |
| NFR-05 | 키 보관 | Gemini 키는 환경변수 또는 OS 키체인. `.keepthis/`와 로그에 절대 기록하지 않음. "암호화 보관"이라고 주장하지 않음 |
| NFR-06 | 데이터 무결성 | 어떤 실패에서도 기존 Baseline을 지우거나 덮어쓰지 않음. 교체는 임시 파일 → 원자적 rename |
| NFR-07 | 플랫폼 | Windows · macOS · Linux. **Windows를 1차 검증 환경으로** (작성자 환경) |
| NFR-08 | 텔레메트리 | 없음 |
| NFR-09 | 테스트 | core 단위 테스트 + 확장과의 계약 테스트 + 실제 개발 서버 대상 E2E (확장 MVP에서 테스트 228개가 실사용 버그 0건을 잡은 교훈 — 실브라우저 검증을 DoD에 포함) |

---

## 10. Acceptance Criteria (핵심)

### AC-CLI-01 · 자동 검사
- Baseline이 있는 route에서 에이전트가 응답을 끝내면 `check --hook`이 실행된다.
- must 위반이 있으면 에이전트가 종료하지 못하고 `reason`에 Guardrail 문장 + Before/Current 수치가 들어 있다.
- 위반이 없으면 한 줄 요약만 출력되고 에이전트는 정상 종료한다.

### AC-CLI-02 · 권한 경계 (D-11)
- 에이전트가 `.keepthis/**` 파일을 수정하려 하면 거부된다.
- 에이전트가 `keepthis accept` · `baseline` · `guardrails` · `ignore`를 실행하려 하면 거부된다.
- MCP 도구 중 활성 기준을 바꾸는 도구가 없다. `propose_guardrail_check`는 대기 영역에만 쓰고, 승인 전에는 판정에 쓰이지 않는다.
- `accept`는 TTY가 아닌 환경(에이전트 Bash 포함)에서 실행되면 확인 없이 실패한다.

### AC-CLI-03 · 루프 방지
- 같은 Guardrail로 2회 연속 차단 후 3회째는 차단하지 않고 "사람 확인 필요" 메시지를 남긴다.
- `stop_hook_active`가 true이고 상한에 도달했으면 차단하지 않는다.

### AC-CLI-04 · 측정 불가 방어
- readiness 실패 시 종료 코드 2, hook은 차단하지 않고 "판정 보류"를 출력한다.
- 이 상태에서 위반 판정이나 삭제 전제의 메시지를 만들지 않는다.

### AC-CLI-05 · 결정성
- 같은 fixture로 10회 실행하면 판정이 모두 같다.
- 판정 경로에서 외부 네트워크 호출이 0건이다.

### AC-CLI-06 · 삭제 감지
- 기존 요소를 지워서 개수 Guardrail을 맞춘 경우, 해당 Guardrail은 held여도 `removedElements`에 보고되고 hook 메시지에 포함된다.

### AC-CLI-07 · 확장과의 일치
- 공유 fixture에 대해 확장 diff와 CLI diff 결과가 같다 (계약 테스트).
- 확장에서 내보낸 v1 Baseline을 가져오면 CLI에서 check가 동작한다.

### AC-CLI-08 · 지침 미접근 (D-03)
- KeepThis는 `CLAUDE.md` · `README.md` · `design-system.md`를 읽지 않는다.
- `init`은 `.claude/settings.json`을 수정하기 전에 바뀔 내용을 보여주고 동의를 받는다.

### AC-CLI-09 · Guardrail 0개 (D-01)
- 켜진 Guardrail이 0개면 `status: "no_guardrails"`, 변화 목록만 보고하고 차단하지 않는다.
- 이 출력에 `regression` · `violation` · `unintended` 같은 판정 표현이 없다.

### AC-CLI-10 · AI는 판정하지 않는다 (D-13)
- 판정 결과(`held` / `violated`)를 만드는 코드 경로에 LLM 호출이 없다.
- AI가 번역한 검사 조건은 사람이 승인하기 전까지 `needs_manual_review`로만 남는다.
- 승인 화면은 제안된 조건을 현재 Baseline에 적용한 값을 함께 보여준다.
- AI가 생성한 설명·처방 문구는 판정 근거 수치와 시각적으로 구분해 표시한다 (기존 16장 "detected fact vs AI interpretation" 원칙).

---

## 11. Phase

| Phase | 범위 | 완료 기준 |
|---|---|---|
| **0 · 저장소와 core** | 새 저장소 생성, core 이식(출처 커밋 기록), BaselineRecord v2 · 마이그레이션, **코드 판정(D-10)**, 계약 fixture | core 테스트 통과, 확장 fixture와 diff 일치 |
| **1 · CLI 기본** | `init` · `baseline` · `check` · `accept` · `guardrails`, Playwright 캡처, 파일 저장, 종료 코드 | 데모 페이지에서 17.1 시나리오 수치가 확장과 같게 측정됨 |
| **2 · 에이전트 연동** | Stop hook, `keepthis-mcp`, deny 규칙, 재시도 상한 | AC-CLI-01~04 통과, Claude Code 실세션에서 S4 시나리오 완주 |
| **3 · 보조 기능** | `report` · `ignore` · `export/import` · `doctor` · 여러 뷰포트 · 접근성 | AC-CLI-07 통과 |
| **4 · 확장 통합** | 확장이 `@keepthis/core` 의존으로 전환, 확장에 Export/Import 버튼 | 확장 기존 테스트 전부 통과, 복사본 제거 |
| **5 · 데모와 실측** | 에이전트 버전 데모 영상, 작업 N개 실측 | 12장 지표를 **실측값**으로 기록 |
| (P2) | `--explain`, 상호작용 상태, 플러그인 배포, 다른 에이전트 | 별도 승인 |

**선행 조건**: Phase 1 전에 동적 텍스트 잡음(확장 미결 #7) 대응 방식을 정한다. 에이전트 루프에서는 거짓 위반이 불필요한 재수정으로 이어져 비용이 확장보다 크다.

---

## 12. 성공 지표 (목표치 — 실측치 아님)

| 지표 | 정의 | 초기 목표 |
|---|---|---|
| 검사 커버리지 | Baseline 있는 route에서 에이전트 턴 중 검사가 실행된 비율 | 100% |
| 자가 수정 성공률 | must 위반 차단 후 사람 개입 없이 통과까지 간 비율 | 측정 후 설정 |
| 거짓 차단 | 실제로는 의도·무관한 변화였는데 차단한 횟수 / 전체 차단 | 측정 후 설정 |
| 사람 조작 수 | 회귀 1건 해결까지 사람이 한 조작 | 확장 대비 감소 (확장 약 6~7회, 추정치) |
| 검사 지연 | hook 1회 소요 시간 | 상주 3초 · 콜드 10초 이내 |
| Baseline 무결성 | 실패 후 기존 Baseline 보존 | 100% |
| 판정 일치 | 확장 vs CLI 계약 fixture 일치율 | 100% |

**측정하지 않은 개선 수치를 문서·포트폴리오에 쓰지 않는다.**

---

## 13. 위험

| 위험 | 영향 | 대응 |
|---|---|---|
| 에이전트가 숫자를 맞추려 기능 삭제 | 원래 문제보다 나쁜 결과 | MJ-05 삭제 감지, hook 메시지에 삭제 금지 |
| 동적 텍스트 잡음 | 불필요한 재수정 루프 | Phase 1 선행 과제, 텍스트 비의존 매칭 |
| HMR 중간 상태 | 거짓 위반 | readiness + network idle + 측정 불가 시 보류 |
| Stop hook 동작 변경 | 차단 실패 · 무한 루프 | 자체 재시도 상한, 플러그인 경로는 별도 검증 후 P2 (관련 이슈 보고 있음, 미검증) |
| deny 규칙 우회 (다른 셸 명령으로 파일 수정 등) | 기준 변조 | Baseline에 무결성 해시 저장, 변조 감지 시 check가 경고하고 차단 해제 대신 "기준 변조 의심" 보고 (`OPEN`) |
| 두 저장소의 core 분기 | 판정 불일치 | 계약 테스트, Phase 4에서 단일 패키지로 통합 |
| 범위 확대 | 1인 개발 일정 초과 | P0만 먼저, P1·P2는 별도 승인 |

---

## 14. 결정 현황

### 14.1 승인됨 (`APPROVED` 2026-11-04 — 사용자: "관련 안건은 모두 승인")

| # | 안건 | 확정 내용 |
|---|---|---|
| 1 | D-10 | 관찰 Guardrail 판정은 코드 |
| 2 | D-11 | accept · baseline · guardrails · ignore는 사람 전용, 에이전트 deny |
| 3 | D-12 | 저장소 분리 + 7.2 단계적 core 공유 |
| 4 | 저장소 이름 | `keepthis-cli` |
| 6 | 스크린샷 | 커밋하지 않음 (`*.jpg` · `state/` · `reports/`는 `.gitignore`, `config.json` · `baselines/*.json`은 커밋) |
| 7 | D-04 재해석 | AI 호출 없는 자동 검사는 허용 |
| 8 | 언어 | 에이전트가 읽는 hook 메시지는 영문 + 수치, 사람이 읽는 report 산문은 한국어 |
| 9 | 자유 문장 Guardrail | 검사 조건이 없으면 "수동 확인 필요" — 단 MJ-11 번역 경로로 검사 조건을 얻을 수 있게 확장 |
| — | D-13 | AI는 판정하지 않고 번역한다 (15장) |

### 14.2 아직 남은 것 (`OPEN` — 승인으로 해소되지 않는 사실 확인·세부)

| # | 안건 | 이유 |
|---|---|---|
| 4' | `keepthis-cli` 공개 여부 | 권장안을 제시하지 않았던 항목. 공개 시 기존 저장소의 커밋 이메일 · 키 스캔 규칙 적용 |
| 5 | npm 패키지 이름 | `keepthis` 사용 가능 여부를 실제로 확인해야 함 |
| 10 | 에이전트 턴 귀속 데이터 노출 | 권장안 없음. 기존 4.1절 인과 주장 금지와의 관계 결정 필요 |
| 13장 | deny 우회 대비 무결성 해시 | 구현 방식 세부 |

---

## 15. 결정 로그 — 기획 세부조정

### 2026-11-04 · AI는 판사가 아니라 번역가 (D-13)

**요청 / 의문점**
- 사용자: "AI 에이전트나 클로드 코드에 붙여서 활용하는 식이면 AI가 활용되는 부분이 있어야 더 확장성이 클까? 아니면 정확한 코드로 계산하여 AI가 번역한 뒤 사용자가 승인하거나 수정하는 플로우가 되는 걸까"
- 배경: D-10으로 판정을 코드로 옮기면 CLI에서 AI의 자리가 사라지는 것처럼 보이고, 그게 확장성을 줄이는지에 대한 의문.

**검토한 대안**
- (가) KeepThis CLI가 자체 LLM 판정을 내장 — 기각. 에이전트 턴마다 호출되면 비용·할당량 문제가 생기고(확장 MVP에서 무료 티어 분당 20회에 실제로 막힘), AI가 AI의 작업을 판정하는 구조가 되며, 확장 MVP에서 관찰된 판정 오류(임계값 오비교, 안 움직인 요소를 밀렸다고 추론)가 사람 확인 없이 반복된다.
- (나) AI를 완전히 배제 — 기각. 자연어 Guardrail을 판정할 방법이 없어 검사 가능한 범위가 관찰 5종에 머문다.
- (다) **코드가 판정하고 AI는 양 끝에서 번역** — 채택.

**변경 방안**
- 사용자가 제시한 "코드로 정확히 계산 → AI 번역 → 사용자 승인·수정" 흐름을 채택하되, 번역을 두 방향으로 나눈다.
  - 입력 번역: 자연어 Guardrail → 검사 조건 제안 (MJ-11, AG-08). 사람이 승인해야 활성화되며, 승인 화면에 그 조건을 현재 Baseline에 적용한 값을 보여준다.
  - 출력 번역: 측정 근거 → 설명·수정. CLI에서는 연결된 에이전트가 직접 하고 재수정까지 이어진다.
- **확장성의 축을 "AI를 더 많이 쓰는 것"이 아니라 "AI가 번역해 코드가 검사할 수 있는 Guardrail 범위를 넓히는 것"으로 정의** (MJ-12). Guardrail이 한 번 검사 조건으로 번역되면 이후 모든 검사는 무료·결정적이다.
- AI 공급 방식: 확장은 Gemini를 직접 부르고(BYOK), CLI는 연결된 에이전트의 AI를 빌려 쓴다 (0.4절). KeepThis CLI에는 기본 API 키가 필요 없다.
- 반영 위치: 0.3 · 0.4절, 4장 D-13, AG-02 · AG-08, MJ-07 · MJ-11 · MJ-12, AC-CLI-02 · AC-CLI-10.

---

## 16. 참고

- 작업 근거: v2-cli-plan.md (확장 저장소 devlog, 비공개) (AI/코드 경계, 플로우, mod·지침 분석, 경쟁 지형, 리서치 출처)
- 확장 MVP 기록: PROJECT-LOG.md (확장 저장소 devlog, 비공개)
- 확장 작업 기준: 저장소 루트 `CLAUDE.md` (CLI는 이 문서에서 파생한 별도 `CLAUDE.md`를 둔다)
- Claude Code hooks: [docs.anthropic.com/en/docs/claude-code/hooks](https://docs.anthropic.com/en/docs/claude-code/hooks)
