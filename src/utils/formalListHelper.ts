export type FormalListStyle =
  | 'decimal'
  | 'decimal_sub'
  | 'alpha_lower'
  | 'alpha_upper'
  | 'roman_lower'
  | 'roman_upper'
  | 'bullet';

export interface ParsedIndentedLine {
  indentLevel: number;
  rawIndent: string;
  marker: string;
  content: string;
  style: FormalListStyle | null;
}

export interface FormalEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

const ROMAN_PAIRS: Array<[number, string]> = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];

export function numberToRoman(num: number, upper = false): string {
  let n = Math.max(1, Math.min(3999, Math.floor(num)));
  let out = '';
  for (const [val, sym] of ROMAN_PAIRS) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return upper ? out.toUpperCase() : out;
}

export function romanToNumber(roman: string): number {
  const s = roman.trim().toLowerCase();
  if (!/^[ivxlcdm]+$/.test(s)) return 0;
  const map: Record<string, number> = {
    i: 1,
    v: 5,
    x: 10,
    l: 50,
    c: 100,
    d: 500,
    m: 1000,
  };
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const curr = map[s[i]] ?? 0;
    const next = map[s[i + 1]] ?? 0;
    if (curr < next) total -= curr;
    else total += curr;
  }
  return total;
}

function alphaToIndex(ch: string): number {
  const lower = ch.toLowerCase();
  if (lower.length !== 1) return 1;
  const code = lower.charCodeAt(0) - 96;
  return code >= 1 && code <= 26 ? code : 1;
}

function indexToAlpha(index: number, upper = false): string {
  const wrapped = ((Math.max(1, index) - 1) % 26) + 1;
  const ch = String.fromCharCode(96 + wrapped);
  return upper ? ch.toUpperCase() : ch;
}

const MARKER_PATTERNS: Array<{
  style: FormalListStyle;
  regex: RegExp;
}> = [
  // Multi-level decimal: 1.1. or 1.1 or 1.1.1.
  { style: 'decimal_sub', regex: /^(\d+(?:\.\d+)+\.?)\s+(.*)$/ },
  // Simple decimal: 1. or 1)
  { style: 'decimal', regex: /^(\d+[.)])\s+(.*)$/ },
  // Roman lowercase (multi-char or i./v./x. when clearly roman — note single a-z handled below carefully)
  {
    style: 'roman_lower',
    regex: /^((?:x{1,3}|ix|iv|v?i{2,3}|[vx]|i)\.)\s+(.*)$/,
  },
  // Roman uppercase
  {
    style: 'roman_upper',
    regex: /^((?:X{1,3}|IX|IV|V?I{2,3}|[VX]|I)\.)\s+(.*)$/,
  },
  // Lowercase alpha: a. or a)
  { style: 'alpha_lower', regex: /^([a-z][.)])\s+(.*)$/ },
  // Uppercase alpha: A. or A)
  { style: 'alpha_upper', regex: /^([A-Z][.)])\s+(.*)$/ },
  // Bullet: • or - or *
  { style: 'bullet', regex: /^([•\-*])\s+(.*)$/ },
];

// Pattern for empty marker-only line (e.g. "2. " or "\ta. ")
const EMPTY_MARKER_PATTERNS: Array<{
  style: FormalListStyle;
  regex: RegExp;
}> = [
  { style: 'decimal_sub', regex: /^(\d+(?:\.\d+)+\.?)\s*$/ },
  { style: 'decimal', regex: /^(\d+[.)])\s*$/ },
  { style: 'roman_lower', regex: /^((?:x{1,3}|ix|iv|v?i{2,3}|[vx]|i)\.)\s*$/ },
  { style: 'roman_upper', regex: /^((?:X{1,3}|IX|IV|V?I{2,3}|[VX]|I)\.)\s*$/ },
  { style: 'alpha_lower', regex: /^([a-z][.)])\s*$/ },
  { style: 'alpha_upper', regex: /^([A-Z][.)])\s*$/ },
  { style: 'bullet', regex: /^([•\-*])\s*$/ },
];

/**
 * Parses leading indentation (\t or groups of 2/4 spaces) and list marker from a line.
 */
