# @keepthis/core — 출처와 변경 기록

PRD 7.2절 단계 1: 확장 저장소의 측정 엔진을 특정 커밋에서 가져왔다. Phase 4에서 확장이 이 패키지를 의존성으로 쓰도록 전환하면 확장 쪽 복사본이 사라진다. 그 전까지 두 곳의 정의가 갈라지지 않도록, 아래 "변경" 목록에 없는 파일은 수정하지 않는다.

## 출처

| 항목 | 값 |
|---|---|
| 저장소 | KeepThis (Chrome 확장) |
| 커밋 | `092328a` (main) — `fb2b97e`와 `src/diff` · `src/shared` · `src/content` 내용 동일 |
| 가져온 날짜 | 2026-11-05 |

## 그대로 가져온 파일

- `src/diff/*` — 단, 아래 "변경"의 2개 파일 제외
- `src/content/extract-snapshot.ts`, `readiness.ts`, `run-accessibility-check.ts` (+ 테스트)
- `src/shared/route-key.ts` (+ 테스트)
- `src/copy/accessibility-rule-copy.ts` — 확장의 `src/sidepanel/components/`에서 이동, import 경로만 수정

확장에서 가져온 테스트 127개가 이 패키지에서 그대로 통과한다.

## 변경 (v2)

| 파일 | 변경 | 이유 |
|---|---|---|
| `src/shared/types.ts` | `Guardrail.check?`, `Guardrail.viewports?`, `GuardrailCheck` 추가 | D-10 코드 판정 |
| `src/diff/compute-diff.ts` | `hierarchySignature()` 추출·export (동작 동일) | 판정과 diff가 같은 정의를 쓰도록 |
| `src/diff/observe-baseline.ts` | 각 후보에 `check` 부착, `maxCandidates` 옵션 | 관찰 후보 = 검사 조건 |

## 새 파일 (v2)

| 파일 | 내용 |
|---|---|
| `src/judge/judge-guardrails.ts` | 코드 판정 (AI 호출 없음), `previewCheck` |
| `src/judge/evaluate.ts` | 뷰포트별 결과 조립, 판정 보류 규칙 |
| `src/baseline/record.ts` | BaselineRecord v2 스키마 검증, 확장 v1 → v2 변환 |

## 확장과 판정이 다른 지점 (의도된 차이)

- **콘텐츠 개수**: 확장의 diff는 첫 화면의 모든 콘텐츠를 센다(`visible_count`). CLI 판정은 *승인된* 콘텐츠 중 첫 화면에 남은 개수를 센다. 데모에서 트렌딩 카드 3개가 밀려난 레퍼런스 카드 자리를 채워 전체 개수가 9 → 9로 유지됐고, 그 결과 실제 회귀를 놓쳤기 때문이다. diff의 `visible_count`는 측정 사실로 그대로 보고된다.
- **섹션 순서**: diff는 시퀀스가 조금이라도 바뀌면 `order` 변경으로 기록한다. 판정은 기존 섹션의 상대 순서만 본다(새 섹션 추가는 허용).

Phase 4에서 확장이 이 패키지를 쓰게 되면 두 판정 기준을 확장에도 같은 방식으로 적용할지 결정해야 한다.
