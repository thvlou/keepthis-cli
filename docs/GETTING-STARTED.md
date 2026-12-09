# KeepThis CLI 시작하기

내 프로젝트에 KeepThis CLI를 붙여서, Claude Code가 화면을 고칠 때마다 승인한 UX가 지켜졌는지 자동으로 확인하게 만드는 안내서입니다. 처음부터 끝까지 따라 하면 15분 정도 걸립니다.

> 설치를 Claude Code에게 맡기고 싶다면 [AGENT-INSTALL.md](AGENT-INSTALL.md)의 프롬프트를 복사해 붙여 넣으세요. 사람만 할 수 있는 단계(연결 승인, Baseline 승인)는 그 경우에도 직접 하게 됩니다.

---

## 0. 준비물

| 항목 | 확인 방법 | 비고 |
|---|---|---|
| Node.js 20 이상 | `node -v` | |
| Git | `git --version` | |
| Claude Code | `claude --version` | hook과 MCP가 붙는 대상 |
| 로컬 개발 서버로 띄우는 웹 프로젝트 | 브라우저에서 `http://localhost:...`로 열림 | `localhost`, `127.0.0.1`의 http 페이지만 측정합니다 |
| 브라우저 | 3단계에서 자동 확인 | Playwright Chromium, 없으면 설치된 Chrome이나 Edge를 씁니다 |

API 키는 필요 없습니다. 판정은 코드가 하고, 네트워크로 아무것도 보내지 않습니다.

---

## 1. 내려받고 빌드하기

아직 npm에 배포하지 않았기 때문에 저장소를 받아서 빌드합니다.

**경로에 공백이 없는 폴더를 고르세요.** hook과 MCP 명령이 공백을 기준으로 나뉘기 때문에 `C:\My Tools\...` 같은 경로에서는 연결이 깨집니다.

Windows (PowerShell):

```powershell
git clone https://github.com/thvlou/keepthis-cli.git C:\tools\keepthis-cli
cd C:\tools\keepthis-cli
npm install
npm run build
```

macOS / Linux:

```bash
git clone https://github.com/thvlou/keepthis-cli.git ~/tools/keepthis-cli
cd ~/tools/keepthis-cli
npm install
npm run build
```

`npm install` 중에 `allow-scripts` 경고가 보일 수 있습니다. 빌드가 성공하면 무시해도 됩니다. 성공하면 `packages/cli/dist/cli.js`가 생깁니다.

이후 명령을 짧게 쓰려고 아래에서는 이렇게 부릅니다.

| 표기 | Windows 예 | macOS / Linux 예 |
|---|---|---|
| `KT` | `node C:/tools/keepthis-cli/packages/cli/dist/cli.js` | `node ~/tools/keepthis-cli/packages/cli/dist/cli.js` |

Windows에서도 경로는 `/`로 쓰는 것을 권합니다.

### (선택) 먼저 데모로 확인하기

내 프로젝트에 붙이기 전에 저장소 안에서 전체 흐름이 도는지 볼 수 있습니다.

```bash
npm test       # 단위 테스트 159개
npm run e2e    # 실제 브라우저로 init → baseline → 회귀 → hook 차단 → MCP까지
```

마지막 줄에 `E2E PASSED`가 나오면 정상입니다.

---

## 2. 내 프로젝트에 연결하기 (`init`)

1. 내 프로젝트의 개발 서버를 켭니다. 예: `npm run dev`
2. 브라우저 주소를 확인합니다. 예: `http://localhost:5173`
3. **내 프로젝트 폴더에서** 실행합니다.

```bash
cd /path/to/my-app
KT init --dev-server http://localhost:5173 --command "KT"
```

`--command`에는 `KT`를 그대로 따옴표 안에 넣습니다. Windows 예:

```powershell
node C:/tools/keepthis-cli/packages/cli/dist/cli.js init --dev-server http://localhost:5173 --command "node C:/tools/keepthis-cli/packages/cli/dist/cli.js"
```

