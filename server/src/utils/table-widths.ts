// Shared helpers for proportional court-table column sizing across
// HTML preview, DOCX export, and PDF export.

const DEVANAGARI_COMBINING_RE = /[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962-\u0963]/g;

const SERIAL_HEADER_RE =
  /^(?:अ\.?\s*क्र\.?|अक्र\.?|अनु\.?\s*क्र\.?|अनुक्रमांक|क्र\.?|sr\.?\s*no\.?|sr\.?|s\.?\s*no\.?|sl\.?\s*no\.?|serial(?:\s*no\.?)?|no\.?|#)$/i;

const SERIAL_CELL_RE = /^\(?[0-9\u0966-\u096F]{1,4}[.)]?$/;

function normalizeCellText(value: string): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function visualLength(value: string): number {
  const lines = String(value || '').split(/\r?\n/);
  let maxLen = 0;
  for (const line of lines) {
    const cleaned = normalizeCellText(line).replace(DEVANAGARI_COMBINING_RE, '');
    if (cleaned.length > maxLen) maxLen = cleaned.length;
  }
  return maxLen;
}

export function isSerialNumberHeader(text: string): boolean {
  const normalized = normalizeCellText(text);
  if (!normalized || normalized.length > 12) return false;
  return SERIAL_HEADER_RE.test(normalized);
}

export function isSerialNumberColumn(rows: string[][], colIndex: number): boolean {
  if (!rows.length || colIndex < 0) return false;
  const header = normalizeCellText(rows[0]?.[colIndex] || '');
  const headerMatches = isSerialNumberHeader(header);

  const dataCells = rows
    .slice(1)
    .map((row) => normalizeCellText(row[colIndex] || ''))
    .filter((cell) => cell.length > 0);

  if (headerMatches) {
    if (dataCells.length === 0) return true;
    return dataCells.every((cell) => SERIAL_CELL_RE.test(cell));
  }

  // Fallback for tables without a standard header label: narrow column of 1-4 digit serials
  if (colIndex === 0 && header.length <= 10 && dataCells.length >= 1) {
    return dataCells.every((cell) => SERIAL_CELL_RE.test(cell));
  }

  return false;
}

export function normalizePercentages(values: number[]): number[] {
  const clean = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = clean.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return [];
  const raw = clean.map((v) => (v / total) * 100);
  const rounded = raw.map((v) => Math.max(4, Math.round(v)));
  const diff = 100 - rounded.reduce((sum, v) => sum + v, 0);
  if (diff !== 0) {
    let widestIdx = 0;
    for (let i = 1; i < rounded.length; i++) {
      if (rounded[i] > rounded[widestIdx]) widestIdx = i;
    }
    rounded[widestIdx] = Math.max(4, rounded[widestIdx] + diff);
  }
  return rounded;
}

export function computeTableColumnLayout(
  rows: string[][],
  explicitWidths?: number[],
): { percentages: number[]; serialCols: boolean[] } {
  const numCols = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (numCols <= 0) return { percentages: [], serialCols: [] };

  const serialCols = Array.from({ length: numCols }, (_, c) => isSerialNumberColumn(rows, c));

  if (numCols === 1) {
    return { percentages: [100], serialCols };
  }

  if (
    Array.isArray(explicitWidths) &&
    explicitWidths.length === numCols &&
    explicitWidths.every((v) => Number.isFinite(v) && v > 0)
  ) {
    return { percentages: normalizePercentages(explicitWidths), serialCols };
  }

  // Serial-number columns get a compact fixed share (~9-10% fits up to 4 digits + "अ.क्र" / "Sr. No." + padding).
  const serialPct = numCols >= 5 ? 8 : 10;
  let reserved = 0;
  const percentages = new Array<number>(numCols).fill(0);
  const flexIndices: number[] = [];

  for (let c = 0; c < numCols; c++) {
    if (serialCols[c]) {
      percentages[c] = serialPct;
      reserved += serialPct;
    } else {
      flexIndices.push(c);
    }
  }

  if (flexIndices.length === 0) {
    return { percentages: normalizePercentages(percentages), serialCols };
  }

  const remaining = Math.max(10, 100 - reserved);
  const weights = flexIndices.map((c) => {
    let maxLen = 0;
    for (const row of rows) {
      const len = visualLength(row[c] || '');
      if (len > maxLen) maxLen = len;
    }
    return Math.max(6, Math.min(48, maxLen));
  });

  const weightSum = weights.reduce((sum, w) => sum + w, 0);
  const minFlexPct = Math.min(12, Math.floor(remaining / flexIndices.length));

  const allocated = weights.map((w) => Math.max(minFlexPct, Math.round((w / weightSum) * remaining)));
  const allocatedDiff = remaining - allocated.reduce((sum, v) => sum + v, 0);
  if (allocatedDiff !== 0) {
    let widestPos = 0;
    for (let i = 1; i < allocated.length; i++) {
      if (allocated[i] > allocated[widestPos]) widestPos = i;
    }
    allocated[widestPos] = Math.max(minFlexPct, allocated[widestPos] + allocatedDiff);
  }

  flexIndices.forEach((colIdx, i) => {
    percentages[colIdx] = allocated[i];
  });

  return { percentages, serialCols };
}

export function distributeTotalWidth(percentages: number[], totalUnits: number): number[] {
  if (!percentages.length || totalUnits <= 0) return [];
  const rawSum = percentages.reduce((sum, p) => sum + (p > 0 ? p : 0), 0);
  if (rawSum <= 0) return [];

  const widths = percentages.map((p) => Math.max(1, Math.round((p / rawSum) * totalUnits)));
  const diff = totalUnits - widths.reduce((sum, w) => sum + w, 0);
  if (diff !== 0) {
    let widestIdx = 0;
    for (let i = 1; i < widths.length; i++) {
      if (widths[i] > widths[widestIdx]) widestIdx = i;
    }
    widths[widestIdx] = Math.max(1, widths[widestIdx] + diff);
  }
  return widths;
}

export function extractExplicitHtmlColumnWidths(tableHtml: string, numCols: number): number[] | undefined {
  if (numCols <= 0) return undefined;

  // 1. Check <colgroup><col style="width:..."></colgroup>
  const colgroupMatch = /<colgroup\b[^>]*>([\s\S]*?)<\/colgroup>/i.exec(tableHtml);
  if (colgroupMatch) {
    const colTags = colgroupMatch[1].match(/<col\b[^>]*>/gi) || [];
    if (colTags.length === numCols) {
      const parsed = colTags.map((tag) => {
        const pct = /width\s*[:=]\s*["']?\s*([\d.]+)\s*%/i.exec(tag);
        return pct ? parseFloat(pct[1]) : NaN;
      });
      if (parsed.every((v) => Number.isFinite(v) && v > 0)) return parsed;
    }
  }

  // 2. Check first row cells' explicit percentage widths
  const firstRowMatch = /<tr\b[^>]*>([\s\S]*?)<\/tr>/i.exec(tableHtml);
  if (firstRowMatch) {
    const cellOpenTags = firstRowMatch[1].match(/<(?:th|td)\b[^>]*>/gi) || [];
    if (cellOpenTags.length === numCols) {
      const parsed = cellOpenTags.map((tag) => {
        const pct = /width\s*[:=]\s*["']?\s*([\d.]+)\s*%/i.exec(tag);
        return pct ? parseFloat(pct[1]) : NaN;
      });
      if (parsed.every((v) => Number.isFinite(v) && v > 0)) return parsed;
    }
  }

  return undefined;
}
