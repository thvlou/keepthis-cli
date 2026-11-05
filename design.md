# design.md — KeepThis V3 디자인 시스템

> 출처: KeepThis Figma 디자인 파일 → 페이지 `KeepThis` → 섹션 **Final / Design system** (`11061:2683`)
> 추출일: 2026-10-29 (Figma MCP `get_design_context` · `get_variable_defs`로 읽은 값)
> 기준 프레임:
> - `V3 Design System / Expanded Documentation` (`10619:775`) — 토큰·규칙의 기준 문서
> - `V3 Foundations / Main` (`10619:638`) — 효과(Effect)와 경험 규칙 보충
> - `V3 Components / Library` (`10619:941`) — 13개 컴포넌트 패밀리
>
> 같은 섹션 안에 이전 사본(`10351:2`, `10354:2`, `10492:14`)이 함께 있다. 이 문서는 노드 ID가 더 최신인 `10619:*` 사본을 기준으로 한다.

---

## 0. 이 문서의 위치

- 이 문서는 **시각 언어(토큰·컴포넌트 형태)** 의 기준이다. 제품 동작·문구·범위의 기준은 여전히 [CLAUDE.md](CLAUDE.md)와 Notion PRD다.
- Figma와 CLAUDE.md가 충돌하면 **CLAUDE.md가 우선**한다. 확인된 충돌은 8장에 모아뒀다.
- 표기: `FACT`(Figma/코드에서 직접 확인) / `INFERENCE`(추론) / `OPEN`(결정 필요).

---

## 1. 디자인 원칙

V3는 레트로 OS(Win95 계열) 계측기 미감이다. 장식이 아니라 "이 패널은 디자인을 평가하는 도구가 아니라 변화를 측정하는 도구"라는 인상을 주기 위한 선택이다.

| 원칙 | 내용 |
|---|---|
| 한 가지 글꼴 | DungGeunMo Regular만 사용. 굵기 대신 **크기·대소문자·명도**로 위계를 만든다 (`REGULAR ONLY · NO FAKE BOLD · SCALE CREATES HIERARCHY`) |
| 기본은 각진 형태 | radius 기본 0px. 작은 유틸리티 요소만 2px까지 허용 |
| 하드 보더 | 1px 표준 / 2px 강조·포커스. 흐린 그림자 없음, 오프셋 하드 섀도만 사용 |
| 색만으로 상태 전달 금지 | 포커스·진행·성공·오류는 색과 텍스트를 함께 쓴다 |
| 40px 상호작용 | 시각 컨트롤은 20~28px까지 작아도 클릭 영역은 최소 40×40px |
| 한 화면 Primary 하나 | 한 화면에 검정 Primary 버튼은 하나만 |

### 1.1 Experience Rules (Figma 06 / EXPERIENCE RULES)

| # | 규칙 | 의미 |
|---|---|---|
| 01 | EVIDENCE FIRST | 평가보다 측정 사실을 먼저 |
| 02 | MUST FIRST | Must 위반을 우선 정렬 |
| 03 | STATE VISIBLE | 상태·범위·신뢰도를 항상 표시 |
| 04 | ACTIONABLE | Ignore · Fix · Accept로 연결 |
| 05 | SAFE BY DEFAULT | 실패 시 기존 Baseline을 보존 |

Foundations 프레임의 보충 규칙: **NO DESTRUCTIVE SURPRISE**(Baseline 교체·삭제는 확인 대화상자를 거치고 취소 시 기존 상태 보존), **DATA BEFORE OPINION**(비교 화면은 route·viewport·page state와 객관적 diff를 먼저 보여줌).

---

## 2. 컬러

Semantic token이 primitive token을 alias한다. 아래 semantic 값은 Figma Variables에서 직접 읽은 값이다 (`FACT`).

### 2.1 Semantic tokens (코드에서 쓰는 이름)

