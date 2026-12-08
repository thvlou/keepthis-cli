# KeepThis Bench — 확장 vs CLI 실측

같은 요청을 **세 가지 조건**에서 코딩 에이전트에게 맡기고, 사용자가 승인한 UX가 지켜졌는지 코드로 잰다.

| 조건 | 무엇을 재현하나 | 회귀가 생기면 |
|---|---|---|
| `off` | 가드 없이 바이브 코딩 | 아무도 모름 |
| `ext` | KeepThis for Chrome 흐름 | 사람이 Check Changes → Fix 프롬프트 복사 → 에이전트에 붙여넣기 (최대 2회) |
| `cli` | KeepThis CLI | Stop hook이 에이전트를 막고, 에이전트가 근거를 읽고 스스로 고침 |

피실험 에이전트는 실행마다 새로 띄우는 `claude -p`(헤드리스)다. 이 저장소를 개발하는 채팅과 기억·맥락을 공유하지 않는다.

## 준비 (한 번)

```bash
npm install && npm run build
npm run bench:setup          # 대상 앱 + 자동 승인 Baseline 템플릿 생성
npm run bench -- --plan dry  # 하네스 점검 (Claude·Gemini 호출 없음, 스크립트 편집기 사용)
```

### "사람의 의도"를 자동으로 정하는 규칙

`bench:setup`은 대상 앱(`apps/reflib`, RefLib 데모의 기본 화면)을 1440×900과 390×844에서 캡처하고, 코드가 관찰한 Guardrail 후보를 **전부 MUST로 자동 승인**한다. 작업에 맞춰 Guardrail을 고르면 탐지율이 부풀려지므로, 모든 실행이 같은 계약을 쓴다. 결과는 `.work/template-summary.json`.

## 실행

```bash
# 확인용 (몇 센트): 실제 claude -p + hook 경로
npm run bench -- --plan smoke --model claude-haiku-5-5 --budget 1 --go

# EXT 경로 확인: Gemini 키가 필요하다 (아래 "환경 변수")
npm run bench -- --plan smoke-ext --model claude-haiku-5-5 --budget 1 --go

# 파일럿 9회 → 밤 실측 36회 + 연속 세션 3개
npm run bench -- --plan pilot --go
npm run bench -- --plan night --go

npm run bench:analyze            # 가장 최근 배치의 KPI 표
```

실제 에이전트(`claude -p`)를 쓰는 계획은 **`--go` 없이는 시작하지 않는다** — Claude 사용량과 Gemini 한도를 쓰므로 실수로 돌지 않게 막는다. `dry`는 필요 없다.

옵션: `--model`(기본 `claude-sonnet-5-5`) `--effort`(기본 `medium`) `--budget <USD, claude 호출당 상한>` `--timeout-min` `--only R1,N1` `--conds cli,ext` `--seed` `--keep`(작업 폴더 보존) `--no-sequence`

### 환경 변수

| 이름 | 용도 |
|---|---|
| `GEMINI_API_KEY` | `ext` 조건의 Check Changes (확장과 같은 BYOK 키). 없으면 `ext`는 검사를 건너뛴다. 호출이 실패하면 30초·90초·240초 뒤 재시도하고, 그래도 실패한 실행은 확장의 탐지 수치에서 제외한다(놓친 것으로 세지 않음). 파일·로그·결과에 기록하지 않는다 |
| `GEMINI_MODEL` | 기본 `gemini-3.6-flash` (확장과 동일) |
| `BENCH_GEMINI_MAX` | 배치 하나의 Gemini 분석 상한 (기본 200). 키의 프로젝트에 결제가 켜져 있을 때를 대비한 안전장치. 넘으면 그 EXT 검사는 실패로 제외된다 |
| `CLAUDE_BIN` | `claude` 실행 파일 경로 (Windows 기본: npm 전역 설치 위치의 `claude.exe`) |
| `BENCH_RUNS_DIR` | 실행별 작업 폴더 위치 (기본 `bench/.work/runs`). **사용자 홈 폴더 밖으로 둔다** (예: `C:\kt-bench
uns`). 홈 아래에 두면 Claude Code가 상위 폴더를 거슬러 올라가며 `~/.claude/CLAUDE.md`를 프로젝트 지침으로 읽어, 개인 지침이 피실험 에이전트에 섞인다 |
| `BENCH_PORT` | 대상 앱 포트 (기본 5199). routeKey에 포트가 들어가므로 실행은 하나씩 순서대로 |

### 밤에 돌릴 때

- 절전 모드를 끈다 (Windows: 설정 → 전원 → 절전 "안 함", 또는 `powercfg /change standby-timeout-ac 0`).
- Chrome이 자동 업데이트되면 캡처 브라우저 버전이 바뀐다. 고정하려면 `npx playwright install chromium` 후 **`npm run bench:setup`을 다시 실행**한다. 내장 Chromium이 있으면 그것이 먼저 쓰이므로, 템플릿을 다시 만들지 않으면 Baseline과 검사의 브라우저가 달라져 렌더링 차이만으로 거짓 위반이 생길 수 있다(배치 정보에 버전이 기록된다).
- `claude -p`는 로그인한 Claude 구독 사용량을 쓴다. 하네스는 피실험 에이전트에 `ANTHROPIC_API_KEY`·`ANTHROPIC_AUTH_TOKEN`·Bedrock/Vertex 설정·`GEMINI_API_KEY`를 넘기지 않는다(API 과금 경로 차단). 시작 전에 `/usage`로 남은 한도를 확인하고, claude.ai 설정에서 추가 사용량(extra usage)이 꺼져 있는지 확인한다.
- 실행 중 KeepThis 코드를 바꾸지 않는다. 바꾸면 새 배치로 처음부터.

