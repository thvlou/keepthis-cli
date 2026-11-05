# CLAUDE.md — KeepThis CLI

> 이 저장소에서 작업할 때의 기준. 요구사항의 기준은 [PRD.md](PRD.md)다. 이 문서와 PRD가 충돌하면 PRD를 확인하고 사용자에게 보고한다.
> Chrome 확장은 별도 저장소(KeepThis)에 그대로 유지된다. 이 저장소에서 확장 코드를 수정하지 않는다.

## 0. 브랜드 (변경 금지)

| 항목 | 값 |
|---|---|
| 제품명 | `KeepThis` (붙여 쓰기, K·T 대문자) |
| 태그라인 | `Edit with AI. Keep the UX you intended.` |
| 카테고리 설명 | `A UX regression guard for AI-powered UI changes.` |

## 1. 책임 분리 (절대 위반 금지 — D-10 · D-11 · D-13)

```
측정 + 판정 = 코드      번역 = AI (연결된 에이전트)      결정 = 사람
```

- 판정(`held` / `violated`)을 만드는 경로에 LLM 호출을 넣지 않는다 (AC-CLI-10).
- AI가 번역한 검사 조건은 사람이 `keepthis guardrails review`로 승인하기 전까지 판정에 쓰지 않는다.
- 에이전트가 Baseline·Guardrail을 바꾸거나 승인할 수 있는 경로를 만들지 않는다. MCP에 쓰기 도구를 추가하지 않는다 (`propose_guardrail_check`는 대기열에만 쓴다).
- 사람 전용 명령(`init` · `baseline` · `accept` · `guardrails` 편집 · `ignore`)은 대화형 터미널이 아니면 거부한다. `--yes` 같은 우회 플래그를 이 명령들에 추가하지 않는다 (`init --yes`는 Claude Code 설정 적용 동의만 대신한다).

## 2. 정의는 한 곳에만

- "컨트롤", "콘텐츠", "첫 화면"의 정의는 `packages/core/src/diff/element-predicates.ts` 하나다. 관찰 후보·diff·판정이 모두 이 파일을 쓴다.
- 확장에서 가져온 파일은 [packages/core/ORIGIN.md](packages/core/ORIGIN.md)의 "변경" 목록 외에는 수정하지 않는다. 수정해야 하면 ORIGIN.md에 이유와 함께 기록한다.
- 페이지에 주입되는 함수(`extractSnapshot`, `runAccessibilityCheck`)는 바깥 스코프를 참조하지 않는다. 주입은 `capture.ts`의 `inPage()`로만 한다.

## 3. 실패 방어

- 측정할 수 없으면 판정하지 않는다 (로딩 중 · 노드 수 급감 · 뷰포트 불일치 → 종료 코드 2, hook은 차단하지 않음).
- 어떤 실패에서도 기존 Baseline을 지우거나 덮어쓰지 않는다. 쓰기는 `Store.writeAtomic`, 교체는 `Store.writeBaseline`만 쓴다.
- hook 모드는 절대 예외로 끝나지 않는다. 실패는 `systemMessage`로 알리고 에이전트를 멈추지 않는다.
- 같은 위반으로 연속 차단은 `retryCap`(기본 2)까지만.

## 4. 문구

- 에이전트가 읽는 출력(hook reason, MCP): 영어 + 측정 수치.
- 사람이 읽는 출력: 라벨은 영어 대문자, 설명 문장은 한국어 (확장의 층위 규칙과 동일).
- 금지: 디자인 품질 평가, 점수, 프롬프트 인과 주장("Claude's edit broke …"). Guardrail이 0개면 regression · violation 같은 판정 표현을 쓰지 않는다.

## 5. 검증

- `npm run typecheck` · `npm test` · `npm run build` · `npm run e2e`를 모두 통과해야 완료로 본다.
- `npm run e2e`는 실제 브라우저로 데모 페이지를 연다. 확장 MVP에서 단위 테스트 228개가 실사용 버그를 하나도 잡지 못했다 — 브라우저 검증을 생략하지 않는다.
- 실제로 실행하지 않은 검증을 통과했다고 말하지 않는다. 측정하지 않은 개선 수치를 쓰지 않는다.

## 6. 공개 저장소 주의

- 커밋 이메일은 noreply 주소를 쓴다.
- push 전에 staged diff에서 API 키(`AIza…` 등)와 개인 이메일을 검사한다. 사용자 확인 없이 push하지 않는다.
- 개인 작업 기록(devlog 등)은 이 저장소에 커밋하지 않는다.
