/**
 * `keepthis report` — the human-facing view of a check (PRD CLI-08).
 *
 * Built from the KeepThis V3 design system (design.md, Figma Final › Design
 * system): DungGeunMo only, square geometry, 1px/2px ink borders, hard offset
 * shadows, yellow FOCUS reserved for evidence/selection, green only for
 * "resolved/held". Component names below match the Figma library.
 *
 * Information order follows D-09: first-screen impact and verdicts first,
 * the full measured diff folded away underneath. AI never wrote any of this
 * page — every line is a code measurement (AC-CLI-10).
 */

import { buildMetricRows, explainRule, groupAccessibilityFindings, type BaselineRecordV2, type CheckResult, type Verdict, type ViewportCheck } from "@keepthis/core";

function esc(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);
}

const STATUS_COPY: Record<CheckResult["status"], { kicker: string; title: string; body: string; variant: string }> = {
  violation: {
    kicker: "KEEPTHIS / RESULT",
    title: "CHANGES NEED ATTENTION",
    body: "지키기로 한 것과 어긋난 변경이 있습니다. 아래 수치는 실제 브라우저에서 코드가 잰 값입니다.",
    variant: "error",
  },
  pass: {
    kicker: "KEEPTHIS / RESULT",
    title: "ALL GUARDRAILS HELD",
    body: "지키기로 한 조건이 모두 유지되고 있습니다.",
    variant: "ready",
  },
  no_guardrails: {
    kicker: "KEEPTHIS / RESULT",
    title: "MEANINGFUL CHANGES SINCE BASELINE",
    body: "지킬 기준을 정하지 않아서, 달라진 것만 그대로 보여줍니다. 문제라고 판단한 것은 아닙니다.",
    variant: "loading",
  },
  unmeasurable: {
    kicker: "ERROR / RETRY",
    title: "EVALUATION UNAVAILABLE",
    body: "페이지가 아직 준비되지 않아 비교하지 않았습니다. 잘못된 판정을 만들지 않기 위해 판정을 보류했습니다.",
    variant: "error",
  },
};

const MARK: Record<Verdict["result"], { icon: string; label: string; cls: string }> = {
  violated: { icon: "⚠", label: "NEEDS ATTENTION", cls: "violated" },
  held: { icon: "✓", label: "HELD", cls: "held" },
  needs_manual_review: { icon: "–", label: "NOT JUDGED", cls: "manual" },
};

function issueCard(v: Verdict, index: number, total: number): string {
  const evidence = v.evidence
    .map((e) => {
      const numbers =
        e.before !== undefined && e.current !== undefined
          ? `<span class="num">${esc(e.before)} → ${esc(e.current)}${e.delta ? ` (${esc(e.delta)})` : ""}</span>`
          : "";
      return `<li>${esc(e.statement)} ${numbers}</li>`;
    })
    .join("");
  return `
  <article class="issue-card">
    <header class="title-band">
      <h3>${esc(v.title.toUpperCase())}</h3>
      <span class="priority">${esc(v.priority.toUpperCase())}</span>
    </header>
    <div class="card-body">
      <dl>
        <div><dt>GUARDRAIL</dt><dd>${esc(v.statement)}</dd></div>
        <div><dt>EVIDENCE</dt><dd><ul>${evidence}</ul></dd></div>
      </dl>
      <p class="meta">CONFIDENCE · ${esc((v.confidence ?? "—").toUpperCase())} &nbsp; SEVERITY · ${esc((v.severity ?? "—").toUpperCase())}</p>
      <div class="divider"></div>
      <p class="meta">ISSUE ${String(index + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}</p>
    </div>
  </article>`;
}

function guardrailList(view: ViewportCheck): string {
  if (view.verdicts.length === 0) return "";
  const rows = view.verdicts
    .map((v) => {
      const m = MARK[v.result];
      return `<li class="${m.cls}"><span class="mark">${m.icon}</span><span class="label">${m.label}</span><span class="stmt">${esc(v.statement)}</span><span class="prio">${esc(v.priority.toUpperCase())}</span></li>`;
    })
    .join("");
  return `<section class="block"><p class="kicker">GUARDRAILS CHECKED</p><ul class="guardrails">${rows}</ul></section>`;
}

