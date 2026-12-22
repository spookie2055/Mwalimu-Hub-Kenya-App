/**
 * Safe, zero-dependency Markdown formatting & asterisk cleanup utilities for Wafula AI.
 * Produces structured AST blocks for safe React JSX rendering (never raw HTML).
 */

export type WafulaInlineRun =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; children: WafulaInlineRun[] }
  | { kind: 'italic'; children: WafulaInlineRun[] }
  | { kind: 'boldItalic'; children: WafulaInlineRun[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

export type WafulaBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'ul'; items: Array<{ text: string; indent: number }> }
  | { kind: 'ol'; start: number; items: Array<{ text: string; indent: number }> }
  | { kind: 'code'; language: string; code: string }
  | { kind: 'blockquote'; text: string }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'hr' };

/** Returns true only for safe web/mail link schemes. */
export function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

/**
 * Strips stray or unmatched formatting asterisks while preserving real math multiplication
 * such as `5 * 3 = 15` or `a * b`.
 */
export function cleanStrayAsterisks(input: string): string {
  if (!input.includes('*')) return input;

  // Replace triple/quad+ runs of asterisks with nothing if standalone, or collapse
  let out = input.replace(/\*{3,}/g, '');

  // Strip leftover paired-looking empty asterisks like `** **` or `**`
  out = out.replace(/\*\*\s*\*\*/g, '');

  // Strip any remaining `**` (unmatched bold markers during streaming or malformed output)
  out = out.replace(/\*\*/g, '');

  // Strip stray single `*` unless it sits as a math operator between operands (`3 * 4` or `a * b`)
  out = out.replace(/(?<!\S)\*(?=\S)/g, '');
  out = out.replace(/(?<=\S)\*(?!\S)/g, '');
  // Handle single `*` glued inside words like `foo*bar` only when NOT between digits/single-char variables
  out = out.replace(/([A-Za-z]{2,})\*([A-Za-z]{2,})/g, '$1$2');

  return out;
}

/**
 * Cleans up raw LLM text before display/block parsing (line endings, stray bullets, excess blanks).
 */
