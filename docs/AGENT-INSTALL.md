# 에이전트에게 설치 맡기기

KeepThis CLI 설치를 Claude Code(또는 다른 코딩 에이전트)에게 맡길 때 쓰는 프롬프트입니다. **지킬 화면이 있는 내 프로젝트 폴더에서** 에이전트를 열고, 아래 블록을 그대로 붙여 넣으세요.

에이전트가 하는 일과 사람이 하는 일은 나뉘어 있습니다.

| 단계 | 누가 | 이유 |
|---|---|---|
| 내려받기, 빌드, 브라우저 확인, 개발 서버 주소 찾기 | 에이전트 | 되돌리기 쉬운 준비 작업 |
| `init` (Claude Code 설정 파일 수정) | 사람 | 무엇이 바뀌는지 보고 동의해야 합니다 |
| `baseline` (지킬 화면과 Guardrail 승인) | 사람 | 기준은 사람만 정합니다. 에이전트가 실행하면 CLI가 거부합니다 |

---

## 설치 프롬프트

````text
이 프로젝트에 KeepThis CLI를 설치할 준비를 해 줘.
KeepThis CLI는 AI가 UI를 고친 뒤 내가 승인한 UX가 깨졌는지 코드로 측정·판정하는 도구야.
저장소: https://github.com/thvlou/keepthis-cli (npm 배포 전이라 clone + build로 설치해)

순서대로 진행하고, 각 단계 결과를 짧게 알려 줘.

1. 설치 위치 정하기
   - 경로에 공백이 없어야 해 (hook·MCP 명령이 공백으로 나뉘어 깨짐).
   - Windows면 C:/tools/keepthis-cli, macOS/Linux면 ~/tools/keepthis-cli를 기본으로 써.
   - 이미 그 폴더가 있으면 새로 받지 말고 git pull만 해.
   - 기본 위치를 쓸 수 없으면 진행 전에 나에게 물어봐.

2. 내려받고 빌드하기
   - git clone https://github.com/thvlou/keepthis-cli.git <설치 위치>
   - <설치 위치>에서 npm install, npm run build
   - <설치 위치>/packages/cli/dist/cli.js 파일이 생겼는지 확인해.
   - npm install의 allow-scripts 경고는 빌드가 성공하면 무시해도 돼.

3. 브라우저 확인
   - 이 프로젝트 폴더에서 node <설치 위치>/packages/cli/dist/cli.js doctor 를 실행해.
   - "Project ✗ no .keepthis/" 줄은 아직 init 전이라 정상이야.
   - Browser 줄이 ✗ 이면, 설치 전에 나에게 물어본 뒤 npx playwright install chromium 을 실행해.

4. 개발 서버 주소 찾기
   - package.json scripts와 프레임워크 설정(vite.config, next.config 등)을 읽고
     개발 서버 실행 명령과 주소를 찾아 (예: npm run dev, http://localhost:5173).
   - http://localhost 또는 http://127.0.0.1 주소만 쓸 수 있어. 확실하지 않으면 추측하지 말고 물어봐.

5. 하지 말 것
   - keepthis init, baseline, accept, guardrails, ignore 는 실행하지 마. 사람이 승인하는 단계야.
   - .keepthis/, .claude/settings.json, .mcp.json 을 직접 만들거나 고치지 마.
   - 이 프로젝트의 소스 코드는 건드리지 마.

6. 마지막으로, 내가 직접 터미널(PowerShell 또는 macOS 터미널)에 붙여 넣을 명령을
   실제 경로와 주소를 채워서 아래 형식으로 정리해 줘. 명령에 <...> 자리표시가 남으면 안 돼.

   [터미널 1] 개발 서버 켜기
   <개발 서버 실행 명령>

   [터미널 2] 이 프로젝트 폴더에서 순서대로
   node <설치 위치>/packages/cli/dist/cli.js init --dev-server <주소> --command "node <설치 위치>/packages/cli/dist/cli.js"
   node <설치 위치>/packages/cli/dist/cli.js doctor
   node <설치 위치>/packages/cli/dist/cli.js baseline /

   그리고 이 안내를 덧붙여 줘:
   - init은 바꿀 파일을 보여주고 동의를 물어본다.
   - baseline은 화면이 마음에 드는 상태일 때 실행하고, 제안된 Guardrail 중 지킬 것만 체크한다.
   - 끝나면 Claude Code를 이 폴더에서 새로 시작하고, MCP 서버 keepthis 사용을 물으면 허용한다.
   - Git Bash에서는 / 가 경로로 바뀌니 PowerShell을 쓰거나 MSYS_NO_PATHCONV=1 을 붙인다.
````

---

## 설치가 끝난 뒤

사람이 `init`과 `baseline`을 마치고 Claude Code를 새로 열면 준비가 끝납니다. 그다음부터는 평소처럼 화면 수정을 요청하면 됩니다. 쓰는 법은 [GETTING-STARTED.md](GETTING-STARTED.md)의 6장을 보세요.

### 바로 시험해 보는 요청 예시

Baseline을 승인한 뒤, 일부러 첫 화면을 밀어내는 요청을 해 보면 KeepThis가 막는 모습을 볼 수 있습니다.

```text
상단에 큰 프로모션 배너와 카테고리 필터 줄을 추가해 줘.
```

첫 화면의 콘텐츠가 기준보다 줄면 hook이 측정값과 함께 에이전트에게 다시 고치게 합니다. 의도한 변화였다면 사람이 `accept`로 새 기준을 승인합니다.

### 에이전트가 쓸 수 있는 MCP 도구

| 도구 | 하는 일 |
|---|---|
| `list_guardrails` | 작업 전에 승인된 Guardrail을 읽습니다 |
| `check` | 실제 브라우저에서 측정하고 판정합니다 |
| `get_last_result` | 마지막 결과를 읽습니다 |
| `get_page_structure` | 기준 화면의 요소와 측정값을 읽습니다 |
| `propose_guardrail_check` | 사람 말로 쓴 Guardrail의 검사 조건을 **제안만** 합니다. 사람이 `guardrails review`에서 승인해야 켜집니다 |

작업 전에 Guardrail을 먼저 읽게 하고 싶다면 프로젝트의 `CLAUDE.md`에 한 줄을 넣어 두세요.

```text
UI를 수정하기 전에 keepthis MCP의 list_guardrails로 승인된 UX Guardrail을 먼저 확인한다.
```
