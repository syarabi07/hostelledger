'use strict';
(() => {
  /* Lazy-loaded Excel (.xlsx) & CSV import/export engine for Hostel Ledger. */
  const cleanCtrl = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const xmlText = (v) => cleanCtrl(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const xmlAttr = (v) => xmlText(v).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const xmlFormula = (v) => cleanCtrl(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function excelCol(index) {
    let n = index + 1, out = '';
    while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
    return out;
  }
  const excelDateSerial = (key) => { const [y, m, d] = key.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5); };

  function makeSharedStrings() {
    const map = new Map();
    const list = [];
    let totalCount = 0;
    const add = (value) => {
      totalCount++;
      const str = cleanCtrl(value);
      const key = `s:${str}`;
      if (map.has(key)) return map.get(key);
      const idx = list.length;
      map.set(key, idx);
      const needsPreserve = /^\s|\s$/.test(str);
      list.push(`<si><t${needsPreserve ? ' xml:space="preserve"' : ''}>${xmlText(str)}</t></si>`);
      return idx;
    };
    const addTitle = (sheetTitle, periodLabel) => {
      totalCount++;
      const sub = `  |  ${sheetTitle}  ·  ${periodLabel}`;
      const key = `t:${sub}`;
      if (map.has(key)) return map.get(key);
      const idx = list.length;
      map.set(key, idx);
      list.push(
        `<si>` +
          `<r><rPr><b/><sz val="15"/><color rgb="FF0F172A"/><rFont val="Segoe UI"/><family val="2"/></rPr><t>Hostel Ledger</t></r>` +
          `<r><rPr><sz val="10"/><color rgb="FF64748B"/><rFont val="Segoe UI"/><family val="2"/></rPr><t xml:space="preserve">${xmlText(sub)}</t></r>` +
        `</si>`
      );
      return idx;
    };
    const toXml = () =>
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${totalCount}" uniqueCount="${list.length}">${list.join('')}</sst>`;
    return { add, addTitle, toXml };
  }

  const excelBlankCell = (ref, style) => `<c r="${ref}" s="${style}"/>`;
  const excelStringCell = (sst, ref, value, style) => {
    const s = cleanCtrl(value);
    if (!s) return `<c r="${ref}" s="${style}"/>`;
    return `<c r="${ref}" s="${style}" t="s"><v>${sst.add(s)}</v></c>`;
  };
  const excelRichCell = (ref, sstIndex, style) => `<c r="${ref}" s="${style}" t="s"><v>${sstIndex}</v></c>`;
  const excelNumberCell = (ref, value, style, round3) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return `<c r="${ref}" s="${style}"/>`;
    return `<c r="${ref}" s="${style}"><v>${String(round3(numeric))}</v></c>`;
  };
  const excelFormulaCell = (ref, formula, cachedValue, style, round3, isText = false) => {
    if (isText) return `<c r="${ref}" s="${style}" t="str"><f>${xmlFormula(formula)}</f><v>${xmlText(cachedValue)}</v></c>`;
    const numeric = Number(cachedValue);
    const v = Number.isFinite(numeric) ? String(round3(numeric)) : '0';
    return `<c r="${ref}" s="${style}"><f>${xmlFormula(formula)}</f><v>${v}</v></c>`;
  };
  const excelRow = (number, cells, height = 20) => `<row r="${number}" ht="${height}" customHeight="1">${cells.filter(Boolean).join('')}</row>`;

  /* Fonts (0..8): stark editorial Segoe UI hierarchy matching excel.pdf */
  const FONTS = [
    /* 0: body regular */       '<font><sz val="9.5"/><color rgb="FF1E293B"/><name val="Segoe UI"/><family val="2"/></font>',
    /* 1: title fallback */     '<font><b/><sz val="14"/><color rgb="FF0F172A"/><name val="Segoe UI"/><family val="2"/></font>',
    /* 2: section overline */   '<font><b/><sz val="8"/><color rgb="FF64748B"/><name val="Segoe UI"/><family val="2"/></font>',
    /* 3: bold dark header */   '<font><b/><sz val="9.5"/><color rgb="FF0F172A"/><name val="Segoe UI"/><family val="2"/></font>',
    /* 4: muted slate */        '<font><sz val="9.5"/><color rgb="FF64748B"/><name val="Segoe UI"/><family val="2"/></font>',
    /* 5: negative crimson */   '<font><b/><sz val="9.5"/><color rgb="FFB91C1C"/><name val="Segoe UI"/><family val="2"/></font>',
    /* 6: positive emerald */   '<font><b/><sz val="9.5"/><color rgb="FF047857"/><name val="Segoe UI"/><family val="2"/></font>',
    /* 7: KPI period bold */    '<font><b/><sz val="10.5"/><color rgb="FF0F172A"/><name val="Segoe UI"/><family val="2"/></font>',
    /* 8: KPI value large */    '<font><b/><sz val="14"/><color rgb="FF0F172A"/><name val="Segoe UI"/><family val="2"/></font>',
    /* 9: KPI value negative */ '<font><b/><sz val="14"/><color rgb="FFB91C1C"/><name val="Segoe UI"/><family val="2"/></font>'
  ];

  /* Fills (0..1): 0 and 1 are required by OOXML; crisp white/clean design needs no loud colored fills */
  const FILLS = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>'
  ];

  /* Borders (0..5): crisp black title bar & accounting rules + subtle hairline row dividers */
  const BORDERS = [
    /* 0: none */                 '<border><left/><right/><top/><bottom/><diagonal/></border>',
    /* 1: title top bar+rule */   '<border><left/><right/><top style="thick"><color rgb="FF111827"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>',
    /* 2: header medium rule */   '<border><left/><right/><top/><bottom style="medium"><color rgb="FF111827"/></bottom><diagonal/></border>',
    /* 3: data row hairline */    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border>',
    /* 4: totals accounting */    '<border><left/><right/><top style="thin"><color rgb="FF111827"/></top><bottom style="medium"><color rgb="FF111827"/></bottom><diagonal/></border>',
    /* 5: kpi bottom divider */   '<border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>'
  ];

  const { ST, XLSX_STYLES } = (() => {
    const list = [];
    const def = (numFmtId, fontId, fillId, borderId, h = 'left', v = 'center', wrap = false) => {
      list.push({ numFmtId, fontId, fillId, borderId, h, v, wrap });
      return list.length - 1;
    };
    const ST = {
      /* 0 must be default Normal style */
      normal:       def(0, 0, 0, 0, 'left', 'bottom'),
      title:        def(0, 1, 0, 1, 'left', 'center'),
      band:         def(0, 2, 0, 0, 'left', 'bottom'),
      hdrLeft:      def(0, 3, 0, 2, 'left', 'center'),
      hdrRight:     def(0, 3, 0, 2, 'right', 'center'),
      dayMuted:     def(0, 4, 0, 3, 'left', 'center'),
      dateLeft:     def(164, 0, 0, 3, 'left', 'center'),
      numBlank:     def(165, 0, 0, 3, 'right', 'center'),
      numBlankBold: def(165, 3, 0, 3, 'right', 'center'),
      numDash:      def(166, 0, 0, 3, 'right', 'center'),
      numDashMuted: def(166, 4, 0, 3, 'right', 'center'),
      balZero:      def(167, 3, 0, 3, 'right', 'center'),
      balNeg:       def(167, 5, 0, 3, 'right', 'center'),
      balPos:       def(167, 6, 0, 3, 'right', 'center'),
      txtLeft:      def(0, 0, 0, 3, 'left', 'center'),
      txtBold:      def(0, 3, 0, 3, 'left', 'center'),
      txtMuted:     def(0, 4, 0, 3, 'left', 'center'),
      statDue:      def(0, 5, 0, 3, 'left', 'center'),
      statCredit:   def(0, 6, 0, 3, 'left', 'center'),
      statSettled:  def(0, 4, 0, 3, 'left', 'center'),
      emptyMsg:     def(0, 4, 0, 3, 'center', 'center'),
      totLabel:     def(0, 3, 0, 4, 'left', 'center'),
      totBlank:     def(0, 3, 0, 4, 'left', 'center'),
      totNum:       def(167, 3, 0, 4, 'right', 'center'),
      totDash:      def(166, 3, 0, 4, 'right', 'center'),
      totNumNeg:    def(167, 5, 0, 4, 'right', 'center'),
      kpiLabel:     def(0, 2, 0, 0, 'left', 'bottom'),
      kpiPeriod:    def(0, 7, 0, 5, 'left', 'center'),
      kpiMoney:     def(168, 8, 0, 5, 'left', 'center'),
      kpiMoneyNeg:  def(168, 9, 0, 5, 'left', 'center'),
      kpiMeals:     def(167, 8, 0, 5, 'left', 'center')
    };

    const xfs = list.map((s, idx) => {
      if (idx === 0) return '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>';
      const align = `<alignment horizontal="${s.h}" vertical="${s.v}"${s.wrap ? ' wrapText="1"' : ''}/>`;
      return `<xf numFmtId="${s.numFmtId}" fontId="${s.fontId}" fillId="${s.fillId}" borderId="${s.borderId}" xfId="0"${s.numFmtId ? ' applyNumberFormat="1"' : ''}${s.fontId ? ' applyFont="1"' : ''}${s.fillId ? ' applyFill="1"' : ''}${s.borderId ? ' applyBorder="1"' : ''} applyAlignment="1">${align}</xf>`;
    }).join('');

    const numFmts = '<numFmts count="5">' +
      '<numFmt numFmtId="164" formatCode="d-mmm"/>' +
      '<numFmt numFmtId="165" formatCode="#,##0.00;-#,##0.00;"/>' +
      '<numFmt numFmtId="166" formatCode="#,##0.00;-#,##0.00;&quot;–&quot;"/>' +
      '<numFmt numFmtId="167" formatCode="#,##0.00;-#,##0.00;&quot;0.00&quot;"/>' +
      '<numFmt numFmtId="168" formatCode="&quot;৳ &quot;#,##0.00;-&quot;৳ &quot;#,##0.00;&quot;৳ 0.00&quot;"/>' +
      '</numFmts>';

    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      numFmts +
      `<fonts count="${FONTS.length}">${FONTS.join('')}</fonts>` +
      `<fills count="${FILLS.length}">${FILLS.join('')}</fills>` +
      `<borders count="${BORDERS.length}">${BORDERS.join('')}</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${list.length}">${xfs}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `<dxfs count="0"/>` +
      `<tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>` +
      `</styleSheet>`;

    return { ST, XLSX_STYLES: xml };
  })();

  function buildXlsxZip(files) {
    const encoder = new TextEncoder();
    const crcTable = buildXlsxZip.crcTable || (buildXlsxZip.crcTable = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      return c >>> 0;
    }));
    const crc32 = (bytes) => {
      let crc = 0xFFFFFFFF;
      for (const b of bytes) crc = crcTable[(crc ^ b) & 0xFF] ^ (crc >>> 8);
      return (crc ^ 0xFFFFFFFF) >>> 0;
    };
    const now = new Date();
    const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xFFFF;
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    const localParts = [], centralParts = [];
    let offset = 0;
    for (const [name, content] of Object.entries(files)) {
      const nameBytes = encoder.encode(name), data = encoder.encode(content), crc = crc32(data);
      const local = new Uint8Array(30 + nameBytes.length), lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034B50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true); lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true); lv.setUint16(28, 0, true); local.set(nameBytes, 30);
      localParts.push(local, data);
      const central = new Uint8Array(46 + nameBytes.length), cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014B50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0x20, true); cv.setUint32(42, offset, true);
      central.set(nameBytes, 46); centralParts.push(central);
      offset += local.length + data.length;
    }
    const centralSize = centralParts.reduce((n, p) => n + p.length, 0);
    const end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054B50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
    ev.setUint16(8, centralParts.length, true); ev.setUint16(10, centralParts.length, true);
    ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
    const total = offset + centralSize + end.length, out = new Uint8Array(total);
    let at = 0;
    for (const part of [...localParts, ...centralParts, end]) { out.set(part, at); at += part.length; }
    return out;
  }

  function makeDailyLogSheet(ctx, s, sst) {
    const members = ctx.getState().members;
    const n = members.length;
    const firstMealIdx = 2, lastMealIdx = 2 + n - 1, dayTotalIdx = 2 + n;
    const firstDepIdx = 3 + n, extraIdx = 3 + 2 * n, depTotalIdx = 4 + 2 * n;
    const expenseIdx = 5 + 2 * n, wdIdx = 6 + 2 * n, takenByIdx = 7 + 2 * n, balanceIdx = 8 + 2 * n;
    const totalCols = balanceIdx + 1;
    const endCol = excelCol(totalCols - 1);
    const dayTotalCol = excelCol(dayTotalIdx);
    const firstDepCol = excelCol(firstDepIdx), extraCol = excelCol(extraIdx), depTotalCol = excelCol(depTotalIdx);
    const expenseCol = excelCol(expenseIdx), wdCol = excelCol(wdIdx), balanceCol = excelCol(balanceIdx);

    const headers = [
      'Day', 'Date',
      ...members.map((m) => m.name), 'Day Total',
      ...members.map((m) => m.name), 'Extra',
      'Total Deposit', 'Expense', 'Withdrawals', 'Taken By', 'Balance'
    ];
    const firstDataRow = 5, lastDataRow = 4 + s.daily.length, totalRow = lastDataRow + 1;
    const merges = [
      `A1:${endCol}1`,
      'A3:B3',
      ...(firstMealIdx < dayTotalIdx ? [`C3:${dayTotalCol}3`] : []),
      ...(firstDepIdx < extraIdx ? [`${firstDepCol}3:${extraCol}3`] : []),
      `${depTotalCol}3:${endCol}3`,
      `A${totalRow}:B${totalRow}`
    ];

    const titleIdx = sst.addTitle('Daily Log', ctx.periodLabel());
    const rows = [];
    rows.push(excelRow(1, Array.from({ length: totalCols }, (_, i) => i === 0 ? excelRichCell('A1', titleIdx, ST.title) : excelBlankCell(`${excelCol(i)}1`, ST.title)), 34));
    rows.push(`<row r="2" ht="10" customHeight="1"/>`);
    rows.push(excelRow(3, Array.from({ length: totalCols }, (_, i) => {
      const ref = `${excelCol(i)}3`;
      if (i === 0) return excelStringCell(sst, ref, 'PERIOD', ST.band);
      if (i === 2) return excelStringCell(sst, ref, 'MEALS', ST.band);
      if (i === firstDepIdx) return excelStringCell(sst, ref, 'DEPOSITS (৳)', ST.band);
      if (i === depTotalIdx) return excelStringCell(sst, ref, 'CASH FLOW SUMMARY (৳)', ST.band);
      return '';
    }), 18));

    rows.push(excelRow(4, headers.map((h, i) => {
      const st = (i <= 1 || i === takenByIdx) ? ST.hdrLeft : ST.hdrRight;
      return excelStringCell(sst, `${excelCol(i)}4`, h, st);
    }), 24));

    s.daily.forEach((d, i) => {
      const r = firstDataRow + i;
      const e = ctx.getEntry(d.date), cells = [];
      cells.push(excelStringCell(sst, `A${r}`, `Day ${i + 1}`, ST.dayMuted));
      cells.push(excelNumberCell(`B${r}`, excelDateSerial(d.date), ST.dateLeft, ctx.round3));

      let col = firstMealIdx;
      members.forEach((m) => {
        const v = ctx.nonNegative(e.meals[m.id]);
        cells.push(v ? excelNumberCell(`${excelCol(col)}${r}`, v, ST.numBlank, ctx.round3) : excelBlankCell(`${excelCol(col)}${r}`, ST.numBlank));
        col++;
      });
      const mealFormula = n > 0 ? `SUM(C${r}:${excelCol(lastMealIdx)}${r})` : '0';
      cells.push(excelFormulaCell(`${dayTotalCol}${r}`, mealFormula, d.meals, ST.numBlankBold, ctx.round3)); col++;

      members.forEach((m) => {
        const v = ctx.nonNegative(e.deposits[m.id]);
        cells.push(v ? excelNumberCell(`${excelCol(col)}${r}`, v, ST.numBlank, ctx.round3) : excelBlankCell(`${excelCol(col)}${r}`, ST.numBlank));
        col++;
      });
      cells.push(e.extra ? excelNumberCell(`${extraCol}${r}`, e.extra, ST.numBlank, ctx.round3) : excelBlankCell(`${extraCol}${r}`, ST.numBlank)); col++;

      const depFormula = `SUM(${firstDepCol}${r}:${extraCol}${r})`;
      cells.push(excelFormulaCell(`${depTotalCol}${r}`, depFormula, d.deposits, ST.numDash, ctx.round3)); col++;
      cells.push(excelNumberCell(`${expenseCol}${r}`, e.expense, ST.numDash, ctx.round3)); col++;
      cells.push(excelNumberCell(`${wdCol}${r}`, e.cashTaken, ST.numDash, ctx.round3)); col++;

      const takerNames = e.withdrawals.map((w) => members.find((m) => m.id === w.takenBy)?.name || 'Shared / other');
      cells.push(takerNames.length ? excelStringCell(sst, `${excelCol(takenByIdx)}${r}`, takerNames.join('; '), ST.txtLeft) : excelBlankCell(`${excelCol(takenByIdx)}${r}`, ST.txtLeft)); col++;

      const balFormula = i === 0 ? `${depTotalCol}${r}-${expenseCol}${r}-${wdCol}${r}` : `${balanceCol}${r - 1}+${depTotalCol}${r}-${expenseCol}${r}-${wdCol}${r}`;
      const balSt = d.balance < 0 ? ST.balNeg : ST.balZero;
      cells.push(excelFormulaCell(`${balanceCol}${r}`, balFormula, d.balance, balSt, ctx.round3));
      rows.push(excelRow(r, cells, 20));
    });

    const totalCells = [excelStringCell(sst, `A${totalRow}`, 'Total', ST.totLabel), excelBlankCell(`B${totalRow}`, ST.totBlank)];
    for (let c = firstMealIdx; c <= dayTotalIdx; c++) {
      const colL = excelCol(c);
      const val = c === dayTotalIdx ? s.totalMeals : s.memberTotals[members[c - firstMealIdx].id].meals;
      totalCells.push(excelFormulaCell(`${colL}${totalRow}`, `SUM(${colL}${firstDataRow}:${colL}${lastDataRow})`, val, ST.totNum, ctx.round3));
    }
    for (let c = firstDepIdx; c <= wdIdx; c++) {
      const colL = excelCol(c);
      let val = 0;
      if (c < extraIdx) val = s.memberTotals[members[c - firstDepIdx].id].deposits;
      else if (c === extraIdx) val = s.totalExtra;
      else if (c === depTotalIdx) val = s.totalDeposits;
      else if (c === expenseIdx) val = s.totalExpense;
      else if (c === wdIdx) val = s.totalCashTaken;
      totalCells.push(excelFormulaCell(`${colL}${totalRow}`, `SUM(${colL}${firstDataRow}:${colL}${lastDataRow})`, val, c === extraIdx ? ST.totDash : ST.totNum, ctx.round3));
    }
    totalCells.push(excelBlankCell(`${excelCol(takenByIdx)}${totalRow}`, ST.totBlank));
    const finalBalSt = s.balanceInHand < 0 ? ST.totNumNeg : ST.totNum;
    totalCells.push(excelFormulaCell(`${balanceCol}${totalRow}`, `${depTotalCol}${totalRow}-${expenseCol}${totalRow}-${wdCol}${totalRow}`, s.balanceInHand, finalBalSt, ctx.round3));
    rows.push(excelRow(totalRow, totalCells, 24));

    const widths = [10, 11, ...members.map((m) => Math.max(10.5, Math.min(16, m.name.length + 3))), 11.5, ...members.map((m) => Math.max(11.5, Math.min(16, m.name.length + 3))), 10.5, 14.5, 13.5, 13.5, 14, 14.5];
    const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    const mergeXml = `<mergeCells count="${merges.length}">${merges.map((r) => `<mergeCell ref="${r}"/>`).join('')}</mergeCells>`;
    return {
      xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${endCol}${totalRow}"/><sheetViews><sheetView tabSelected="1" showGridLines="0" workbookViewId="0"><pane xSplit="2" ySplit="4" topLeftCell="C5" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="C5" sqref="C5"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${cols}</cols><sheetData>${rows.join('')}</sheetData>${mergeXml}<pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/></worksheet>`,
      refs: { firstMealIdx, dayTotalIdx, firstDepIdx, extraIdx, depTotalIdx, expenseIdx, wdIdx, balanceIdx, totalRow }
    };
  }

  function makeMemberSummarySheet(ctx, s, dailyRefs, sst) {
    const members = ctx.getState().members;
    const n = members.length;
    const dlTotalRow = dailyRefs.totalRow;
    const dlMealCol = excelCol(dailyRefs.dayTotalIdx);
    const dlExpCol = excelCol(dailyRefs.expenseIdx);
    const dlBalCol = excelCol(dailyRefs.balanceIdx);
    const dlExtraCol = excelCol(dailyRefs.extraIdx);

    const kpiLabelRow = 3, kpiValRow = 4, bandRow = 6, hdrRow = 7, firstRow = 8, sharedRow = 8 + n, totalRow = 9 + n;
    const wdBandRow = totalRow + 3;
    const wdHdrRow = totalRow + 4;
    const wdFirstRow = totalRow + 5;

    // Collect all withdrawals for this period
    const allWd = [];
    ctx.periodDays().forEach((date, index) => {
      const e = ctx.getEntry(date);
      (e.withdrawals || []).forEach((w) => {
        const taker = members.find((m) => m.id === w.takenBy)?.name || 'Shared / other';
        allWd.push({ date, dayIndex: index + 1, amount: w.amount, taker });
      });
    });

    const hasWdRows = allWd.length > 0;
    const wdLastDataRow = hasWdRows ? (wdFirstRow + allWd.length - 1) : wdFirstRow;
    const wdTotalRow = hasWdRows ? (wdLastDataRow + 1) : (wdFirstRow + 1);
    const wdRangeD = `$D$${wdFirstRow}:$D$${wdLastDataRow}`;
    const wdRangeC = `$C$${wdFirstRow}:$C$${wdLastDataRow}`;
    const titleIdx = sst.addTitle('Member Summary', ctx.periodLabel());

    const rows = [
      excelRow(1, Array.from({ length: 8 }, (_, i) => i === 0 ? excelRichCell('A1', titleIdx, ST.title) : excelBlankCell(`${excelCol(i)}1`, ST.title)), 34),
      `<row r="2" ht="12" customHeight="1"/>`,
      excelRow(kpiLabelRow, [
        excelStringCell(sst, `A${kpiLabelRow}`, 'PERIOD', ST.kpiLabel),
        excelStringCell(sst, `B${kpiLabelRow}`, 'MEAL RATE', ST.kpiLabel),
        excelStringCell(sst, `D${kpiLabelRow}`, 'TOTAL EXPENSE', ST.kpiLabel),
        excelStringCell(sst, `F${kpiLabelRow}`, 'CASH IN HAND', ST.kpiLabel),
        excelStringCell(sst, `H${kpiLabelRow}`, 'TOTAL MEALS', ST.kpiLabel)
      ], 18),
      excelRow(kpiValRow, [
        excelStringCell(sst, `A${kpiValRow}`, ctx.periodLabel(), ST.kpiPeriod),
        excelFormulaCell(`B${kpiValRow}`, `IF('Daily Log'!${dlMealCol}${dlTotalRow}>0,'Daily Log'!${dlExpCol}${dlTotalRow}/'Daily Log'!${dlMealCol}${dlTotalRow},0)`, s.mealRate, ST.kpiMoney, ctx.round3),
        excelBlankCell(`C${kpiValRow}`, ST.kpiMoney),
        excelFormulaCell(`D${kpiValRow}`, `'Daily Log'!${dlExpCol}${dlTotalRow}`, s.totalExpense, ST.kpiMoney, ctx.round3),
        excelBlankCell(`E${kpiValRow}`, ST.kpiMoney),
        excelFormulaCell(`F${kpiValRow}`, `'Daily Log'!${dlBalCol}${dlTotalRow}`, s.balanceInHand, s.balanceInHand < 0 ? ST.kpiMoneyNeg : ST.kpiMoney, ctx.round3),
        excelBlankCell(`G${kpiValRow}`, s.balanceInHand < 0 ? ST.kpiMoneyNeg : ST.kpiMoney),
        excelFormulaCell(`H${kpiValRow}`, `'Daily Log'!${dlMealCol}${dlTotalRow}`, s.totalMeals, ST.kpiMeals, ctx.round3)
      ], 28),
      `<row r="5" ht="14" customHeight="1"/>`,
      excelRow(bandRow, [
        excelStringCell(sst, `A${bandRow}`, 'MEMBER', ST.band),
        excelStringCell(sst, `B${bandRow}`, 'MEALS & COST', ST.band),
        excelStringCell(sst, `D${bandRow}`, 'DEPOSITS & WITHDRAWALS (৳)', ST.band),
        excelStringCell(sst, `H${bandRow}`, 'SETTLEMENT', ST.band)
      ], 18),
      excelRow(hdrRow, [
        excelStringCell(sst, `A${hdrRow}`, 'Member', ST.hdrLeft),
        excelStringCell(sst, `B${hdrRow}`, 'Meals', ST.hdrRight),
        excelStringCell(sst, `C${hdrRow}`, 'Meal Cost (৳)', ST.hdrRight),
        excelStringCell(sst, `D${hdrRow}`, 'Deposited (৳)', ST.hdrRight),
        excelStringCell(sst, `E${hdrRow}`, 'Withdrawn (৳)', ST.hdrRight),
        excelStringCell(sst, `F${hdrRow}`, 'Net Paid (৳)', ST.hdrRight),
        excelStringCell(sst, `G${hdrRow}`, 'Balance (৳)', ST.hdrRight),
        excelStringCell(sst, `H${hdrRow}`, 'Status', ST.hdrLeft)
      ], 24)
    ];

    members.forEach((m, i) => {
      const r = firstRow + i;
      const t = s.memberTotals[m.id], st = ctx.statusFor(t.balance);
      const mCol = excelCol(dailyRefs.firstMealIdx + i);
      const dCol = excelCol(dailyRefs.firstDepIdx + i);
      const balSt = t.balance < -0.005 ? ST.balNeg : t.balance > 0.005 ? ST.balPos : ST.balZero;
      const stStyle = st.cls === 'owing' ? ST.statDue : st.cls === 'credit' ? ST.statCredit : ST.statSettled;
      const statusFormula = `IF(ROUND(G${r},2)<0,"Due to mess",IF(ROUND(G${r},2)>0,"Credit with mess","Settled"))`;

      rows.push(excelRow(r, [
        excelStringCell(sst, `A${r}`, m.name, ST.txtBold),
        excelFormulaCell(`B${r}`, `'Daily Log'!${mCol}${dlTotalRow}`, t.meals, ST.numDash, ctx.round3),
        excelFormulaCell(`C${r}`, `B${r}*$B$${kpiValRow}`, t.cost, ST.numDash, ctx.round3),
        excelFormulaCell(`D${r}`, `'Daily Log'!${dCol}${dlTotalRow}`, t.deposits, ST.numDash, ctx.round3),
        hasWdRows
          ? excelFormulaCell(`E${r}`, `SUMIF(${wdRangeD},A${r},${wdRangeC})`, t.cashTaken, ST.numDash, ctx.round3)
          : excelNumberCell(`E${r}`, 0, ST.numDash, ctx.round3),
        excelFormulaCell(`F${r}`, `D${r}-E${r}`, t.netPaid, ST.numDash, ctx.round3),
        excelFormulaCell(`G${r}`, `F${r}-C${r}`, t.balance, balSt, ctx.round3),
        excelFormulaCell(`H${r}`, statusFormula, st.label, stStyle, ctx.round3, true)
      ], 22));
    });

    const sharedNet = ctx.round3(s.totalExtra - s.sharedCashTaken);
    const shBalSt = sharedNet < -0.005 ? ST.balNeg : sharedNet > 0.005 ? ST.balPos : ST.numDashMuted;
    rows.push(excelRow(sharedRow, [
      excelStringCell(sst, `A${sharedRow}`, 'Extra (Shared Pool)', ST.txtMuted),
      excelNumberCell(`B${sharedRow}`, 0, ST.numDashMuted, ctx.round3),
      excelNumberCell(`C${sharedRow}`, 0, ST.numDashMuted, ctx.round3),
      excelFormulaCell(`D${sharedRow}`, `'Daily Log'!${dlExtraCol}${dlTotalRow}`, s.totalExtra, ST.numDashMuted, ctx.round3),
      hasWdRows
        ? excelFormulaCell(`E${sharedRow}`, `SUMIF(${wdRangeD},"Shared / other",${wdRangeC})`, s.sharedCashTaken, ST.numDashMuted, ctx.round3)
        : excelNumberCell(`E${sharedRow}`, 0, ST.numDashMuted, ctx.round3),
      excelFormulaCell(`F${sharedRow}`, `D${sharedRow}-E${sharedRow}`, sharedNet, ST.numDashMuted, ctx.round3),
      excelFormulaCell(`G${sharedRow}`, `F${sharedRow}-C${sharedRow}`, sharedNet, shBalSt, ctx.round3),
      excelStringCell(sst, `H${sharedRow}`, 'Shared pool', ST.statSettled)
    ], 22));

    const totalNetPaid = ctx.round3(s.totalDeposits - s.totalCashTaken);
    const totalBalance = ctx.round3(totalNetPaid - s.totalCost);
    const totBalSt = totalBalance < -0.005 ? ST.totNumNeg : ST.totNum;
    rows.push(excelRow(totalRow, [
      excelStringCell(sst, `A${totalRow}`, 'Total', ST.totLabel),
      excelFormulaCell(`B${totalRow}`, `SUM(B${firstRow}:B${sharedRow})`, s.totalMeals, ST.totNum, ctx.round3),
      excelFormulaCell(`C${totalRow}`, `SUM(C${firstRow}:C${sharedRow})`, s.totalCost, ST.totNum, ctx.round3),
      excelFormulaCell(`D${totalRow}`, `SUM(D${firstRow}:D${sharedRow})`, s.totalDeposits, ST.totNum, ctx.round3),
      excelFormulaCell(`E${totalRow}`, `SUM(E${firstRow}:E${sharedRow})`, s.totalCashTaken, ST.totNum, ctx.round3),
      excelFormulaCell(`F${totalRow}`, `SUM(F${firstRow}:F${sharedRow})`, totalNetPaid, ST.totNum, ctx.round3),
      excelFormulaCell(`G${totalRow}`, `SUM(G${firstRow}:G${sharedRow})`, totalBalance, totBalSt, ctx.round3),
      excelBlankCell(`H${totalRow}`, ST.totBlank)
    ], 24));

    // Spacing before Cash Withdrawals section
    rows.push(`<row r="${totalRow + 1}" ht="12" customHeight="1"/>`);
    rows.push(`<row r="${totalRow + 2}" ht="6" customHeight="1"/>`);

    // Cash Withdrawals Section on Member Summary
    rows.push(excelRow(wdBandRow, [
      excelStringCell(sst, `A${wdBandRow}`, 'CASH WITHDRAWALS LOG', ST.band),
      excelBlankCell(`B${wdBandRow}`, ST.band),
      excelBlankCell(`C${wdBandRow}`, ST.band),
      excelBlankCell(`D${wdBandRow}`, ST.band)
    ], 18));

    rows.push(excelRow(wdHdrRow, [
      excelStringCell(sst, `A${wdHdrRow}`, 'Date', ST.hdrLeft),
      excelStringCell(sst, `B${wdHdrRow}`, 'Day', ST.hdrLeft),
      excelStringCell(sst, `C${wdHdrRow}`, 'Amount (৳)', ST.hdrRight),
      excelStringCell(sst, `D${wdHdrRow}`, 'Taken By', ST.hdrLeft)
    ], 24));

    if (hasWdRows) {
      allWd.forEach((w, idx) => {
        const r = wdFirstRow + idx;
        rows.push(excelRow(r, [
          excelNumberCell(`A${r}`, excelDateSerial(w.date), ST.dateLeft, ctx.round3),
          excelStringCell(sst, `B${r}`, `Day ${w.dayIndex}`, ST.dayMuted),
          excelNumberCell(`C${r}`, w.amount, ST.numDash, ctx.round3),
          excelStringCell(sst, `D${r}`, w.taker, ST.txtLeft)
        ], 20));
      });
    } else {
      rows.push(excelRow(wdFirstRow, [
        excelStringCell(sst, `A${wdFirstRow}`, 'No withdrawals recorded for this period.', ST.emptyMsg),
        excelBlankCell(`B${wdFirstRow}`, ST.emptyMsg),
        excelBlankCell(`C${wdFirstRow}`, ST.emptyMsg),
        excelBlankCell(`D${wdFirstRow}`, ST.emptyMsg)
      ], 24));
    }

    rows.push(excelRow(wdTotalRow, [
      excelStringCell(sst, `A${wdTotalRow}`, 'Total Withdrawals', ST.totLabel),
      excelBlankCell(`B${wdTotalRow}`, ST.totBlank),
      hasWdRows
        ? excelFormulaCell(`C${wdTotalRow}`, `SUM(C${wdFirstRow}:C${wdLastDataRow})`, s.totalCashTaken, ST.totNum, ctx.round3)
        : excelNumberCell(`C${wdTotalRow}`, 0, ST.totNum, ctx.round3),
      excelBlankCell(`D${wdTotalRow}`, ST.totBlank)
    ], 24));

    const merges = [
      'A1:H1',
      `B${kpiLabelRow}:C${kpiLabelRow}`, `D${kpiLabelRow}:E${kpiLabelRow}`, `F${kpiLabelRow}:G${kpiLabelRow}`,
      `B${kpiValRow}:C${kpiValRow}`, `D${kpiValRow}:E${kpiValRow}`, `F${kpiValRow}:G${kpiValRow}`,
      `B${bandRow}:C${bandRow}`, `D${bandRow}:G${bandRow}`,
      `A${wdBandRow}:D${wdBandRow}`,
      `A${wdTotalRow}:B${wdTotalRow}`,
      ...(hasWdRows ? [] : [`A${wdFirstRow}:D${wdFirstRow}`])
    ];
    const cols = [24, 13, 16, 16, 16, 16, 17, 19].map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:H${wdTotalRow}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="7" topLeftCell="A8" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A8" sqref="A8"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="22"/><cols>${cols}</cols><sheetData>${rows.join('')}</sheetData><mergeCells count="${merges.length}">${merges.map((r) => `<mergeCell ref="${r}"/>`).join('')}</mergeCells><pageMargins left="0.3" right="0.3" top="0.45" bottom="0.45" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/></worksheet>`;
  }

  function generateExcel(ctx) {
    const s = ctx.calc();
    const sst = makeSharedStrings();
    const dailySheet = makeDailyLogSheet(ctx, s, sst);
    const summarySheetXml = makeMemberSummarySheet(ctx, s, dailySheet.refs, sst);
    const isoNow = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const files = {
      '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>',
      '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/package/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>',
      'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Hostel Ledger — ${xmlText(ctx.periodLabel())}</dc:title><dc:creator>Hostel Ledger</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${isoNow}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${isoNow}</dcterms:modified></cp:coreProperties>`,
      'docProps/app.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Hostel Ledger</Application><AppVersion>16.0300</AppVersion></Properties>',
      'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="15000" activeTab="0"/></bookViews><sheets><sheet name="Member Summary" sheetId="1" r:id="rId1"/><sheet name="Daily Log" sheetId="2" r:id="rId2"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>',
      'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
      'xl/styles.xml': XLSX_STYLES,
      'xl/sharedStrings.xml': sst.toXml(),
      'xl/worksheets/sheet1.xml': summarySheetXml,
      'xl/worksheets/sheet2.xml': dailySheet.xml
    };
    const bytes = buildXlsxZip(files);
    return {
      filename: `hostel-ledger-${ctx.getState().currentPeriod}.xlsx`,
      bytes,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    };
  }

  function exportExcel(ctx) {
    const file = generateExcel(ctx);
    ctx.download(file.filename, file.bytes, file.mime);
    ctx.showToast('Excel workbook downloaded.');
  }

  /* ---------------- Import: CSV + XLSX ---------------- */
  function parseCSV(text) {
    const first = text.split(/\r?\n/, 1)[0] || '';
    const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : ',';
    const rows = []; let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') quoted = false;
        else field += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
      else field += ch;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  const decodeXml = (s) => String(s).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  async function openZip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('This doesn’t look like an Excel .xlsx file.');
    const total = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const entries = {};
    for (let k = 0; k < total; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      entries[new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen))] = { method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), offset: dv.getUint32(p + 42, true) };
      p += 46 + nlen + elen + clen;
    }
    return {
      names: Object.keys(entries),
      async text(name) {
        const e = entries[name];
        if (!e) return null;
        const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
        const data = u8.subarray(start, start + e.size);
        if (e.method === 0) return new TextDecoder().decode(data);
        if (e.method !== 8) throw new Error('This .xlsx uses a compression type that can’t be read here. Save the sheet as CSV instead.');
        if (typeof DecompressionStream === 'undefined') throw new Error('This browser can’t open .xlsx directly. Save the Daily Log sheet as CSV and import that instead.');
        const stream = new ReadableStream({ start(c) { c.enqueue(data); c.close(); } }).pipeThrough(new DecompressionStream('deflate-raw'));
        const reader = stream.getReader(); const chunks = []; let len = 0;
        for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); len += value.length; }
        const out = new Uint8Array(len); let o = 0;
        for (const c of chunks) { out.set(c, o); o += c.length; }
        return new TextDecoder().decode(out);
      }
    };
  }

  function colIndex(letters) { let n = 0; for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
  function sheetToRows(xml, sst) {
    const rows = [];
    const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let m;
    while ((m = re.exec(xml))) {
      const attrs = m[1], inner = m[2] || '';
      const ref = /\br="([A-Z]+)(\d+)"/.exec(attrs);
      if (!ref) continue;
      const t = (/\bt="([^"]+)"/.exec(attrs) || [])[1];
      let val;
      if (t === 'inlineStr') val = decodeXml([...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''));
      else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
        if (!v) continue;
        val = t === 's' ? sst[Number(v[1])] : t === 'str' || t === 'e' ? decodeXml(v[1]) : Number(v[1]);
      }
      const r = Number(ref[2]) - 1;
      (rows[r] = rows[r] || [])[colIndex(ref[1])] = val;
    }
    return Array.from(rows, (r) => r || []);
  }

  const normHead = (v) => String(v ?? '').toLowerCase().replace(/[\r\n()]+/g, ' ').replace(/\s+/g, ' ').trim();
  const isHeaderRow = (r) => normHead(r[0]) === 'day' && normHead(r[1]).includes('date');
  const isWithdrawalHeaderRow = (row) => {
    const head = (row || []).map(normHead);
    return head.includes('date') && head.some((h) => h === 'amount' || h.startsWith('amount ')) && head.some((h) => h.includes('taken by'));
  };

  async function readXlsxRows(buf) {
    const zip = await openZip(buf);
    const sstXml = await zip.text('xl/sharedStrings.xml');
    const sst = sstXml ? [...sstXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((si) => decodeXml([...si[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''))) : [];
    const sheets = zip.names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n));
    let dailyRows = null, withdrawalRows = null;
    for (const name of sheets) {
      const rows = sheetToRows(await zip.text(name), sst);
      if (!dailyRows && rows.some((r) => r && isHeaderRow(r))) dailyRows = rows;
      if (!withdrawalRows && rows.some((r) => r && isWithdrawalHeaderRow(r))) withdrawalRows = rows;
    }
    if (dailyRows) return { dailyRows, withdrawalRows };
    throw new Error('Couldn’t find the “Daily Log” table (a header row starting with “Day” and “Date”) in this workbook.');
  }

  function dateParts(ctx, y, m, d) {
    if (y < 100) y += 2000;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? ctx.dateKey(dt) : null;
  }
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function parseDateCell(ctx, raw, order = 'mdy') {
    if (raw === undefined || raw === null || raw === '') return null;
    if (typeof raw === 'number') { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(raw) * 864e5); return dateParts(ctx, d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
    const s = String(raw).trim();
    const fallbackYear = Number((ctx.getState().currentPeriod || '').slice(0, 4)) || new Date().getFullYear();
    let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return dateParts(ctx, +m[1], +m[2], +m[3]);
    if (/^\d{4,6}(\.\d+)?$/.test(s)) return parseDateCell(ctx, Number(s));
    if ((m = s.match(/^(\d{1,2})[\s\-\/.,]+([A-Za-z]{3,})[\s\-\/.,]+(\d{2,4})$/))) { const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); return mi >= 0 ? dateParts(ctx, +m[3], mi + 1, +m[1]) : null; }
    if ((m = s.match(/^([A-Za-z]{3,})[\s\-\/.,]+(\d{1,2})[\s\-\/.,]+(\d{2,4})$/))) { const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); return mi >= 0 ? dateParts(ctx, +m[3], mi + 1, +m[2]) : null; }
    if ((m = s.match(/^(\d{1,2})[\s\-\/.,]+([A-Za-z]{3,})$/))) { const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); return mi >= 0 ? dateParts(ctx, fallbackYear, mi + 1, +m[1]) : null; }
    if ((m = s.match(/^([A-Za-z]{3,})[\s\-\/.,]+(\d{1,2})$/))) { const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); return mi >= 0 ? dateParts(ctx, fallbackYear, mi + 1, +m[2]) : null; }
    if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/))) return order === 'dmy' ? dateParts(ctx, +m[3], +m[2], +m[1]) : dateParts(ctx, +m[3], +m[1], +m[2]);
    return null;
  }

  function parseWithdrawalDetailRows(ctx, rows) {
    const headerIndex = rows.findIndex((row) => row && isWithdrawalHeaderRow(row));
    if (headerIndex < 0) return {};
    const header = rows[headerIndex].map(normHead);
    const dateIndex = header.indexOf('date');
    const amountIndex = header.findIndex((h) => h === 'amount' || h.startsWith('amount '));
    const takerIndex = header.findIndex((h) => h.includes('taken by'));
    const byDate = {};
    for (let i = headerIndex + 1; i < rows.length; i++) {
      const row = rows[i] || [];
      const date = parseDateCell(ctx, row[dateIndex], 'dmy');
      const amount = ctx.nonNegative(row[amountIndex]);
      if (!date || !amount) continue;
      (byDate[date] ||= []).push({ amount, takenBy: String(row[takerIndex] ?? '').trim() });
    }
    return byDate;
  }

  function detectDateOrder(ctx, first, second) {
    const a = parseDateCell(ctx, first, 'mdy'), b = parseDateCell(ctx, first, 'dmy');
    if (a === b) return 'mdy';
    const diff = (x, y) => (x && y ? Math.round((ctx.dateFromKey(y) - ctx.dateFromKey(x)) / 864e5) : null);
    if (diff(a, parseDateCell(ctx, second, 'mdy')) === 1) return 'mdy';
    if (diff(b, parseDateCell(ctx, second, 'dmy')) === 1) return 'dmy';
    return a ? 'mdy' : 'dmy';
  }

  function parseDailyLogTable(ctx, rows) {
    const hi = rows.findIndex((r) => r && isHeaderRow(r));
    if (hi < 0) throw new Error('Couldn’t find the “Daily Log” table. The header row must start with “Day” and “Date”.');
    const header = rows[hi], head = header.map(normHead);
    const totalIdx = head.findIndex((h, i) => i > 2 && (h.includes('day total') || h === 'total meals'));
    if (totalIdx < 3) throw new Error('Couldn’t find the “Day Total” column after the member meal columns.');
    const n = totalIdx - 2;
    const names = header.slice(2, totalIdx).map((x, i) => String(x ?? '').trim() || `Member ${i + 1}`);
    let extraIdx = head.findIndex((h, i) => i > totalIdx && (h === 'extra' || h.startsWith('extra ')));
    if (extraIdx < 0) extraIdx = totalIdx + 1 + n;
    const expenseIdx = head.findIndex((h, i) => i > extraIdx && (h.includes('expense') || h.includes('খরচ')));
    if (expenseIdx < 0) throw new Error('Couldn’t find the Expense column.');
    const cashTakenIdx = head.findIndex((h, i) => i > expenseIdx && (h.includes('cash taken') || h.includes('cash withdrawn') || h.includes('withdrawal')));
    const takenByIdx = head.findIndex((h, i) => i > expenseIdx && (h.includes('taken by') || h.includes('withdrawn by')));
    const body = [];
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      if (!/^day\s*\d+/i.test(String(r[0] ?? '').trim())) { if (body.length) break; continue; }
      body.push(r);
      if (body.length >= 31) break;
    }
    if (!body.length) throw new Error('No “Day 1, Day 2…” rows were found under the header.');
    const order = detectDateOrder(ctx, body[0][1], body[1] && body[1][1]);
    const start = parseDateCell(ctx, body[0][1], order);
    if (!start) throw new Error('The first row has no valid date. Enter the start date in the Date column of Day 1.');
    const entries = {};
    body.slice(0, ctx.periodLen(start)).forEach((r, i) => {
      const rowDate = parseDateCell(ctx, r[1], order) || ctx.addDays(start, i);
      const e = { meals: {}, deposits: {}, extra: ctx.nonNegative(r[extraIdx]), expense: ctx.nonNegative(r[expenseIdx]), cashTaken: cashTakenIdx >= 0 ? ctx.nonNegative(r[cashTakenIdx]) : 0, takenBy: takenByIdx >= 0 ? String(r[takenByIdx] ?? '').trim() : '' };
      names.forEach((_, k) => {
        const meal = ctx.nonNegative(r[2 + k]), dep = ctx.nonNegative(r[totalIdx + 1 + k]);
        if (meal) e.meals[k] = meal;
        if (dep) e.deposits[k] = dep;
      });
      if (Object.keys(e.meals).length || Object.keys(e.deposits).length || e.extra || e.expense || e.cashTaken) entries[rowDate] = e;
    });
    return { names, start, entries, dayCount: body.length };
  }

  async function handleImportFile(file, ctx) {
    if (ctx.blockIfRecoveryNeeded()) return;
    const isCsv = /\.csv$/i.test(file.name) || file.type === 'text/csv';
    let rows, detailedWithdrawalRows = null;
    if (isCsv) rows = parseCSV((await file.text()).replace(/^\uFEFF/, ''));
    else if (/\.xlsx$/i.test(file.name)) {
      const workbook = await readXlsxRows(await file.arrayBuffer());
      rows = workbook.dailyRows;
      detailedWithdrawalRows = workbook.withdrawalRows;
    } else throw new Error('Please choose an .xlsx workbook or a .csv file. (Old .xls files: open in Excel and Save As .xlsx.)');
    const parsed = parseDailyLogTable(ctx, rows);
    if (detailedWithdrawalRows) {
      const detailed = parseWithdrawalDetailRows(ctx, detailedWithdrawalRows);
      for (const [date, entry] of Object.entries(parsed.entries)) {
        if (Object.prototype.hasOwnProperty.call(detailed, date)) {
          entry.withdrawals = detailed[date];
          entry.cashTaken = ctx.sumWithdrawals(entry.withdrawals);
          entry.takenBy = '';
        } else {
          entry.withdrawals = [];
          entry.cashTaken = 0;
          entry.takenBy = '';
        }
      }
    }
    const state = ctx.getState();
    const withData = Object.keys(parsed.entries).length;
    const existing = Object.keys((state.periods[parsed.start] || { entries: {} }).entries).length;
    const known = new Set(state.members.map((m) => m.name.toLowerCase()));
    const newNames = parsed.names.filter((x) => !known.has(x.toLowerCase()));
    let msg = withData ? `Found ${withData} day${withData === 1 ? '' : 's'} with figures for ${parsed.names.join(', ')}, starting ${ctx.fmtDate(parsed.start, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}.` : `This file has the member names (${parsed.names.join(', ')}) and a start date of ${ctx.fmtDate(parsed.start, { day: 'numeric', month: 'short', year: 'numeric' })}, but no meals or money entered yet.`;
    if (newNames.length) msg += ` New members to add: ${newNames.join(', ')}.`;
    if (existing) msg += ` This replaces the ${existing} day${existing === 1 ? '' : 's'} already saved for that period.`;
    const ok = await ctx.askConfirm({ title: 'Import from Excel?', message: msg, confirmLabel: 'Import' });
    if (!ok) return;
    const byName = new Map(state.members.map((m) => [m.name.toLowerCase(), m.id]));
    const ids = parsed.names.map((nm) => {
      if (!byName.has(nm.toLowerCase())) { const m = { id: ctx.makeId(), name: nm.slice(0, 32) }; state.members.push(m); byName.set(nm.toLowerCase(), m.id); }
      return byName.get(nm.toLowerCase());
    });
    const entries = {};
    for (const [date, e] of Object.entries(parsed.entries)) {
      const importedWithdrawals = Array.isArray(e.withdrawals) ? e.withdrawals
        : e.cashTaken > 0 ? [{ amount: e.cashTaken, takenBy: e.takenBy }] : [];
      const withdrawals = importedWithdrawals.map((w) => {
        const takerIndex = w.takenBy ? parsed.names.findIndex((name) => name.toLowerCase() === String(w.takenBy).toLowerCase()) : -1;
        return { id: ctx.makeId(), amount: ctx.nonNegative(w.amount), takenBy: takerIndex >= 0 ? ids[takerIndex] : '' };
      }).filter((w) => w.amount > 0);
      const out = { meals: {}, deposits: {}, extra: e.extra, expense: e.expense, withdrawals };
      Object.entries(e.meals).forEach(([k, v]) => {
        const id = ids[k];
        if (id && v) out.meals[id] = ctx.round3((out.meals[id] || 0) + v);
      });
      Object.entries(e.deposits).forEach(([k, v]) => {
        const id = ids[k];
        if (id && v) out.deposits[id] = ctx.round3((out.deposits[id] || 0) + v);
      });
      entries[date] = out;
    }
    if (ctx.clearGridBaselines) ctx.clearGridBaselines();
    ctx.ensurePeriod(parsed.start).entries = entries;
    state.currentPeriod = parsed.start;
    const droppedPlaceholder = ctx.dropUnusedPlaceholder ? ctx.dropUnusedPlaceholder() : false;
    ctx.saveState();
    if (typeof ctx.recordHistory === 'function') {
      const importDetails = [`File: ${file.name}`, `Imported ${withData} day${withData === 1 ? '' : 's'} starting ${ctx.fmtDate(parsed.start, { day: 'numeric', month: 'short', year: 'numeric' })}`];
      if (newNames.length) importDetails.push(`New members added: ${newNames.join(', ')}`);
      ctx.recordHistory({
        category: 'backup',
        title: `Imported spreadsheet (${withData} day${withData === 1 ? '' : 's'})`,
        details: importDetails,
        date: parsed.start,
        source: 'local'
      });
    }
    ctx.renderCurrentPage();
    ctx.showToast(`Imported ${withData} day${withData === 1 ? '' : 's'} from ${file.name}.` + (droppedPlaceholder ? ` Placeholder “${ctx.placeholderName}” removed.` : ''));
  }

  window.hlXlsxIo = { exportExcel, generateExcel, handleImportFile };
})();