export function parseIndentedLine(line: string): ParsedIndentedLine {
  const indentMatch = line.match(/^([ \t]*)/);
  const rawIndent = indentMatch ? indentMatch[1] : '';
  let indentLevel = 0;
  let spaceRun = 0;
  for (const ch of rawIndent) {
    if (ch === '\t') {
      if (spaceRun > 0) {
        indentLevel += Math.ceil(spaceRun / 4);
        spaceRun = 0;
      }
      indentLevel += 1;
    } else if (ch === ' ') {
      spaceRun += 1;
    }
  }
  if (spaceRun > 0) {
    indentLevel += Math.floor(spaceRun / 2);
  }

  const rest = line.slice(rawIndent.length);

  // Distinguish single 'i.'/'v.'/'x.' vs alpha_lower: at indentLevel >= 2 treat i./v./x. as roman_lower;
  // at indentLevel 1, single 'a.'..'z.' is alpha_lower unless it's multi-letter roman like 'ii.', 'iii.', 'iv.'.
  for (const { style, regex } of MARKER_PATTERNS) {
    const m = rest.match(regex);
    if (!m) continue;
    const marker = m[1];
    const content = m[2];
    if (
      (style === 'roman_lower' || style === 'roman_upper') &&
      marker.length === 2 && // e.g. 'i.' or 'I.'
      indentLevel === 1
    ) {
      // Allow alpha_lower / alpha_upper match instead when at indent level 1
      continue;
    }
    return { indentLevel, rawIndent, marker, content, style };
  }

  for (const { style, regex } of EMPTY_MARKER_PATTERNS) {
    const m = rest.match(regex);
    if (!m) continue;
    const marker = m[1];
    if (
      (style === 'roman_lower' || style === 'roman_upper') &&
      marker.length === 2 &&
      indentLevel === 1
    ) {
      continue;
    }
    return { indentLevel, rawIndent, marker, content: '', style };
  }

  return {
    indentLevel,
    rawIndent,
    marker: '',
    content: rest,
    style: null,
  };
}

export function formatMarkerForStyle(
  style: FormalListStyle,
  index: number,
  parentPrefix = '1'
): string {
  const safeIndex = Math.max(1, index);
  switch (style) {
    case 'decimal':
      return `${safeIndex}.`;
    case 'decimal_sub':
      return `${parentPrefix}.${safeIndex}`;
    case 'alpha_lower':
      return `${indexToAlpha(safeIndex, false)}.`;
    case 'alpha_upper':
      return `${indexToAlpha(safeIndex, true)}.`;
    case 'roman_lower':
      return `${numberToRoman(safeIndex, false)}.`;
    case 'roman_upper':
      return `${numberToRoman(safeIndex, true)}.`;
    case 'bullet':
      return '•';
  }
}

export function incrementMarker(marker: string, style?: FormalListStyle | null): string {
  const trimmed = marker.trim();
  if (!trimmed) return '1.';
  if (style === 'bullet' || trimmed === '•' || trimmed === '-' || trimmed === '*') {
    return trimmed;
  }

  // Multi-level decimal: 1.1 or 1.1.
  const subMatch = trimmed.match(/^(\d+(?:\.\d+)*)\.(\d+)(\.?)$/);
  if (subMatch) {
    const nextNum = Number(subMatch[2]) + 1;
    return `${subMatch[1]}.${nextNum}${subMatch[3]}`;
  }

  // Decimal: 1. or 1)
  const decMatch = trimmed.match(/^(\d+)([.)])$/);
  if (decMatch) {
    return `${Number(decMatch[1]) + 1}${decMatch[2]}`;
  }

  // Roman
  if (style === 'roman_lower' || style === 'roman_upper') {
    const raw = trimmed.replace(/[.)]$/, '');
    const num = romanToNumber(raw);
    if (num > 0) {
      return `${numberToRoman(num + 1, style === 'roman_upper')}.`;
    }
  }

  // Alpha
  const alphaMatch = trimmed.match(/^([a-zA-Z])([.)])$/);
  if (alphaMatch) {
    const ch = alphaMatch[1];
    const isUpper = ch === ch.toUpperCase();
    const nextIdx = alphaToIndex(ch) + 1;
    return `${indexToAlpha(nextIdx, isUpper)}${alphaMatch[2]}`;
  }

  // Fallback roman check without style hint
  const romanRaw = trimmed.replace(/\.$/, '');
  if (/^[ivxlcdm]+$/i.test(romanRaw)) {
    const isUpper = romanRaw === romanRaw.toUpperCase();
    const num = romanToNumber(romanRaw);
    if (num > 0) return `${numberToRoman(num + 1, isUpper)}.`;
  }

  return trimmed;
}

