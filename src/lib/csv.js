// Minimal CSV writer (RFC 4180 quoting). A UTF-8 BOM lets Excel read accents correctly.
const cell = (v) => {
  if (v == null) return '';
  const s = Array.isArray(v) ? v.join('; ') : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCSV(columns, rows) {
  const lines = [columns.join(',')];
  for (const r of rows) lines.push(columns.map((c) => cell(r[c])).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}
export const csvResponse = (body) => new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8' } });