`init`은 무엇을 바꿀지 먼저 보여주고 동의를 받습니다.

| 파일 | 추가되는 것 | 이유 |
|---|---|---|
| `.keepthis/` | 설정, Baseline 저장 폴더 | 승인한 UX 계약이 여기 저장됩니다 |
| `.claude/settings.json` | Stop hook | Claude Code가 한 턴을 끝낼 때마다 `check`가 자동 실행됩니다 |
| `.claude/settings.json` | deny 규칙 | 에이전트가 Baseline을 바꾸거나 `accept`를 실행하지 못하게 막습니다 |
| `.mcp.json` | MCP 서버 `keepthis` | 에이전트가 Guardrail을 읽고 검사를 직접 부를 수 있습니다 |

기본 검사 화면은 데스크톱 `1440x900`과 모바일 `390x844`입니다. 바꾸려면 `--viewports 1280x800,390x844`를 붙입니다.

---

## 3. 점검하기 (`doctor`)

```bash
KT doctor
```

| 줄 | 정상 | 문제일 때 |
|---|---|---|
| Dev server | ✓ | 개발 서버가 꺼져 있거나 주소가 다릅니다. `init`을 다시 실행하세요 |
| Baselines | ! none yet | 다음 단계에서 만듭니다 (정상) |
| Claude Code hook | ✓ | `init`에서 연결을 건너뛰었습니다. 다시 실행하세요 |
| Agent permissions | ✓ | 위와 같습니다 |
| MCP server | ✓ | 위와 같습니다 |
| Browser | ✓ | `npx playwright install chromium` 후 다시 확인하세요 |

---

## 4. 지킬 화면 승인하기 (`baseline`)

화면이 마음에 드는 상태일 때 실행합니다. **이 단계는 사람이 대화형 터미널에서만 실행할 수 있습니다.** 에이전트가 실행하면 거부됩니다.

```bash
KT baseline /
```

1. 각 화면 크기로 페이지를 측정합니다.
2. 측정에서 관찰한 Guardrail 후보를 보여줍니다. 예:
   - 본문의 주요 액션에 스크롤 없이 닿을 수 있다
   - 첫 화면에 주요 콘텐츠가 9개 이상 보인다
   - 첫 화면의 컨트롤이 12개를 넘지 않는다
3. 지킬 것만 체크하고 확정합니다. 체크한 것만 Guardrail이 됩니다.

다른 페이지도 지키려면 경로를 바꿔 실행합니다. 예: `KT baseline /pricing`

> **Git Bash 사용자:** Git Bash는 `/`를 `C:/Program Files/Git/`로 바꿔 버립니다. PowerShell에서 실행하거나, 명령 앞에 `MSYS_NO_PATHCONV=1`을 붙이세요.

---

## 5. Claude Code 다시 열기

hook과 MCP 설정은 Claude Code를 시작할 때 읽힙니다. **내 프로젝트 폴더에서 Claude Code를 새로 시작하세요.** 프로젝트의 MCP 서버 `keepthis`를 쓸지 물으면 허용합니다.

---

## 6. 평소처럼 작업하기

이제 Claude Code에게 평소처럼 화면 수정을 요청하면 됩니다. 에이전트가 턴을 끝낼 때마다 KeepThis가 실제 브라우저로 측정해서 판정합니다.

| 결과 | 터미널에 보이는 것 | 다음에 일어나는 일 |
|---|---|---|
| 통과 | `KeepThis ✓ 5 held` | 아무것도 하지 않습니다 |
| MUST 위반 | `KeepThis ✗ ... asking the agent to fix (attempt 1/2)` | 측정값을 에이전트에게 돌려주고 다시 고치게 합니다 |
| 같은 위반으로 2번 연속 막힘 | 사람에게 넘긴다는 안내 | 더 막지 않습니다. 직접 판단하세요 |
| 페이지 로딩 중 | 판정 보류 | 오판을 막기 위해 통과시킵니다 |

### 사람이 결정할 때 쓰는 명령