export function normalizeWafulaMarkdown(raw: string): string {
  return String(raw ?? '')
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    // Convert leading literal "• " or "* " bullets consistently when followed by space
    .replace(/^([ \t]*)\*[ \t]+/gm, '$1- ')
    // Collapse 3+ consecutive newlines to 2
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Converts Markdown-formatted Wafula replies into crisp plain text with zero raw asterisks,
 * hashes, or backticks — ideal for PDF exports, saved-note previews, and plain-text copy.
 */
export function stripMarkdownForPlainText(raw: string): string {
  const normalized = normalizeWafulaMarkdown(raw);
  if (!normalized) return '';

  const lines = normalized.split('\n').map((rawLine) => {
    let line = rawLine;

    // Horizontal rule
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      return '';
    }

    // Fenced code markers
    if (/^\s*```/.test(line)) {
      return '';
    }

    // Headings
    line = line.replace(/^\s{0,3}#{1,6}\s+/, '');

    // Blockquote marker
    line = line.replace(/^\s*>\s?/, '');

    // Bullet items -> clean typographic bullet
    line = line.replace(/^(\s*)[-+]\s+/, '$1• ');

    // Markdown links `[label](url)` -> `label (url)` or `label`
    line = line.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, url: string) =>
      isSafeHref(url) ? label : label
    );

    // Inline code backticks
    line = line.replace(/`([^`]+)`/g, '$1');

    // Bold + italic, bold, italic
    line = line.replace(/\*\*\*([^*\n]+?)\*\*\*/g, '$1');
    line = line.replace(/\*\*([^*\n]+?)\*\*/g, '$1');
    line = line.replace(/(?<![\w*])\*([^*\n]+?)\*(?![\w*])/g, '$1');
    line = line.replace(/__([^_\n]+?)__/g, '$1');
    line = line.replace(/(?<![\w_])_([^_\n]+?)_(?![\w_])/g, '$1');

    // Clean any remaining unmatched asterisks (keeping math like `3 * 4`)
    line = cleanStrayAsterisks(line);

    // Strip table separator lines like `| --- | --- |`
    if (/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(line)) {
      return '';
    }
    if (/^\s*\|.+\|\s*$/.test(line)) {
      line = line
        .replace(/^\s*\|/, '')
        .replace(/\|\s*$/, '')
        .split('|')
        .map((cell) => cell.trim())
        .join('  ·  ');
    }

    return line.trimEnd();
  });

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Parses inline markdown (`***bold italic***`, `**bold**`, `*italic*`, `` `code` ``, `[text](url)`)
 * into safe React-ready runs while guaranteeing zero stray formatting asterisks leak through.
 */
export function parseInlineRuns(text: string): WafulaInlineRun[] {
  if (!text) return [];

  const runs: WafulaInlineRun[] = [];
  // Combined non-greedy matcher ordered longest-first
  const tokenRegex =
    /(`[^`\n]+`)|(\[([^\]\n]+)\]\(([^)\s]+)\))|(\*\*\*([^\n*](?:[\s\S]*?[^\n*])?)\*\*\*)|(\*\*([^\n*](?:[\s\S]*?[^\n*])?)\*\*)|((?<![\w*])\*([^\n*](?:[\s\S]*?[^\n*])?)\*(?![\w*]))|(__([^\n_](?:[\s\S]*?[^\n_])?)__)/g;

  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > cursor) {
      const plain = cleanStrayAsterisks(text.slice(cursor, match.index));
      if (plain) runs.push({ kind: 'text', text: plain });
    }

    if (match[1]) {
      runs.push({ kind: 'code', text: match[1].slice(1, -1) });
    } else if (match[2]) {
      const label = cleanStrayAsterisks(match[3]);
      const href = match[4];
      if (isSafeHref(href)) {
        runs.push({ kind: 'link', text: label, href });
      } else {
        runs.push({ kind: 'text', text: label });
      }
    } else if (match[5]) {
      runs.push({ kind: 'boldItalic', children: parseInlineRuns(match[6]) });
    } else if (match[7]) {
      runs.push({ kind: 'bold', children: parseInlineRuns(match[8]) });
    } else if (match[9]) {
      runs.push({ kind: 'italic', children: parseInlineRuns(match[10]) });
    } else if (match[11]) {
      runs.push({ kind: 'bold', children: parseInlineRuns(match[12]) });
    }

    cursor = tokenRegex.lastIndex;
  }

  if (cursor < text.length) {
    const tail = cleanStrayAsterisks(text.slice(cursor));
    if (tail) runs.push({ kind: 'text', text: tail });
  }

  return runs;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  return /^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(trimmed);
}

/**
 * Parses normalized markdown into structured display blocks (headings, lists, tables,
 * blockquotes, code blocks, paragraphs, horizontal rules).
 */
export function parseWafulaBlocks(raw: string): WafulaBlock[] {
  const text = normalizeWafulaMarkdown(raw);
  if (!text) return [];

  const lines = text.split('\n');
  const blocks: WafulaBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = /^```([a-zA-Z0-9_+-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push({ kind: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^([-*_])\1{2,}\s*$/.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      i += 1;
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(4, Math.max(1, headingMatch[1].length)) as 1 | 2 | 3 | 4;
      blocks.push({ kind: 'heading', level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // Markdown pipe table (header + separator + rows)
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        const row = splitTableRow(lines[i]);
        // Normalize column count to match header length
        while (row.length < headers.length) row.push('');
        rows.push(row.slice(0, headers.length));
        i += 1;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push({ kind: 'blockquote', text: quoteLines.join('\n').trim() });
      continue;
    }

    // Unordered list
    const ulMatch = /^([ \t]*)[-+•]\s+(.+)$/.exec(line);
    if (ulMatch) {
      const items: Array<{ text: string; indent: number }> = [];
      while (i < lines.length) {
        const m = /^([ \t]*)[-+•]\s+(.+)$/.exec(lines[i]);
        if (!m) break;
        const indent = Math.min(2, Math.floor(m[1].replace(/\t/g, '  ').length / 2));
        items.push({ text: m[2].trim(), indent });
        i += 1;
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }

    // Ordered list
    const olMatch = /^([ \t]*)(\d+)[.)]\s+(.+)$/.exec(line);
    if (olMatch) {
      const start = Math.max(1, Number.parseInt(olMatch[2], 10) || 1);
      const items: Array<{ text: string; indent: number }> = [];
      while (i < lines.length) {
        const m = /^([ \t]*)\d+[.)]\s+(.+)$/.exec(lines[i]);
        if (!m) break;
        const indent = Math.min(2, Math.floor(m[1].replace(/\t/g, '  ').length / 2));
        items.push({ text: m[2].trim(), indent });
        i += 1;
      }
      blocks.push({ kind: 'ol', start, items });
      continue;
    }

    // Standalone short bold heading line (e.g. `**Step 1: Observe**` on its own line)
    const boldHeadingMatch = /^\*\*([^*\n]{2,70})\*\*:?\s*$/.exec(trimmed);
    if (boldHeadingMatch && (i + 1 >= lines.length || !lines[i + 1].trim() || /^\s*[-+•\d]/.test(lines[i + 1]))) {
      blocks.push({ kind: 'heading', level: 3, text: boldHeadingMatch[1].trim() });
      i += 1;
      continue;
    }

    // Regular paragraph — gather consecutive non-block lines
    const paraLines: string[] = [line.trim()];
    i += 1;
    while (i < lines.length) {
      const next = lines[i];
      const nextTrim = next.trim();
      if (!nextTrim) break;
      if (
        /^```/.test(nextTrim) ||
        /^([-*_])\1{2,}\s*$/.test(nextTrim) ||
        /^#{1,6}\s+/.test(nextTrim) ||
        /^>\s?/.test(nextTrim) ||
        /^[ \t]*[-+•]\s+/.test(next) ||
        /^[ \t]*\d+[.)]\s+/.test(next) ||
        (next.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrim);
      i += 1;
    }
    blocks.push({ kind: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}