function impactList(view: ViewportCheck): string {
  if (view.firstViewportImpact.length === 0) return "";
  const items = view.firstViewportImpact
    .map((i) => `<li><strong>${esc(i.headline)}</strong>${i.evidence.length ? `<ul>${i.evidence.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : ""}</li>`)
    .join("");
  return `<section class="block"><p class="kicker">FIRST SCREEN · MEASURED</p><ul class="impact">${items}</ul></section>`;
}

function accessibilityBlock(view: ViewportCheck): string {
  const a = view.accessibility;
  if (!a || a.newlyIntroduced.length + a.resolved.length + a.stillPresent.length === 0) return "";
  const groups = groupAccessibilityFindings(a.newlyIntroduced)
    .map((g) => `<li>${esc(explainRule(g.ruleId) ?? g.ruleId)} <span class="meta">${esc(g.ruleId)} · ${g.total}</span></li>`)
    .join("");
  return `
  <details class="accordion">
    <summary>ACCESSIBILITY · ${a.newlyIntroduced.length} NEW · ${a.resolved.length} RESOLVED · ${a.stillPresent.length} PRE-EXISTING<span>+</span></summary>
    <div class="accordion-body">${groups ? `<p>이번 변경 이후 새로 생긴 위반 (axe-core 자동 검사 범위)</p><ul>${groups}</ul>` : "<p>새로 생긴 위반은 없습니다.</p>"}</div>
  </details>`;
}

function measuredChanges(view: ViewportCheck): string {
  const rows = buildMetricRows(view.diff);
  if (rows.length === 0) return "";
  const body = rows
    .map((r) => `<tr><td>${esc(r.metric)}</td><td>${esc(r.before)}</td><td>${esc(r.current)}</td><td>${esc(r.delta)}</td></tr>`)
    .join("");
  return `
  <details class="accordion">
    <summary>${view.diff.changes.length} MEASURED CHANGES<span>+</span></summary>
    <div class="accordion-body"><table><thead><tr><th>CHANGE</th><th>BEFORE</th><th>CURRENT</th><th>DELTA</th></tr></thead><tbody>${body}</tbody></table></div>
  </details>`;
}

function viewportSection(view: ViewportCheck, baseline: BaselineRecordV2, currentShot: string | null): string {
  const capture = baseline.captures.find((c) => c.viewport === view.viewport);
  const violated = view.verdicts.filter((v) => v.result === "violated");
  const shots = `
    <div class="shots">
      <figure><figcaption>BASELINE</figcaption>${capture ? `<img src="../${esc(capture.screenshotPath)}" alt="Baseline ${esc(view.viewport)}">` : ""}</figure>
      <figure><figcaption>CURRENT</figcaption>${currentShot ? `<img src="../${esc(currentShot)}" alt="Current ${esc(view.viewport)}">` : "<p class='empty'>캡처하지 못했습니다.</p>"}</figure>
    </div>`;
  const removed =
    view.removedElements.length > 0
      ? `<section class="block warn"><p class="kicker">REMOVED SINCE BASELINE</p><p>${view.removedElements.map((r) => esc(r.name)).join(", ")}${view.removedUnnamedCount ? ` · 이름 없는 레이아웃 요소 ${view.removedUnnamedCount}개` : ""}</p></section>`
      : "";
  return `
  <section class="viewport">
    <h2 class="viewport-title">${esc(view.viewport)}${view.unmeasurableReason ? ` <span class="tag">NOT JUDGED</span>` : ""}</h2>
    ${view.unmeasurableReason ? `<p class="note">${esc(view.unmeasurableReason)}</p>` : ""}
    ${impactList(view)}
    ${violated.map((v, i) => issueCard(v, i, violated.length)).join("")}
    ${guardrailList(view)}
    ${removed}
    ${shots}
    ${accessibilityBlock(view)}
    ${measuredChanges(view)}
  </section>`;
}

export function renderReport(args: {
  result: CheckResult;
  baseline: BaselineRecordV2;
  currentShot: (viewport: string) => string | null;
  fontHref: string;
}): string {
  const { result, baseline } = args;
  const status = STATUS_COPY[result.status];
  const pageState = result.pageStateChanged
    ? `<section class="block warn"><p class="kicker">PAGE STATE CHANGED</p><p>Baseline과 다른 페이지 상태로 열렸습니다. 일부 차이는 수정이 아니라 이 상태 때문일 수 있습니다.</p><p class="mono">baseline: ${esc(result.pageStateChanged.baselineQuery ?? "(none)")}<br>current: ${esc(result.pageStateChanged.currentQuery ?? "(none)")}</p></section>`
    : "";

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>KeepThis report — ${esc(result.fullUrl)}</title>
<style>
@font-face { font-family: "DungGeunMo"; src: url("${esc(args.fontHref)}") format("truetype"); font-display: block; }
:root {
  --kt-text-primary: #000000; --kt-text-muted: #666666; --kt-bg-surface: #ffffff;
  --kt-bg-control: #c0c0c0; --kt-bg-control-top: #ececec; --kt-border-ink: #000000;
  --kt-border-strong: #808080; --kt-border-subtle: #d4d0c8; --kt-state-focus: #ffffcc;
  --kt-status-success: #00aa00;
  --kt-font: "DungGeunMo", "Apple SD Gothic Neo", "Malgun Gothic", monospace;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--kt-border-subtle); color: var(--kt-text-primary); font-family: var(--kt-font); font-size: 13px; line-height: 20px; }
.shell { max-width: 1040px; margin: 24px auto; background: var(--kt-bg-surface); border: 2px solid var(--kt-border-ink); box-shadow: 5px 5px 0 var(--kt-border-ink); }
.panel-header .brand { background: var(--kt-text-primary); color: var(--kt-bg-surface); padding: 4px 12px; font-size: 11px; }
.panel-header .context { display: flex; justify-content: space-between; padding: 6px 12px; border-bottom: 1px solid var(--kt-border-ink); color: var(--kt-text-muted); font-size: 11px; }
main { padding: 24px; }
.status-panel { border: 1px solid var(--kt-border-ink); padding: 14px 16px; margin-bottom: 24px; }
.status-panel.ready { background: var(--kt-state-focus); border-width: 2px; }
.status-panel.loading { background: var(--kt-bg-control); }
.status-panel.error { background: var(--kt-bg-surface); border-width: 2px; }
.kicker { margin: 0 0 8px; font-size: 9px; line-height: 13px; color: var(--kt-text-muted); letter-spacing: .02em; }
.status-panel h1 { margin: 0 0 8px; font-size: 22px; line-height: 32px; font-weight: normal; }
.status-panel p { margin: 0; }
.verdict-note { margin-top: 10px; font-size: 11px; color: var(--kt-text-muted); }
.viewport { border-top: 2px solid var(--kt-border-ink); padding-top: 16px; margin-top: 24px; }
.viewport-title { margin: 0 0 16px; font-size: 18px; line-height: 24px; font-weight: normal; }
.tag { font-size: 10px; background: var(--kt-bg-control); border: 1px solid var(--kt-border-strong); padding: 0 6px; }
.note { color: var(--kt-text-muted); }
.block { margin: 0 0 16px; }
.block.warn { background: var(--kt-state-focus); border: 1px solid var(--kt-border-strong); padding: 10px 14px; }
.impact { margin: 0; padding-left: 18px; }
.impact ul { margin: 2px 0 6px; padding-left: 16px; color: var(--kt-text-muted); font-size: 12px; }
.issue-card { border: 2px solid var(--kt-border-ink); margin: 0 0 16px; max-width: 640px; }
.title-band { display: flex; align-items: center; justify-content: space-between; gap: 12px; background: var(--kt-state-focus); border-bottom: 1px solid var(--kt-border-ink); padding: 10px 14px; }
.title-band h3 { margin: 0; font-size: 13px; line-height: 18px; font-weight: normal; }
.priority { background: var(--kt-text-primary); color: var(--kt-bg-surface); font-size: 10px; padding: 6px 14px; }
.card-body { padding: 8px 14px 10px; }
.card-body dl { margin: 0; }
.card-body dl > div { display: grid; grid-template-columns: 82px 1fr; gap: 14px; margin-bottom: 8px; }
.card-body dt { font-size: 9px; color: var(--kt-text-muted); }
.card-body dd { margin: 0; font-size: 12px; line-height: 18px; }
.card-body ul { margin: 0; padding-left: 16px; }
.num { background: var(--kt-state-focus); padding: 0 4px; white-space: nowrap; }
.meta { margin: 6px 0 0; font-size: 9px; color: var(--kt-text-muted); }
.divider { height: 1px; background: var(--kt-border-subtle); margin: 10px 0 0; }
.guardrails { list-style: none; margin: 0; padding: 0; border: 1px solid var(--kt-border-strong); }
.guardrails li { display: grid; grid-template-columns: 20px 120px 1fr 60px; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--kt-border-subtle); align-items: baseline; }
.guardrails li:last-child { border-bottom: 0; }
.guardrails .label, .guardrails .prio { font-size: 9px; color: var(--kt-text-muted); }
.guardrails .held .mark { color: var(--kt-status-success); }
.guardrails .violated { background: var(--kt-state-focus); }
.guardrails .manual .mark { color: var(--kt-text-muted); }
.shots { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 0 0 16px; }
.shots figure { margin: 0; border: 1px solid var(--kt-border-ink); }
.shots figcaption { background: var(--kt-text-primary); color: var(--kt-bg-surface); font-size: 9px; padding: 2px 8px; }
.shots img { display: block; width: 100%; height: auto; max-height: 560px; object-fit: cover; object-position: top; }
.empty { padding: 24px; color: var(--kt-text-muted); }
.accordion { border: 1px solid var(--kt-border-strong); margin: 0 0 12px; }
.accordion summary { list-style: none; cursor: pointer; display: flex; justify-content: space-between; padding: 12px 14px; background: var(--kt-state-focus); font-size: 11px; }
.accordion summary::-webkit-details-marker { display: none; }
.accordion[open] summary span { transform: rotate(45deg); }
.accordion-body { padding: 10px 14px; border-top: 1px solid var(--kt-border-subtle); font-size: 12px; }
table { width: 100%; border-collapse: collapse; font-size: 11px; }
th { text-align: left; font-weight: normal; font-size: 9px; color: var(--kt-text-muted); border-bottom: 1px solid var(--kt-border-ink); padding: 4px 6px; }
td { border-bottom: 1px solid var(--kt-border-subtle); padding: 4px 6px; vertical-align: top; }
.mono { font-size: 11px; }
.next { border: 1px solid var(--kt-border-ink); background: var(--kt-bg-control-top); padding: 12px 14px; margin-top: 24px; font-size: 12px; }
.next code { background: var(--kt-bg-surface); border: 1px solid var(--kt-border-strong); padding: 0 4px; }
footer { border-top: 1px solid var(--kt-border-subtle); padding: 8px 24px; font-size: 10px; color: var(--kt-text-muted); }
</style>
</head>
<body>
<div class="shell">
  <header class="panel-header">
    <div class="brand">— KeepThis</div>
    <div class="context"><span>${esc(result.fullUrl)}</span><span>CHECKED ${esc(result.checkedAt.replace("T", " ").slice(0, 19))} · BASELINE ${esc(baseline.createdAt.replace("T", " ").slice(0, 16))}</span></div>
  </header>
  <main>
    <section class="status-panel ${status.variant}">
      <p class="kicker">${status.kicker}</p>
      <h1>${status.title}</h1>
      <p>${status.body}</p>
      <p class="verdict-note">SINCE BASELINE · 판정은 코드가 측정값으로 내렸습니다. AI는 판정에 관여하지 않았습니다.</p>
    </section>
    ${pageState}
    ${result.viewports.map((v) => viewportSection(v, baseline, args.currentShot(v.viewport))).join("")}
    <section class="next">
      <p class="kicker">NEXT</p>
      ${
        result.status === "violation"
          ? "연결된 에이전트가 위 근거로 다시 고치도록 요청받았습니다. 의도한 변경이라면 터미널에서 <code>keepthis accept</code>로 새 기준을 승인하세요."
          : result.status === "no_guardrails"
            ? "지킬 기준을 정하면 같은 변경을 기준과 비교할 수 있습니다: <code>keepthis guardrails add \"…\"</code>"
            : "수정을 계속하세요. 에이전트가 작업을 마칠 때마다 다시 확인합니다."
      }
    </section>
  </main>
  <footer>KEEPTHIS CLI · MEASURED BY CODE · DECIDED BY YOU</footer>
</div>
</body>
</html>`;
}