| Figma variable | 값 | 용도 |
|---|---|---|
| `--kt-v3-text-primary` | `#000000` | 본문 텍스트, Primary 버튼 배경, 브랜드 바 |
| `--kt-v3-text-muted` | `#666666` | 보조 텍스트, kicker, 메타 (WCAG AA) |
| `--kt-v3-bg-surface` | `#FFFFFF` | 캔버스·카드·입력 배경 |
| `--kt-v3-bg-control` | `#C0C0C0` | 아이콘 버튼 면, select 화살표, 로딩 상태 패널 |
| `--kt-v3-bg-control-top` | `#ECECEC` | 비활성 컨트롤 배경, 버튼 그라디언트 상단 |
| `--kt-v3-border-ink` | `#000000` | 카드·버튼·다이얼로그 외곽선 |
| `--kt-v3-border-strong` | `#808080` | 입력 필드·체크박스 외곽선, 하드 섀도 색 |
| `--kt-v3-border-subtle` | `#D4D0C8` | 구분선, 비활성 보더, 버튼 그라디언트 하단 |
| `--kt-v3-state-focus` | `#FFFFCC` | 포커스·선택·근거 강조 |
| `--kt-v3-status-success` | `#00AA00` | 해결 완료·진행 완료 |

### 2.2 Primitive 팔레트

| Primitive | 값 | 매핑 |
|---|---|---|
| INK | `#000000` | text/primary · border/ink |
| SURFACE | `#FFFFFF` | background/canvas · surface |
| FOCUS | `#FFFFCC` | state/focus |
| SYSTEM GRAY | `#C0C0C0` | background/control |
| BUTTON TOP | `#ECECEC` | background/control-top |
| SHADOW | `#808080` | shadow/default · border/strong |
| BORDER | `#D4D0C8` | border/subtle |
| MUTED | `#666666` | text/muted |
| SUCCESS | `#00AA00` | status/success |

### 2.3 사용 규칙

- **FOCUS(노랑)는 선택·근거 강조에만** 쓴다. 장식 배경으로 쓰지 않는다.
- **SUCCESS(초록)는 해결 완료에만** 쓴다. "이슈 없음"을 칭찬하는 의미로 쓰지 않는다.
- 오류 전용 빨강은 없다. 오류는 검정(`text-primary`) 레일 + 텍스트(`FAILED`, `ERROR / RETRY`)로 표현한다 (`FACT`: Toast Error, Status Panel Error 변형).

---

## 3. 타이포그래피

- 글꼴: **DungGeunMo Regular** 단일 (비트맵 서체). 굵기 변형 없음.
- 비트맵 서체라 설계된 px 크기에서만 선명하다. rem 스케일링을 쓰지 않는다.

| 스타일 | 크기 / 행간 | 예시 |
|---|---|---|
| Display | 48 / 56 | Protect what matters |
| Heading | 24 / 32 | Changes need attention |
| Title | 18 / 24 | Review baseline |
| Label | 14 / auto | CHECK CHANGES |
| Body | 12 / 18 | 의도와 충돌할 가능성을 확인합니다. |
| Caption | 10 / auto | SINCE BASELINE · VIEWPORT MATCH |

컴포넌트 내부에서는 위 스케일보다 작은 크기가 실제로 쓰인다 (`FACT`, Component Library 기준):

| 크기 / 행간 | 쓰이는 곳 |
|---|---|
| 15 / 21 | Status Panel 제목 |
| 13 / 18 | Issue Card·Guardrail 제목 |
| 11 / 15 | 필드 라벨, 체크박스 라벨, 다이얼로그 타이틀 바, Toast 메시지 |
| 10 / 14 | 보조 메시지, 로그 라인, 우선순위 배지 |
| 9 / 13 | kicker, 메타 라벨(GUARDRAIL · EVIDENCE · CONFIDENCE) |

대소문자 규칙: kicker·상태·버튼 라벨은 UPPERCASE (`KEEPTHIS / STATUS`, `[ FIX ]`), 사용자 데이터·설명문은 원문 대소문자.

---

## 4. 간격 · 형태 · 효과

### 4.1 Spacing (4px 리듬)

`2 · 4 · 8 · 12 · 16 · 24 · 32` px

Figma variable로 바인딩된 것: `--kt-v3-spacing-8`, `--kt-v3-spacing-12`, `--kt-v3-spacing-16` (`FACT`).

### 4.2 Geometry

| 항목 | 값 |
|---|---|
| Radius | 0px 기본 / 2px 유틸리티 |
| Stroke | 1px 표준 / 2px 포커스·강조 |
| Control | 시각 면 28px / 터치 타깃 40px |

### 4.3 Effects

