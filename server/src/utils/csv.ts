/** Escape one CSV cell, neutralising spreadsheet formula injection. */
function csvCell(value: unknown): string {
  const text = String(value ?? '');
  const looksNumeric = /^-?\d+(\.\d+)?$/.test(text);
  const unsafe = /^[=+@\t\r]/.test(text) || (text.startsWith('-') && !looksNumeric);
  return `"${(unsafe ? `'${text}` : text).replace(/"/g, '""')}"`;
}

/**
 * UTF-8 BOM + CRLF CSV with Arabic headers and Latin numerals supplied by the
 * caller. Every cell is quoted so dates, codes and numbers keep their shape.
 */
export function toCsv(headers: string[], rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