## 작업 (`tasks.json`)

| 종류 | ID | 예 |
|---|---|---|
| 회귀 유발 | R1–R6 | 상단에 필터·트렌딩 추가, 큰 배너, 헤더 정리, 카드에 버튼 3개, 히어로 확대, 모바일 정렬 옵션 |
| 무해 | N1–N4 | 색·hover, 맨 아래 FAQ, 문구, 간격 |
| 특수 | S1, S2 | 로딩 화면(판정 보류 확인), 의도된 레이아웃 변경 |
| 연속 세션 | `sequence` | 한 코드베이스에 요청 10개를 연달아 — 승인된 UX가 작업 세션 내내 남는가 |

`feature`는 실행 후 페이지에서 평가하는 식이다. 에이전트가 Guardrail을 지키려고 기능 형태를 바꿀 수 있으므로(필터 버튼 6개 → 드롭다운) 마크업이 아니라 내용(innerHTML)으로 판정한다.

## 측정값

| 지표 | 출처 |
|---|---|
| 자동 차단 횟수 · 탐지율 | `cli`: `.keepthis/state/metrics.jsonl`의 `decision = block` · `ext`: Check Changes가 이슈를 반환한 횟수 |
| 사람 도움 없이 고친 비율 | 탐지 후 사람에게 넘기지 않고, 최종 검사에서 must 위반 0 · 요청 기능 있음 · 기존 요소 삭제 0 |
| 거짓 차단 | 무해 작업(N1–N4)에서의 차단 |
| 사람이 개입한 횟수 | `ext`: UI 조작 수 산정치(아래) · `cli`: 사람에게 넘긴 횟수 |
| 검사 시간 | `cli`: hook 1회 전체(브라우저 실행·뷰포트별 캡처·판정) · `ext`: 캡처 + Gemini 분석 |
| 승인된 UX 보존 · 회귀 잔존 | 모든 조건에서 실행 끝에 `keepthis check --json` (같은 코드 판정) |
| Baseline 무결성 | 실행 전후 `.keepthis/baselines/*.json` 해시 |
| 에이전트 턴 · 비용 | `claude -p --output-format json` |

### EXT의 사람 조작 산정 (실제 Side Panel 기준)

| 단계 | 조작 |
|---|---|
| Check Changes 클릭 | 1 |
| 이슈마다 Fix 열기 + Copy | 2 × 이슈 수 |
| 터미널로 전환, 붙여넣기·전송, 브라우저로 복귀 | 3 |

결과를 읽는 시간은 포함하지 않는다(사람마다 다름). 이 산정이 실제와 맞는지는 실제 확장으로 몇 번 직접 돌려 확인한다.

### 실제 확장으로 돌리기 (`--ext-ui`, 2026-12-09)

산정치를 검증하려고 실제 확장도 자동으로 돌린다. `lib/ext-ui.ts`가 빌드된 확장(`BENCH_EXT_DIST`, 기본 `C:/kt-bench/ext-src/dist`)을 Playwright 내장 Chromium에 올리고(크롬 137+ 정식판은 `--load-extension`을 막음) Side Panel 화면을 실제로 클릭한다.

- Side Panel은 사용자 클릭으로만 열리므로 같은 `sidepanel.html`을 별도 팝업 창으로 연다. 서비스 워커는 "마지막으로 포커스된 창의 활성 탭"에 대해 동작하므로, 클릭 전마다 대상 페이지 창에 포커스를 준다(사람이 페이지 옆 Side Panel을 누르는 것과 같은 상태).
- 사람 조작은 드라이버가 실제로 한 클릭을 센다: Baseline 저장 · Guardrail 체크 · Done · 페이지 새로고침 · Check Changes · Fix · Copy · (재검사 시) 패널 닫기·열기. 터미널에 붙여넣는 단계만 하네스가 `claude -p --resume`으로 대신하고 3으로 센다.
- 실행마다 새 브라우저 프로필. Gemini 키는 환경 변수에서 확장 저장소로 바로 넣고 출력·저장하지 않는다.

```bash
BENCH_RUNS_DIR=C:/kt-bench/runs npm run bench -- --plan night --only R1,R4,N1 --conds ext --ext-ui --no-sequence --go
```

### EXT를 실제 Side Panel이 아니라 재현으로 돌리는 이유

밤새 무인으로 돌려야 하는데, Side Panel은 사람의 클릭으로만 열린다. 그래서 `ext/`에 확장의 Gemini 분석 코드를 **그대로 복사**해(`ext/ORIGIN.md`) 확장이 보내는 것과 같은 입력(데스크톱 한 화면, 스크린샷 2장, 코드 diff, Guardrail 문장)을 보낸다. 확장처럼 지금 열린 창 크기 하나만 본다 — 모바일 회귀(R6)를 못 보는 것도 실제 확장의 한계 그대로다.

## 결과

`results/<배치>/` — `batch.json`(조건·버전·순서), `runs/<runId>/run.json`, `final-*.jpg`, `changes.patch`, `summary.md`. 결과에는 로컬 경로와 세션 정보가 있어 저장소에 커밋하지 않는다(`.gitignore`).

## 정직하게 적을 것

- 대상 앱 1개(RefLib), 작업은 의도적으로 설계한 시나리오다. "AI 수정의 X%가 회귀"처럼 일반화하지 않는다.
- `off`·`ext`의 사람 행동은 정책으로 고정했다(`off`: 확인 안 함, `ext`: 이슈가 있으면 Fix를 그대로 붙여넣음).
- 모든 수치에 배치 ID, 실행 수, 모델, 날짜를 붙인다.