| 이름 | 정의 | 쓰이는 곳 |
|---|---|---|
| Raised | 1px `#000` 보더 + `2px 2px 0 #808080` 하드 섀도 | Button 기본 상태 |
| Pressed | 드롭 섀도 제거 + `inset 1px 1px 0 #808080` | Button·Icon Button 눌림 |
| Inset | 1px `#808080` 보더 + `inset -1px -1px 0 #FFF, inset 1px 1px 0 #808080` | 오목한 입력 면 |
| Dialog | 2px `#000` 보더 + `5px 5px 0 #000` 하드 섀도 | Confirmation Dialog |
| Toast | 1px `#000` 보더 + `3px 3px 0 #808080` 하드 섀도 | Toast |
| Button face gradient | `linear-gradient(to bottom, #ECECEC 50%, #D4D0C8 150%)` | Secondary 버튼 면 |

블러가 있는 그림자는 쓰지 않는다.

---

## 5. 레이아웃 — Side Panel Grid

| 항목 | 값 |
|---|---|
| 셸 폭 | 400px (Chrome Side Panel 기준) |
| 좌우 패딩 | 24px |
| 콘텐츠 폭 | 352px |
| 헤더 | 368×52 (상단 16px 여백) |
| 그리드 | 4열 (시각 정렬 보조용) |

규칙:
1. 모든 화면은 400px Side Panel 기준으로 그린다
2. 좌우 24px, 실 콘텐츠 352px
3. 관련 요소는 Auto Layout으로 묶는다
4. 40px 터치 타깃, 28px 시각 컨트롤
5. 한 화면의 Primary Action은 하나

---

## 6. 컴포넌트 (13 Families)

구현 계약: **Auto Layout · Variable binding · Named states · External size fixed**. 외부 크기는 고정하고 내부 슬롯만 리플로우한다.

### 6.1 Button
- 높이 40px 고정, 라벨 가운데 정렬, 라벨 12/17.
- Style: `Primary` | `Secondary` / State: `Default` | `Pressed` | `Disabled`

| 변형 | 배경 | 보더 | 라벨 | 효과 |
|---|---|---|---|---|
| Primary · Default | `text-primary` | `border-ink` | `bg-surface` | Raised |
| Secondary · Default | Button face gradient | `border-ink` | `text-primary` | Raised |
| * · Pressed | 동일 | `border-ink` | 동일 | Pressed (섀도 없음) |
| * · Disabled | `bg-control-top` | `border-subtle` | `text-muted` | 없음 |

라벨 표기는 대괄호 형식을 쓴다: `[ FIX ]`, `[ IGNORE ]`, `[ CANCEL ]`.

### 6.2 Icon Button
- 히트 영역 40×40, 가운데 시각 면 20×20 (1px `border-ink`).
- State: `Default`(`bg-control`) · `Hover`(`state-focus`) · `Pressed`(`bg-control` + inset) · `Disabled`(`bg-control-top` + `border-subtle`, 글리프 `text-muted`).
- 용도: 메뉴(`···`) · 추가(`＋`) · 접기 · 닫기(`×`). 시각 면이 작아도 상호작용 영역은 줄이지 않는다.

### 6.3 Text Field
- 폭 320px, 입력 높이 32px, 라벨–입력 간격 8px, 좌우 패딩 10px. 라벨 11/15, 값 12/17 (넘치면 말줄임).
- State: `Default`(1px `border-strong`, 흰 배경) · `Focus`(`state-focus` 배경 + 2px 보더) · `Error`(2px `border-ink`) · `Disabled`(`bg-control-top` + `border-subtle`, 텍스트 `text-muted`).
- 규칙: **FOCUS = 노란 배경 + 2px 보더**.

### 6.4 Select
- Text Field와 같은 치수(320×32). 오른쪽에 26×28 화살표 슬롯(`bg-control`, `▼` 9px)을 입력 높이 **안에** 둔다. 별도 캡슐을 만들지 않는다.
- State: `Default` · `Focus`(`state-focus` + 2px `border-ink`) · `Disabled`.

### 6.5 Checkbox
- 행 높이 40px, 폭 320px. 시각 컨트롤 22×22 (2px `border-strong`), 컨트롤–라벨 간격 12px, 라벨 11/15.
- 체크 표시는 `×` 글리프(18px).
- State: `Unchecked` · `Checked` · `Disabled`.
- **라벨을 포함한 행 전체가 클릭 영역**이다.

