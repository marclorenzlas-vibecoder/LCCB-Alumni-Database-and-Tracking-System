// Zero-dependency Excel (.xlsx) and printable PDF report exporters

const escapeXml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const colIndexToLetter = (index) => {
  let letter = '';
  let n = index;
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
};

// Standard CRC32 table for ZIP generation
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

const createZipBytes = (files) => {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = typeof file.content === 'string' ? encoder.encode(file.content) : file.content;
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true);         // Version needed
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // Compression method: STORE (0)
    lv.setUint16(10, 0, true);         // Mod time
    lv.setUint16(12, 0, true);         // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + endRecord.length;
  const output = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, endRecord]) {
    output.set(part, pos);
    pos += part.length;
  }
  return output;
};

export const buildXlsxBytes = ({
  sheetName = 'Report',
  title = 'LCCB Alumni Report',
  subtitle = '',
  columns = [],
  rows = [],
  footerRow = null
}) => {
  const safeSheetName = String(sheetName || 'Report')
    .replace(/[\\/*?:[\]]/g, '')
    .slice(0, 31) || 'Report';

  const colWidths = columns.map((col) => {
    let maxLen = String(col.label || '').length;
    for (const row of rows) {
      const val = col.getValue ? col.getValue(row) : row[col.key];
      const len = String(val ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(48, Math.max(12, maxLen + 4));
  });

  const colsXml = colWidths
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const xmlRows = [];
  let rowIndex = 1;

  // Title row (style 1)
  xmlRows.push(
    `<row r="${rowIndex}" ht="24" customHeight="1"><c r="A${rowIndex}" t="inlineStr" s="1"><is><t>${escapeXml(title)}</t></is></c></row>`
  );
  rowIndex += 1;

  if (subtitle) {
    xmlRows.push(
      `<row r="${rowIndex}"><c r="A${rowIndex}" t="inlineStr" s="2"><is><t>${escapeXml(subtitle)}</t></is></c></row>`
    );
    rowIndex += 1;
  }

  // Blank spacer row
  rowIndex += 1;

  // Header row (style 3)
  const headerCells = columns
    .map((col, cIdx) => {
      const ref = `${colIndexToLetter(cIdx)}${rowIndex}`;
      return `<c r="${ref}" t="inlineStr" s="3"><is><t>${escapeXml(col.label)}</t></is></c>`;
    })
    .join('');
  xmlRows.push(`<row r="${rowIndex}" ht="22" customHeight="1">${headerCells}</row>`);
  rowIndex += 1;

  // Data rows (style 4)
  for (const row of rows) {
    const cells = columns
      .map((col, cIdx) => {
        const ref = `${colIndexToLetter(cIdx)}${rowIndex}`;
        const rawVal = col.getValue ? col.getValue(row) : row[col.key];
        if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
          return `<c r="${ref}" s="4"><v>${rawVal}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr" s="4"><is><t>${escapeXml(rawVal ?? '')}</t></is></c>`;
      })
      .join('');
    xmlRows.push(`<row r="${rowIndex}">${cells}</row>`);
    rowIndex += 1;
  }

  // Optional overall summary footer row (style 5)
  if (footerRow) {
    const footerCells = columns
      .map((col, cIdx) => {
        const ref = `${colIndexToLetter(cIdx)}${rowIndex}`;
        const rawVal = footerRow[col.key];
        if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
          return `<c r="${ref}" s="5"><v>${rawVal}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr" s="5"><is><t>${escapeXml(rawVal ?? '')}</t></is></c>`;
      })
      .join('');
    xmlRows.push(`<row r="${rowIndex}" ht="22" customHeight="1">${footerCells}</row>`);
  }

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${xmlRows.join('')}</sheetData>
</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FF0F2C6E"/><name val="Calibri"/></font>
    <font><sz val="10"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="6">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${escapeXml(safeSheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  return createZipBytes([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    { name: 'xl/worksheets/sheet1.xml', content: sheetXml }
  ]);
};

export const exportToExcelXlsx = ({
  filename = 'lccb-report.xlsx',
  sheetName = 'Report',
  title = 'LCCB Alumni Report',
  subtitle = '',
  columns = [],
  rows = [],
  footerRow = null
}) => {
  const bytes = buildXlsxBytes({ sheetName, title, subtitle, columns, rows, footerRow });
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const exportToPrintablePdf = ({
  title = 'LCCB Alumni Report',
  subtitle = '',
  scopeLabel = 'System-Wide',
  summaryCards = [],
  columns = [],
  rows = [],
  footerRow = null
}) => {
  const win = window.open('', '_blank', 'width=1120,height=800');
  if (!win) {
    return false;
  }

  const summaryHtml = summaryCards.length > 0
    ? `<div class="summary-grid">${summaryCards
        .map(
          (card) => `
            <div class="summary-card">
              <div class="summary-label">${escapeHtml(card.label)}</div>
              <div class="summary-value">${escapeHtml(card.value)}</div>
            </div>`
        )
        .join('')}</div>`
    : '';

  const headerHtml = columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
  const bodyHtml = rows.length > 0
    ? rows
        .map((row) => {
          const tds = columns
            .map((c) => {
              const val = c.getValue ? c.getValue(row) : row[c.key];
              return `<td>${escapeHtml(val ?? '—')}</td>`;
            })
            .join('');
          return `<tr>${tds}</tr>`;
        })
        .join('')
    : `<tr><td colspan="${columns.length}" style="text-align:center;color:#64748b;padding:24px;">No records found for the selected filters.</td></tr>`;

  const footerHtml = footerRow
    ? `<tfoot><tr class="summary-total-row">${columns
        .map((c) => `<td>${escapeHtml(footerRow[c.key] ?? '')}</td>`)
        .join('')}</tr></tfoot>`
    : '';

  const generatedAt = new Date().toLocaleString();

  win.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)} — LCCB Alumni Portal</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 28px;
      background: #ffffff;
    }
    .report-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 3px solid #1e3a8a;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }
    .school-name {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #1d4ed8;
      margin-bottom: 4px;
    }
    h1 {
      font-size: 22px;
      margin: 0 0 4px 0;
      color: #0f172a;
    }
    .subtitle {
      font-size: 12px;
      color: #475569;
      margin: 0;
    }
    .meta {
      text-align: right;
      font-size: 11px;
      color: #475569;
      line-height: 1.5;
    }
    .scope-pill {
      display: inline-block;
      background: #eff6ff;
      color: #1e40af;
      border: 1px solid #bfdbfe;
      border-radius: 999px;
      padding: 2px 10px;
      font-weight: 700;
      font-size: 10px;
      margin-bottom: 4px;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
      gap: 10px;
      margin-bottom: 18px;
    }
    .summary-card {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px 14px;
      background: #f8fafc;
    }
    .summary-label {
      font-size: 11px;
      color: #64748b;
      font-weight: 600;
    }
    .summary-value {
      font-size: 20px;
      font-weight: 800;
      color: #0f172a;
      margin-top: 2px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
    }
    thead { display: table-header-group; }
    th {
      background: #1e3a8a;
      color: #ffffff;
      text-align: left;
      padding: 8px 10px;
      font-weight: 700;
      border: 1px solid #1e3a8a;
    }
    td {
      padding: 7px 10px;
      border: 1px solid #e2e8f0;
      vertical-align: top;
      color: #1e293b;
    }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tfoot tr.summary-total-row td {
      background: #eff6ff;
      color: #0f172a;
      font-weight: 800;
      border-top: 2px solid #1e3a8a;
    }
    .footer {
      margin-top: 18px;
      font-size: 10px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
    @media print {
      body { padding: 12px; }
      @page { size: landscape; margin: 12mm; }
    }
  </style>
</head>
<body>
  <div class="report-header">
    <div>
      <div class="school-name">La Consolacion College Bacolod · Alumni Tracking System</div>
      <h1>${escapeHtml(title)}</h1>
      <p class="subtitle">${escapeHtml(subtitle)}</p>
    </div>
    <div class="meta">
      <div class="scope-pill">${escapeHtml(scopeLabel)}</div>
      <div>Generated: ${escapeHtml(generatedAt)}</div>
      <div>Total Records: ${rows.length.toLocaleString()}</div>
    </div>
  </div>
  ${summaryHtml}
  <table>
    <thead><tr>${headerHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
    ${footerHtml}
  </table>
  <div class="footer">
    <span>LCCB Alumni Office · Official Generated Report</span>
    <span>${escapeHtml(title)}</span>
  </div>
  <script>
    window.onload = function () {
      setTimeout(function () { window.print(); }, 250);
    };
  </script>
</body>
</html>`);
  win.document.close();
  return true;
};