| 하고 싶은 일 | 명령 |
|---|---|
| 지금 화면이 의도한 변화다. 새 기준으로 삼겠다 | `KT accept /` |
| 마지막 결과를 HTML 리포트로 보기 | `KT report / --open` |
| Guardrail 목록 보기 | `KT guardrails list /` |
| Guardrail 켜기/끄기, MUST/SHOULD 바꾸기 | `KT guardrails toggle <id> /`, `KT guardrails priority <id> should /` |
| 내 말로 Guardrail 추가 | `KT guardrails add "장바구니 버튼은 항상 첫 화면에 있다" /` |
| 에이전트가 번역해 제안한 검사 조건 승인 | `KT guardrails review /` |
| 지금 바로 직접 검사 | `KT check /` (종료 코드 0 통과, 1 MUST 위반, 2 판정 보류, 3 설정 오류) |

직접 추가한 Guardrail은 검사 조건이 승인되기 전까지 판정하지 않습니다. 에이전트에게 "이 Guardrail의 검사 조건을 제안해 줘"라고 하면 MCP로 제안하고, 사람이 `guardrails review`에서 현재 값을 보고 승인합니다.

---

## 7. 팀과 나누기

| 경로 | 커밋 | 내용 |
|---|---|---|
| `.keepthis/config.json` | 커밋 | 개발 서버, 화면 크기 |
| `.keepthis/baselines/*.json` | 커밋 | 승인한 UX 계약 |
| `.keepthis/baselines/*.jpg`, `state/`, `reports/`, `proposals/` | 무시 | `init`이 `.keepthis/.gitignore`를 만들어 둡니다 |
| `.claude/settings.json`, `.mcp.json` | 선택 | 안에 들어간 CLI 경로가 내 PC 기준입니다. 팀원은 각자 `init`을 실행하세요 |

---

## 8. 자주 막히는 곳

| 증상 | 원인 | 해결 |
|---|---|---|
| `must be run by a person in an interactive terminal` | 에이전트나 스크립트가 `baseline`, `accept`, `guardrails` 편집을 실행함 | 의도된 차단입니다. 사람이 터미널에서 직접 실행하세요 |
| `only measures http://localhost ...` | 원격 주소이거나, Git Bash가 `/`를 바꿈 | 로컬 개발 서버를 쓰고, Git Bash면 4단계 안내를 따르세요 |
| hook이 안 돈다 | Claude Code를 다시 시작하지 않음, 또는 CLI 경로에 공백 | Claude Code 재시작, 공백 없는 경로로 다시 설치 후 `init` |
| `Browser ✗` | Chromium, Chrome, Edge가 모두 없음 | `npx playwright install chromium` |
| 매번 판정 보류 | 페이지가 측정 시점에 아직 로딩 중 | 스켈레톤·`aria-busy`가 오래 남는지 확인하세요 |
| 로그인 뒤 화면을 지키고 싶다 | 아직 지원하지 않습니다 | 로그인 없이 볼 수 있는 개발용 경로를 쓰세요 |

---

## 9. 제거하기

제거 명령은 아직 없습니다. 내 프로젝트에서 직접 지웁니다.

1. `.keepthis/` 폴더 삭제
2. `.claude/settings.json`에서 `check --hook`으로 끝나는 Stop hook, 그리고 `.keepthis/**`와 `keepthis`·`cli.js`가 들어간 deny 규칙 삭제
3. `.mcp.json`에서 `keepthis` 항목 삭제
4. 내려받은 `keepthis-cli` 폴더 삭제

---

## 알아 두면 좋은 한계

- 측정 대상은 `localhost`, `127.0.0.1`의 http 페이지뿐입니다.
- 데이터로 조립되는 텍스트(필터 선택값이 들어간 제목 등)는 삭제와 추가로 잡힐 수 있습니다.
- Baseline에 있던 콘텐츠만 셉니다. 새로 들어온 카드는 "첫 화면 콘텐츠 수"에 포함하지 않습니다. 원래 지키던 것이 밀려났는지를 보기 위해서입니다.