### 6.6 Panel Header
- 368×52 고정, 1px `border-ink`.
- 구성: 브랜드 바(높이 24, 검정 배경, `— KeepThis` 11px 흰색) + 컨텍스트 행(높이 28, routeKey 10px `text-muted` + 메뉴 버튼 24×20) + 40×40 메뉴 히트 영역.
- 모든 플로우 화면에서 로고·routeKey·설정 진입점을 같은 위치에 유지한다.

### 6.7 Status Panel
- 352×112 고정, 세로 스택(간격 8px), 패딩 14/16.
- 구성: kicker 9/13 `text-muted` → 제목 15/21 → 메시지 10/14.

| State | 배경 | 보더 | kicker |
|---|---|---|---|
| Ready | `state-focus` | 2px `border-ink` | `KEEPTHIS / STATUS` |
| Loading | `bg-control` | 1px `border-ink` | `KEEPTHIS / STATUS` |
| Error | `bg-surface` | 1px `border-ink` | `ERROR / RETRY` |

### 6.8 Accessibility Accordion
- 폭 352px. Collapsed 높이 44 / Expanded 176.
- 헤더 트리거: `state-focus` 배경, 좌우 14px, `ACCESSIBILITY · 2 NEW` 11px + `+`/`−` 14px.
- 펼친 본문: 1px `border-subtle` 구분선 → 항목 제목 11px(`NEW · button-name`, `STILL · color-contrast`) + 설명 10px `text-muted`, 간격 6px.

### 6.9 Guardrail Item
- 352×180, 1px `border-ink`, 왼쪽 8px `state-focus` 포커스 스트라이프. 패딩 12/16/17/20, 슬롯 간격 12px.
- 헤더: 체크박스 22×22 + 제목 13/18 (flex) + 우선순위 셀렉트 104×30 (`MUST ▼`, `bg-control`).
- 1px `border-subtle` 구분선.
- 본문(왼쪽 36px 들여쓰기): 설명 11/15 `text-muted` → Evidence 행(`EVIDENCE` 라벨 76×24 `state-focus` + 값 9px 말줄임).
- 제목과 evidence 값은 늘어나고 우선순위 슬롯은 고정.

### 6.10 Issue Card
- 352×320, 2px `border-ink`.
- 타이틀 밴드: 높이 52, `state-focus`, 1px `border-ink`, 제목 13/18 UPPERCASE + 우선순위 배지 72×28 (검정 배경, `MUST` 10px 흰색).
- 카드 본문(패딩 6/14/10, 간격 16):
  - Details: `GUARDRAIL` / `EVIDENCE` 라벨 열 68px(9px `text-muted`) + 값(11px / 10px), 그 아래 `CONFIDENCE · HIGH` 9px
  - 1px `border-subtle` 구분선 → 액션 행(높이 40)
  - 메타: `ISSUE 01 / 03` 9px `text-muted`
- 액션 버튼: Ignore(Secondary, 98px) · Fix(Primary, 82px). Figma에는 Accept(114px)도 카드 안에 있으나 **CLAUDE.md D-02와 충돌**한다 — 8장 참고.

### 6.11 Progress Log
- 352×286, 검정 배경 터미널 형태, 패딩 12/14, 간격 16.
- 구성: 제목 `CHECKING_CHANGES.LOG` 11px 흰색 → 진행 트랙(높이 16, `text-muted` 트랙 + `status-success` 바) → 로그 라인(10/14) → 우측 정렬 퍼센트.
- 로그 라인: 완료 `[OK] …` = `status-success`, 진행 중 `>> …` / 대기 `[  ] …` = 흰색.
- 단계 이름을 숨기지 않아 사용자가 멈춘 지점을 이해할 수 있게 한다.

### 6.12 Confirmation Dialog
- 352×260, 2px `border-ink`, Dialog 하드 섀도(`5px 5px 0 #000`). 뒤에 백드롭.
- 타이틀 바: 높이 30, 검정, 제목 11px 흰색 UPPERCASE + `×` 14px. 닫기 히트 영역 40×40.
- 본문(패딩 28/20/22, 간격 12): 질문 12/17 → 경고 박스(높이 36, `state-focus`, 1px `border-strong`, 10px) → 우측 정렬 액션(간격 16): Cancel(Secondary 116px) · Replace(Primary 158px).
- 파괴적 동작(Baseline 교체·삭제) 확인 전용.