function getDefaultStyleForIndentLevel(level: number): FormalListStyle {
  if (level <= 0) return 'decimal';
  if (level === 1) return 'alpha_lower';
  if (level === 2) return 'roman_lower';
  return 'decimal_sub';
}

function getLineRange(value: string, pos: number): { start: number; end: number } {
  const safePos = Math.max(0, Math.min(value.length, pos));
  const start = value.lastIndexOf('\n', safePos - 1) + 1;
  const nextNl = value.indexOf('\n', safePos);
  const end = nextNl === -1 ? value.length : nextNl;
  return { start, end };
}

/**
 * Counts consecutive sibling items at `targetIndent` above `lineIndex`
 * stopping whenever a shallower indent or blank line is encountered.
 */
function findSiblingNextIndex(
  lines: string[],
  lineIndex: number,
  targetIndent: number,
  targetStyle: FormalListStyle
): { nextIndex: number; parentPrefix: string } {
  let siblingCount = 0;
  let parentPrefix = '1';

  for (let i = lineIndex - 1; i >= 0; i--) {
    const raw = lines[i];
    if (!raw.trim()) break;
    const parsed = parseIndentedLine(raw);
    if (parsed.indentLevel < targetIndent) {
      // Found parent line
      const parentNumMatch = parsed.marker.match(/^(\d+(?:\.\d+)*)/);
      if (parentNumMatch) {
        parentPrefix = parentNumMatch[1];
      }
      break;
    }
    if (parsed.indentLevel === targetIndent && parsed.marker) {
      siblingCount += 1;
      // If matching style & first immediate sibling, we can directly derive index from it
      if (siblingCount === 1) {
        if (targetStyle === 'decimal') {
          const m = parsed.marker.match(/^(\d+)/);
          if (m) return { nextIndex: Number(m[1]) + 1, parentPrefix };
        } else if (targetStyle === 'alpha_lower' || targetStyle === 'alpha_upper') {
          const m = parsed.marker.match(/^([a-zA-Z])/);
          if (m) return { nextIndex: alphaToIndex(m[1]) + 1, parentPrefix };
        } else if (targetStyle === 'roman_lower' || targetStyle === 'roman_upper') {
          const rawRoman = parsed.marker.replace(/[.)]$/, '');
          const n = romanToNumber(rawRoman);
          if (n > 0) return { nextIndex: n + 1, parentPrefix };
        } else if (targetStyle === 'decimal_sub') {
          const m = parsed.marker.match(/^(\d+(?:\.\d+)*)\.(\d+)/);
          if (m) return { nextIndex: Number(m[2]) + 1, parentPrefix: m[1] };
        }
      }
    }
  }

  return { nextIndex: siblingCount + 1, parentPrefix };
}

/**
 * Applies a chosen numbering/bullet style to all lines covered by the current selection
 * (or inserts a starter marker if empty).
 */
export function applyFormalListStyle(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  style: FormalListStyle
): FormalEditResult {
  if (!value.trim()) {
    const starter = `${formatMarkerForStyle(style, 1, '1')} `;
    return {
      value: starter,
      selectionStart: starter.length,
      selectionEnd: starter.length,
    };
  }

  const firstRange = getLineRange(value, selectionStart);
  const lastRange = getLineRange(value, selectionEnd);
  const prefix = value.slice(0, firstRange.start);
  const selectedBlock = value.slice(firstRange.start, lastRange.end);
  const suffix = value.slice(lastRange.end);

  const prevLines = prefix ? prefix.slice(0, -1).split('\n') : [];
  let parentPrefix = '1';
  for (let i = prevLines.length - 1; i >= 0; i--) {
    const parsed = parseIndentedLine(prevLines[i]);
    const m = parsed.marker.match(/^(\d+(?:\.\d+)*)/);
    if (m) {
      parentPrefix = m[1];
      break;
    }
  }

  const blockLines = selectedBlock.split('\n');
  let itemIndex = 1;
  const transformed = blockLines.map((line) => {
    const parsed = parseIndentedLine(line);
    const cleanText = parsed.marker ? parsed.content : line.slice(parsed.rawIndent.length);
    const marker = formatMarkerForStyle(style, itemIndex, parentPrefix);
    itemIndex += 1;
    const indent = parsed.rawIndent;
    return cleanText ? `${indent}${marker} ${cleanText}` : `${indent}${marker} `;
  });

  const nextBlock = transformed.join('\n');
  const nextValue = prefix + nextBlock + suffix;
  const cursor = prefix.length + nextBlock.length;
  return {
    value: nextValue,
    selectionStart: cursor,
    selectionEnd: cursor,
  };
}

