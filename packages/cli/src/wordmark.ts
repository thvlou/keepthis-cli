/**
 * The KeepThis CLI wordmark, drawn in the terminal with half-block cells.
 *
 * Glyphs: "KeepThis" set in DungGeunMo (둥근모꼴), the extension's UI font.
 * Credit: 둥근모꼴+Fixedsys 1.3 (CACTUS, Kil Hyung-jin, cactus.tistory.com/193),
 * Public Domain; original 둥근모꼴 by Kim Jung-tae, Fixedsys Excelsior by
 * Darien Gavin Valentine. The font file itself is not part of this repository.
 * The bitmap below was read from the font's own outlines, not traced: every
 * DungGeunMo glyph sits on a 10-unit grid in a 160-unit em, so one grid
 * square is one pixel of the 16px design and becomes one dot here.
 *
 * Colours follow the extension design system (design.md):
 *   INK    #000000  glyphs and the card border
 *   SURFACE #FFFFFF card face
 *   SHADOW #808080  1px glyph shadow and the card's 2px hard shadow ("Raised")
 * xterm-256 indices 16 / 231 / 244 are exactly these three values, so the
 * mark renders the same in terminals without truecolor.
 *
 * One terminal cell holds two vertical dots ("▀" with separate fore- and
 * background colours), which keeps the dots square.
 */

const GLYPHS = [
  "...................................................##...........",
  ".##..##..........................######..##........##...........",
  ".##..##............................##....##.....................",
  ".##.##....####....####...#####.....##....#####...####.....#####.",
  ".##.##...##..##..##..##..##..##....##....##..##....##....##.....",
  ".####....##..##..##..##..##..##....##....##..##....##....##.....",
  ".##.##...######..######..##..##....##....##..##....##.....####..",
  ".##.##...##......##......##..##....##....##..##....##........##.",
  ".##..##..##......##......##..##....##....##..##....##........##.",
  ".##..##...####....####...#####.....##....##..##..######..#####..",
  ".........................##.....................................",
  ".........................##.....................................",
  ".........................##.....................................",
];

type Dot = "ink" | "surface" | "shadow" | null;
const COLOR: Record<Exclude<Dot, null>, number> = { ink: 16, surface: 231, shadow: 244 };

const PAD_X = 3;
const PAD_Y = 1;
const CARD_SHADOW = 2;

function dots(): Dot[][] {
  const glyphW = GLYPHS[0]!.length;
  const glyphH = GLYPHS.length;
  // border + padding + glyphs + 1px glyph shadow + padding + border
  const cardW = 1 + PAD_X + glyphW + 1 + PAD_X + 1;
  const cardH = 1 + PAD_Y + glyphH + 1 + PAD_Y + 1;
  const w = cardW + CARD_SHADOW;
  const h = cardH + CARD_SHADOW;
  const grid: Dot[][] = Array.from({ length: h }, () => Array<Dot>(w).fill(null));

  for (let y = CARD_SHADOW; y < h; y++) for (let x = CARD_SHADOW; x < w; x++) grid[y]![x] = "shadow";
  for (let y = 0; y < cardH; y++) {
    for (let x = 0; x < cardW; x++) {
      const edge = x === 0 || y === 0 || x === cardW - 1 || y === cardH - 1;
      grid[y]![x] = edge ? "ink" : "surface";
    }
  }
  const ink = (gx: number, gy: number) => GLYPHS[gy]?.[gx] === "#";
  const ox = 1 + PAD_X;
  const oy = 1 + PAD_Y;
  for (let gy = 0; gy <= glyphH; gy++) {
    for (let gx = 0; gx <= glyphW; gx++) {
      if (ink(gx, gy)) grid[oy + gy]![ox + gx] = "ink";
      else if (ink(gx - 1, gy - 1)) grid[oy + gy]![ox + gx] = "shadow";
    }
  }
  return grid;
}

function cell(top: Dot, bottom: Dot): string {
  if (!top && !bottom) return " ";
  if (top && bottom) return `\u001b[38;5;${COLOR[top]};48;5;${COLOR[bottom]}m▀\u001b[0m`;
  if (top) return `\u001b[38;5;${COLOR[top]}m▀\u001b[0m`;
  return `\u001b[38;5;${COLOR[bottom!]}m▄\u001b[0m`;
}

/** Width in terminal columns. */
export const WORDMARK_WIDTH = dots()[0]!.length;

export function renderWordmark(): string {
  const grid = dots();
  const lines: string[] = [];
  for (let y = 0; y < grid.length; y += 2) {
    const top = grid[y]!;
    const bottom = grid[y + 1] ?? [];
    lines.push(top.map((d, x) => cell(d, bottom[x] ?? null)).join("").replace(/\s+$/, ""));
  }
  return lines.join("\n");
}

/**
 * The wordmark plus the tagline, for screens a person reads. Empty when the
 * output is not a colour terminal (agents, pipes, NO_COLOR) so it never
 * reaches hook or MCP output; a one-line fallback when the window is narrow.
 */
export function wordmarkBlock(version: string): string {
  if (!process.stdout.isTTY || process.env.NO_COLOR) return "";
  // Same kicker copy as the HTML report footer.
  const tagline = `\u001b[38;5;244mKEEPTHIS CLI v${version} · MEASURED BY CODE · DECIDED BY YOU\u001b[0m`;
  if ((process.stdout.columns ?? 80) < WORDMARK_WIDTH) return `\n\u001b[1mKeepThis\u001b[0m  ${tagline}\n`;
  return `\n${renderWordmark()}\n${tagline}\n`;
}