### 6.13 Toast
- 352×76, 1px `border-ink`, Toast 하드 섀도(`3px 3px 0 #808080`).
- 왼쪽 상태 레일 74px: Success = `status-success` + `SAVED`, Error = `text-primary` + `FAILED` (10px 흰색).
- 메시지 11/15 (flex), 오른쪽 위 `×` 13px 닫기.
- Toast는 완료 확인용이며 **오류 복구 버튼을 대신하지 않는다**. 복구 행동은 Status Panel / Error 상태 화면에 둔다.

---

## 7. 코드 매핑 (현재 구현)

`src/sidepanel/theme.css`는 이미 이 시스템의 토큰을 `--kt-*` 접두어로 갖고 있다 (`FACT`). Figma 변수와의 대응:

| Figma | 코드 (`theme.css`) |
|---|---|
| `--kt-v3-text-primary` | `--kt-text-primary` |
| `--kt-v3-text-muted` | `--kt-text-muted` |
| `--kt-v3-bg-surface` | `--kt-bg-surface` |
| `--kt-v3-bg-control` | `--kt-bg-control` |
| `--kt-v3-border-ink` | `--kt-border-ink` |
| `--kt-v3-border-strong` | `--kt-border-strong` |
| `--kt-v3-state-focus` | `--kt-state-focus` |
| `--kt-v3-status-success` | `--kt-status-success` |
| `--kt-v3-bg-control-top` | `--kt-control-face-top` |
| `--kt-v3-border-subtle` | `--kt-control-face-bottom` (같은 `#D4D0C8`, 이름은 그라디언트 용도로 붙음) |

코드 쪽 의도적 차이 (`FACT`, `theme.css` 주석 기준):
- 타입 스케일: 한국어 문장은 9~11px 비트맵에서 뭉개지므로 코드는 본문 13/20, 값 12/18, 주석 11/17로 한 단계씩 키웠다. 9px은 **대문자 라틴 라벨 전용**이다.
- 폰트 fallback: `"DungGeunMo", "Apple SD Gothic Neo", "Malgun Gothic", monospace`. 폰트 파일은 `/fonts/DungGeunMo.ttf`.

새 컴포넌트를 만들 때는 hex를 직접 쓰지 말고 위 `--kt-*` 변수를 쓴다.

---

## 8. Figma ↔ CLAUDE.md 충돌과 미결 항목

| # | 항목 | Figma | 기준 (CLAUDE.md) | 처리 |
|---|---|---|---|---|
| 1 | Issue Card 안의 `[ ACCEPT ]` | 카드 액션 행에 Ignore · Fix · Accept 3개 | D-02 · AC-05: Accept는 **결과 footer에만**, 카드에는 Ignore · Fix만 | CLAUDE.md를 따른다. 카드에는 Accept를 넣지 않는다 |
| 2 | 샘플 문구 언어 | 다이얼로그·상태 패널 등 예시 문구가 한국어 | D-05 · AC-08: UI 노출 문구는 영어 | 시각 스펙만 가져오고 문구는 `src/sidepanel/copy.ts` 기준 |
| 3 | Accept 다이얼로그 본문 | "현재 화면을 새 Baseline으로 교체할까요? 기존 Baseline은 되돌릴 수 없습니다." | D-02: 페이지 **전체**가 새 Baseline이 되고 선택한 이슈 외 다른 변화도 포함된다는 의미가 있어야 함 | 레이아웃은 Figma, 본문 의미는 CLAUDE.md |
| 4 | Guardrail Item 안내 | "추천 Guardrail은 최대 3개, 체크·문구·우선순위 수정 가능" | D-08: 후보는 코드가 관찰해 제시, 상위 2개만 기본 체크 | 컴포넌트 형태만 사용, 선택 규칙은 D-08 |
| 5 | Foundations/Main 색 표기 | `V3 Foundations / Main`은 SYSTEM GRAY=`#D4D0C8`(background/control), LIGHT BORDER=`#C0C0C0`(border/subtle)로 표기 | Figma Variables와 Expanded 문서는 반대(`bg-control`=`#C0C0C0`, `border-subtle`=`#D4D0C8`) | **Variables 값을 기준**으로 한다. Foundations/Main 프레임의 라벨이 뒤바뀐 것으로 보인다 (`INFERENCE`) |
| 6 | 토큰 수 | 문서 표기 "50 tokens"(Expanded) / "49 variables"(Foundations) | — | 이번 추출에서 확인한 변수는 semantic 10개 + spacing 3개. 나머지 목록은 확인하지 않았다 (`OPEN`) |