/**
 * Handles Enter key inside a numbered/bulleted list:
 * - Auto-continues numbering on the next line with the same indent level.
 * - If current line has only a marker and no text, exits list cleanly.
 * - Returns null if current line is not a list item (let browser perform default newline).
 */
export function handleFormalEnter(
  value: string,
  selectionStart: number,
  selectionEnd: number
): FormalEditResult | null {
  if (selectionStart !== selectionEnd) return null;
  const { start, end } = getLineRange(value, selectionStart);
  const currentLine = value.slice(start, end);
  const parsed = parseIndentedLine(currentLine);

  if (!parsed.marker) return null;

  const beforeCursorInLine = value.slice(start, selectionStart);
  const markerPrefixLen = parsed.rawIndent.length + parsed.marker.length;
  // If cursor is inside the indent/marker prefix itself, let default newline run
  if (beforeCursorInLine.length < markerPrefixLen) return null;

  // Empty list item -> exit list
  if (!parsed.content.trim()) {
    const nextValue = value.slice(0, start) + value.slice(end);
    return {
      value: nextValue,
      selectionStart: start,
      selectionEnd: start,
    };
  }

  const nextMarker = incrementMarker(parsed.marker, parsed.style);
  const insertion = `\n${parsed.rawIndent}${nextMarker} `;
  const nextValue = value.slice(0, selectionStart) + insertion + value.slice(selectionEnd);
  const nextPos = selectionStart + insertion.length;

  return {
    value: nextValue,
    selectionStart: nextPos,
    selectionEnd: nextPos,
  };
}

/**
 * Handles Tab (indent + sub-numbering) and Shift+Tab (outdent + parent numbering)
 * across one or multiple selected lines.
 */
export function handleFormalTab(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  shiftKey: boolean
): FormalEditResult {
  const firstRange = getLineRange(value, selectionStart);
  const lastRange = getLineRange(value, selectionEnd);

  const allLines = value.split('\n');
  const startLineIdx = value.slice(0, firstRange.start).split('\n').length - 1;
  const endLineIdx = value.slice(0, lastRange.start).split('\n').length - 1;

  const updatedLines = [...allLines];
  let firstDelta = 0;
  let totalDelta = 0;

  for (let idx = startLineIdx; idx <= endLineIdx; idx++) {
    const original = updatedLines[idx];
    const parsed = parseIndentedLine(original);

    const nextIndentLevel = shiftKey
      ? Math.max(0, parsed.indentLevel - 1)
      : Math.min(5, parsed.indentLevel + 1);

    if (nextIndentLevel === parsed.indentLevel) continue;

    const nextRawIndent = '\t'.repeat(nextIndentLevel);
    let nextLine: string;

    if (parsed.marker) {
      const nextStyle = getDefaultStyleForIndentLevel(nextIndentLevel);
      const { nextIndex, parentPrefix } = findSiblingNextIndex(
        updatedLines,
        idx,
        nextIndentLevel,
        nextStyle
      );
      const nextMarker = formatMarkerForStyle(nextStyle, nextIndex, parentPrefix);
      nextLine = parsed.content
        ? `${nextRawIndent}${nextMarker} ${parsed.content}`
        : `${nextRawIndent}${nextMarker} `;
    } else {
      const textBody = original.slice(parsed.rawIndent.length);
      nextLine = `${nextRawIndent}${textBody}`;
    }

    const delta = nextLine.length - original.length;
    if (idx === startLineIdx) firstDelta = delta;
    totalDelta += delta;
    updatedLines[idx] = nextLine;
  }

  const nextValue = updatedLines.join('\n');
  const nextStart = Math.max(firstRange.start, selectionStart + firstDelta);
  const nextEnd = Math.max(nextStart, selectionEnd + totalDelta);

  return {
    value: nextValue,
    selectionStart: Math.min(nextValue.length, nextStart),
    selectionEnd: Math.min(nextValue.length, nextEnd),
  };
}
