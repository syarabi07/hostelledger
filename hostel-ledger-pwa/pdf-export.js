'use strict';
(() => {
  /* Lazy-loaded offline PDF Summary generator for Hostel Ledger.
     Produces a crisp A4 Landscape report matching the Summary PDF specification. */

  const PAGE_W_PT = 841.89;
  const PAGE_H_PT = 595.28;
  const SCALE = 3; // ~216 DPI lossless FlateDecode RGB
  const CANVAS_W = Math.round(PAGE_W_PT * SCALE); // 2526
  const CANVAS_H = Math.round(PAGE_H_PT * SCALE); // 1786
  const MARGIN_X = 54;
  const CONTENT_W = PAGE_W_PT - MARGIN_X * 2; // ~733.89
  const FONT_FAMILY = "'Helvetica Neue', Helvetica, 'Inter', 'Segoe UI', 'Hind Siliguri', 'Nirmala UI', 'Noto Sans Bengali', Arial, sans-serif";

  const fmt2 = (v) => {
    const n = Number(v) || 0;
    const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < -0.005 ? `-${abs}` : abs;
  };
  const fmtTable = (v) => (Math.abs(Number(v) || 0) < 0.005 ? '–' : fmt2(v));
  const fmtMoneyCard = (v) => {
    const n = Number(v) || 0;
    const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < -0.005 ? `-৳ ${abs}` : `৳ ${abs}`;
  };

  function niceAxisMax(rawMax) {
    const target = Math.max(100, rawMax);
    const roughStep = target / 5;
    const pow = 10 ** Math.floor(Math.log10(roughStep));
    const mag = roughStep / pow;
    const niceStep = (mag <= 1 ? 1 : mag <= 2 ? 2 : mag <= 2.5 ? 2.5 : mag <= 5 ? 5 : 10) * pow;
    const steps = Math.max(4, Math.ceil(target / niceStep));
    return { max: steps * niceStep, step: niceStep, steps };
  }

  function createPageCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    const c = canvas.getContext('2d', { alpha: false });
    c.scale(SCALE, SCALE);
    c.fillStyle = '#FFFFFF';
    c.fillRect(0, 0, PAGE_W_PT, PAGE_H_PT);
    c.textBaseline = 'middle';
    return { canvas, c };
  }

  const setFont = (c, weight, size, family = FONT_FAMILY) => {
    c.font = `${weight} ${size}px ${family}`;
  };

  function truncateText(c, text, maxWidth) {
    const s = String(text ?? '');
    if (c.measureText(s).width <= maxWidth) return s;
    let out = s;
    while (out.length > 1 && c.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
    return `${out}…`;
  }

  function drawHeaderBanner(c, periodLabel) {
    const y = 26, h = 44;
    c.fillStyle = '#0F172A';
    c.fillRect(MARGIN_X, y, CONTENT_W, h);
    c.fillStyle = '#0B7A5C';
    c.fillRect(MARGIN_X, y + h, CONTENT_W, 2.5);

    c.textAlign = 'left';
    c.fillStyle = '#FFFFFF';
    setFont(c, '700', 15);
    c.fillText('Hostel Ledger', MARGIN_X + 14, y + 16);

    c.fillStyle = '#CBD5E1';
    setFont(c, '400', 8.5);
    c.fillText(`Summary  ·  ${periodLabel}`, MARGIN_X + 14, y + 33);
    return y + h + 10;
  }

  function drawKpiStrip(c, y, s) {
    const h = 56;
    const colW = CONTENT_W / 4;
    c.fillStyle = '#F8FAFC';
    c.fillRect(MARGIN_X, y, CONTENT_W, h);
    c.strokeStyle = '#CBD5E1';
    c.lineWidth = 0.75;
    c.strokeRect(MARGIN_X, y, CONTENT_W, h);

    const cards = [
      { label: 'MEAL RATE', value: fmtMoneyCard(s.mealRate), sub: 'expense ÷ total meals', neg: false },
      { label: 'TOTAL EXPENSE', value: fmtMoneyCard(s.totalExpense), sub: 'spent in this period', neg: false },
      { label: 'CASH IN HAND', value: fmtMoneyCard(s.balanceInHand), sub: 'deposits − expense − withdrawals', neg: s.balanceInHand < -0.005 },
      { label: 'TOTAL MEALS', value: fmt2(s.totalMeals), sub: 'all members combined', neg: false }
    ];

    cards.forEach((card, i) => {
      const x = MARGIN_X + i * colW;
      if (i > 0) {
        c.strokeStyle = '#E2E8F0';
        c.lineWidth = 0.75;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x, y + h);
        c.stroke();
      }
      c.textAlign = 'left';
      c.fillStyle = '#64748B';
      setFont(c, '700', 7.2);
      c.fillText(card.label, x + 10, y + 12);

      c.fillStyle = card.neg ? '#B91C1C' : '#0F172A';
      setFont(c, '700', 14.5);
      c.fillText(truncateText(c, card.value, colW - 18), x + 10, y + 29);

      c.fillStyle = '#64748B';
      setFont(c, 'italic 400', 7.2);
      c.fillText(truncateText(c, card.sub, colW - 18), x + 10, y + 46);
    });
    return y + h + 14;
  }

  function drawSectionLabel(c, y, text) {
    c.textAlign = 'left';
    c.fillStyle = '#0B7A5C';
    setFont(c, '700', 8.2);
    c.fillText(text, MARGIN_X, y);
    return y + 9;
  }

  function drawSettlementTable(c, startY, rowsSlice, opts) {
    const { showTotal, s, rowH = 18 } = opts;
    const cols = [
      { label: 'Member', w: 158, align: 'left' },
      { label: 'Meals', w: 66, align: 'right' },
      { label: 'Meal Cost (৳)', w: 86, align: 'right' },
      { label: 'Deposited (৳)', w: 86, align: 'right' },
      { label: 'Withdrawn (৳)', w: 86, align: 'right' },
      { label: 'Net Paid (৳)', w: 86, align: 'right' },
      { label: 'Balance (৳)', w: 78, align: 'right' },
      { label: 'Status', w: CONTENT_W - 646, align: 'center' }
    ];

    let y = startY;
    const hdrH = 20;
    c.fillStyle = '#F1F5F9';
    c.fillRect(MARGIN_X, y, CONTENT_W, hdrH);
    c.strokeStyle = '#CBD5E1';
    c.lineWidth = 0.7;
    c.beginPath();
    c.moveTo(MARGIN_X, y);
    c.lineTo(MARGIN_X + CONTENT_W, y);
    c.stroke();

    let cx = MARGIN_X;
    cols.forEach((col, ci) => {
      if (ci > 0) {
        c.strokeStyle = '#E2E8F0';
        c.lineWidth = 0.6;
        c.beginPath();
        c.moveTo(cx, y);
        c.lineTo(cx, y + hdrH);
        c.stroke();
      }
      c.fillStyle = '#0F172A';
      setFont(c, '700', 8);
      c.textAlign = col.align;
      const tx = col.align === 'left' ? cx + 8 : col.align === 'right' ? cx + col.w - 8 : cx + col.w / 2;
      c.fillText(col.label, tx, y + hdrH / 2 + 0.5);
      cx += col.w;
    });

    c.strokeStyle = '#0F172A';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(MARGIN_X, y + hdrH);
    c.lineTo(MARGIN_X + CONTENT_W, y + hdrH);
    c.stroke();
    y += hdrH;

    rowsSlice.forEach((row, idx) => {
      c.fillStyle = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      c.fillRect(MARGIN_X, y, CONTENT_W, rowH);

      cx = MARGIN_X;
      cols.forEach((col, ci) => {
        if (ci > 0) {
          c.strokeStyle = '#E2E8F0';
          c.lineWidth = 0.55;
          c.beginPath();
          c.moveTo(cx, y);
          c.lineTo(cx, y + rowH);
          c.stroke();
        }
        const tx = col.align === 'left' ? cx + 8 : col.align === 'right' ? cx + col.w - 8 : cx + col.w / 2;
        c.textAlign = col.align;
        const val = row.cells[ci];

        if (row.isExtra) {
          c.fillStyle = '#64748B';
          setFont(c, ci === 0 || ci === 7 ? 'italic 400' : '400', 8);
          if (ci === 6 && Math.abs(row.rawBal) >= 0.005) {
            c.fillStyle = row.rawBal < 0 ? '#B91C1C' : '#047857';
            setFont(c, '700', 8);
          }
        } else if (ci === 0) {
          c.fillStyle = '#0F172A';
          setFont(c, '700', 8.2);
        } else if (ci === 6) {
          c.fillStyle = row.rawBal < -0.005 ? '#B91C1C' : row.rawBal > 0.005 ? '#047857' : '#0F172A';
          setFont(c, '700', 8.2);
        } else if (ci === 7) {
          c.fillStyle = row.statusCls === 'owing' ? '#B91C1C' : row.statusCls === 'credit' ? '#047857' : '#64748B';
          setFont(c, '700', 8);
        } else {
          c.fillStyle = '#1E293B';
          setFont(c, '400', 8.2);
        }
        c.fillText(truncateText(c, val, col.w - 14), tx, y + rowH / 2 + 0.5);
        cx += col.w;
      });

      c.strokeStyle = '#CBD5E1';
      c.lineWidth = 0.6;
      c.beginPath();
      c.moveTo(MARGIN_X, y + rowH);
      c.lineTo(MARGIN_X + CONTENT_W, y + rowH);
      c.stroke();
      y += rowH;
    });

    if (showTotal) {
      const totH = 20;
      const totalNetPaid = s.totalDeposits - s.totalCashTaken;
      const totalBalance = totalNetPaid - s.totalCost;
      const totVals = [
        'Total',
        fmt2(s.totalMeals),
        fmt2(s.totalCost),
        fmt2(s.totalDeposits),
        fmt2(s.totalCashTaken),
        fmt2(totalNetPaid),
        fmt2(totalBalance),
        ''
      ];
      c.fillStyle = '#F8FAFC';
      c.fillRect(MARGIN_X, y, CONTENT_W, totH);
      c.strokeStyle = '#64748B';
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(MARGIN_X, y);
      c.lineTo(MARGIN_X + CONTENT_W, y);
      c.stroke();

      cx = MARGIN_X;
      cols.forEach((col, ci) => {
        if (ci > 0) {
          c.strokeStyle = '#E2E8F0';
          c.lineWidth = 0.55;
          c.beginPath();
          c.moveTo(cx, y);
          c.lineTo(cx, y + totH);
          c.stroke();
        }
        const tx = col.align === 'left' ? cx + 8 : col.align === 'right' ? cx + col.w - 8 : cx + col.w / 2;
        c.textAlign = col.align;
        c.fillStyle = (ci === 6 && totalBalance < -0.005) ? '#B91C1C' : '#0F172A';
        setFont(c, '700', 8.3);
        c.fillText(totVals[ci], tx, y + totH / 2 + 0.5);
        cx += col.w;
      });

      c.strokeStyle = '#0F172A';
      c.lineWidth = 1.3;
      c.beginPath();
      c.moveTo(MARGIN_X, y + totH);
      c.lineTo(MARGIN_X + CONTENT_W, y + totH);
      c.stroke();
      y += totH;
    }

    // Outer left/right border around table block
    c.strokeStyle = '#CBD5E1';
    c.lineWidth = 0.7;
    c.beginPath();
    c.moveTo(MARGIN_X, startY);
    c.lineTo(MARGIN_X, y);
    c.moveTo(MARGIN_X + CONTENT_W, startY);
    c.lineTo(MARGIN_X + CONTENT_W, y);
    c.stroke();

    return y;
  }

  function drawReconcileNote(c, y, s) {
    c.textAlign = 'left';
    const needsMeals = s.totalExpense > 0 && s.totalMeals === 0;
    c.fillStyle = needsMeals ? '#B45309' : '#0B7A5C';
    setFont(c, '700', 8.2);
    c.fillText(
      needsMeals
        ? '! Expenses recorded without meals — enter meal counts to calculate balances'
        : '✓  Reconciled — member balances add up to cash in hand',
      MARGIN_X,
      y + 10
    );

    c.fillStyle = '#64748B';
    setFont(c, 'italic 400', 7.3);
    c.fillText(
      'Balance = Net Paid − Meal Cost   ·   Net Paid = Deposited − Withdrawn   ·   positive = credit with mess, negative = due to mess',
      MARGIN_X,
      y + 24
    );
    return y + 36;
  }

  function drawBarChart(c, startY, members, s, maxBottomY) {
    const labelY = startY + 8;
    c.textAlign = 'left';
    c.fillStyle = '#0B7A5C';
    setFont(c, '700', 8.2);
    c.fillText('MEAL COST VS NET PAID', MARGIN_X, labelY);

    const boxY = labelY + 8;
    const boxH = Math.max(120, Math.min(182, maxBottomY - boxY));
    c.fillStyle = '#FFFFFF';
    c.fillRect(MARGIN_X, boxY, CONTENT_W, boxH);
    c.strokeStyle = '#CBD5E1';
    c.lineWidth = 0.75;
    c.strokeRect(MARGIN_X, boxY, CONTENT_W, boxH);

    if (!members.length) {
      c.fillStyle = '#64748B';
      c.textAlign = 'center';
      setFont(c, '400', 9);
      c.fillText('No member figures to chart', MARGIN_X + CONTENT_W / 2, boxY + boxH / 2);
      return boxY + boxH;
    }

    const padL = 44, padR = 16, padT = 14, padB = 40;
    const plotX = MARGIN_X + padL;
    const plotY = boxY + padT;
    const plotW = CONTENT_W - padL - padR;
    const plotH = boxH - padT - padB;

    const rawMax = Math.max(
      100,
      ...members.map((m) => {
        const t = s.memberTotals[m.id];
        return Math.max(t.cost, Math.max(0, t.netPaid));
      })
    );
    const axis = niceAxisMax(rawMax);

    for (let i = 0; i <= axis.steps; i++) {
      const val = i * axis.step;
      const gy = plotY + plotH - (val / axis.max) * plotH;
      c.strokeStyle = i === 0 ? '#0F172A' : '#E2E8F0';
      c.lineWidth = i === 0 ? 1 : 0.65;
      c.beginPath();
      c.moveTo(plotX, gy);
      c.lineTo(plotX + plotW, gy);
      c.stroke();

      c.fillStyle = '#475569';
      c.textAlign = 'right';
      setFont(c, '400', 7.3);
      c.fillText(Math.round(val).toLocaleString('en-US'), plotX - 6, gy);
    }

    c.strokeStyle = '#94A3B8';
    c.lineWidth = 0.75;
    c.beginPath();
    c.moveTo(plotX, plotY);
    c.lineTo(plotX, plotY + plotH);
    c.stroke();

    const groupW = plotW / members.length;
    const pairW = Math.min(92, groupW * 0.68);
    const gap = Math.max(2, pairW * 0.05);
    const barW = (pairW - gap) / 2;

    members.forEach((m, i) => {
      const t = s.memberTotals[m.id];
      const cx = plotX + (i + 0.5) * groupW;
      const xCost = cx - pairW / 2;
      const xPaid = xCost + barW + gap;

      const hCost = Math.max(0, (t.cost / axis.max) * plotH);
      const hPaid = Math.max(0, (Math.max(0, t.netPaid) / axis.max) * plotH);

      c.fillStyle = '#8B9BB4';
      c.fillRect(xCost, plotY + plotH - hCost, barW, hCost);

      c.fillStyle = '#0B7A5C';
      c.fillRect(xPaid, plotY + plotH - hPaid, barW, hPaid);

      c.fillStyle = '#334155';
      c.textAlign = 'center';
      setFont(c, '400', members.length > 10 ? 6.8 : 7.8);
      c.fillText(truncateText(c, m.name, groupW - 6), cx, plotY + plotH + 11);
    });

    // Centered legend
    const legY = boxY + boxH - 13;
    const midX = MARGIN_X + CONTENT_W / 2;
    setFont(c, '400', 8);
    const l1 = 'Meal Cost (৳)', l2 = 'Net Paid (৳)';
    const w1 = c.measureText(l1).width, w2 = c.measureText(l2).width;
    const totalLegW = (8 + 4 + w1) + 18 + (8 + 4 + w2);
    let lx = midX - totalLegW / 2;

    c.fillStyle = '#8B9BB4';
    c.fillRect(lx, legY - 3.5, 7, 7);
    c.fillStyle = '#1E293B';
    c.textAlign = 'left';
    c.fillText(l1, lx + 11, legY);
    lx += 11 + w1 + 18;

    c.fillStyle = '#0B7A5C';
    c.fillRect(lx, legY - 3.5, 7, 7);
    c.fillStyle = '#1E293B';
    c.fillText(l2, lx + 11, legY);

    return boxY + boxH;
  }

  function drawFooter(c) {
    c.fillStyle = '#475569';
    c.textAlign = 'center';
    setFont(c, '400', 7.5);
    c.fillText('Summary', PAGE_W_PT / 2, PAGE_H_PT - 24);
  }

  async function canvasToPdfImage(canvas) {
    if (typeof CompressionStream !== 'undefined') {
      try {
        const ctx2d = canvas.getContext('2d');
        const rgba = ctx2d.getImageData(0, 0, canvas.width, canvas.height).data;
        const rgb = new Uint8Array(canvas.width * canvas.height * 3);
        for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
          rgb[j] = rgba[i];
          rgb[j + 1] = rgba[i + 1];
          rgb[j + 2] = rgba[i + 2];
        }
        const stream = new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'));
        const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
        return { data: compressed, filter: '/FlateDecode' };
      } catch (_) {
        /* fallback to JPEG below */
      }
    }
    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    const b64 = dataUrl.split(',')[1];
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return { data: out, filter: '/DCTDecode' };
  }

  function buildPdfBytes(pageImages) {
    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [0]; // 1-based object offsets
    let pos = 0;
    const pushStr = (s) => { const b = enc.encode(s); chunks.push(b); pos += b.length; };
    const pushBytes = (b) => { chunks.push(b); pos += b.length; };

    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x34, 0x0A, 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

    // Objects: 1 = Catalog, 2 = Pages, then per page: [Page, Contents, Image]
    const nPages = pageImages.length;
    const pageObjIds = Array.from({ length: nPages }, (_, i) => 3 + i * 3);

    const startObj = (id) => { offsets[id] = pos; pushStr(`${id} 0 obj\n`); };
    const endObj = () => { pushStr('\nendobj\n'); };

    startObj(1);
    pushStr('<< /Type /Catalog /Pages 2 0 R >>');
    endObj();

    startObj(2);
    pushStr(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${nPages} >>`);
    endObj();

    pageImages.forEach((img, idx) => {
      const pageId = 3 + idx * 3;
      const contentId = pageId + 1;
      const imgId = pageId + 2;
      const imgName = `/Im${idx + 1}`;
      const streamBody = `q ${PAGE_W_PT.toFixed(2)} 0 0 ${PAGE_H_PT.toFixed(2)} 0 0 cm ${imgName} Do Q`;

      startObj(pageId);
      pushStr(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W_PT.toFixed(2)} ${PAGE_H_PT.toFixed(2)}] ` +
        `/Resources << /XObject << ${imgName} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      endObj();

      startObj(contentId);
      pushStr(`<< /Length ${streamBody.length} >>\nstream\n${streamBody}\nendstream`);
      endObj();

      startObj(imgId);
      pushStr(
        `<< /Type /XObject /Subtype /Image /Width ${CANVAS_W} /Height ${CANVAS_H} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter ${img.filter} /Length ${img.data.length} >>\nstream\n`
      );
      pushBytes(img.data);
      pushStr('\nendstream');
      endObj();
    });

    const xrefPos = pos;
    const totalObjs = 3 + nPages * 3;
    pushStr(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
    for (let id = 1; id < totalObjs; id++) {
      pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

    const totalLen = chunks.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(totalLen);
    let at = 0;
    for (const ch of chunks) { out.set(ch, at); at += ch.length; }
    return out;
  }

  async function generatePdf(ctx) {
    const s = ctx.calc();
    const state = ctx.getState();
    const members = state.members;
    const periodLabel = ctx.periodLabel();

    const memberRows = members.map((m) => {
      const t = s.memberTotals[m.id];
      const st = ctx.statusFor(t.balance);
      return {
        isExtra: false,
        rawBal: t.balance,
        statusCls: st.cls,
        cells: [
          m.name,
          fmtTable(t.meals),
          fmtTable(t.cost),
          fmtTable(t.deposits),
          fmtTable(t.cashTaken),
          fmtTable(t.netPaid),
          fmtTable(t.balance),
          st.label
        ]
      };
    });

    const sharedNet = ctx.round3(s.totalExtra - s.sharedCashTaken);
    memberRows.push({
      isExtra: true,
      rawBal: sharedNet,
      statusCls: 'settled',
      cells: [
        'Extra (Shared Pool)',
        '–',
        '–',
        fmtTable(s.totalExtra),
        fmtTable(s.sharedCashTaken),
        fmtTable(sharedNet),
        fmtTable(sharedNet),
        'Shared pool'
      ]
    });

    // Layout planning: Page 1 holds banner + KPIs (~149pt), table + reconciliation + chart if rows <= 10.
    // For very large rosters (11+ rows), split cleanly onto multi-page PDF.
    const rowH = memberRows.length <= 8 ? 19 : 16.5;
    const singlePageFitsChart = memberRows.length <= 10;
    const pageCanvases = [];

    if (singlePageFitsChart) {
      const { canvas, c } = createPageCanvas();
      let y = drawHeaderBanner(c, periodLabel);
      y = drawKpiStrip(c, y, s);
      y = drawSectionLabel(c, y, 'MEMBER SETTLEMENT');
      y = drawSettlementTable(c, y, memberRows, { showTotal: true, s, rowH });
      y = drawReconcileNote(c, y + 2, s);
      drawBarChart(c, y + 6, members, s, PAGE_H_PT - 42);
      drawFooter(c);
      pageCanvases.push(canvas);
    } else {
      // Multi-page: Page 1 fits banner + KPIs + up to 17 rows; remaining rows + chart on Page 2+
      const firstPageCap = 17;
      const chunks = [memberRows.slice(0, firstPageCap)];
      let rest = memberRows.slice(firstPageCap);
      while (rest.length) { chunks.push(rest.slice(0, 22)); rest = rest.slice(22); }

      const lastIdx = chunks.length - 1;
      const needsChartPage = chunks[lastIdx].length > 9;

      chunks.forEach((slice, idx) => {
        const { canvas, c } = createPageCanvas();
        let y = drawHeaderBanner(c, periodLabel);
        if (idx === 0) y = drawKpiStrip(c, y, s);
        y = drawSectionLabel(c, y, idx === 0 ? 'MEMBER SETTLEMENT' : 'MEMBER SETTLEMENT (CONTINUED)');
        y = drawSettlementTable(c, y, slice, { showTotal: idx === lastIdx, s, rowH: 17 });
        if (idx === lastIdx) {
          y = drawReconcileNote(c, y + 2, s);
          if (!needsChartPage) drawBarChart(c, y + 6, members, s, PAGE_H_PT - 42);
        }
        drawFooter(c);
        pageCanvases.push(canvas);
      });

      if (needsChartPage) {
        const { canvas, c } = createPageCanvas();
        const y = drawHeaderBanner(c, periodLabel);
        drawBarChart(c, y + 6, members, s, PAGE_H_PT - 46);
        drawFooter(c);
        pageCanvases.push(canvas);
      }
    }

    const images = await Promise.all(pageCanvases.map(canvasToPdfImage));
    const bytes = buildPdfBytes(images);
    return { filename: `hostel-ledger-${state.currentPeriod}.pdf`, bytes, mime: 'application/pdf' };
  }

  async function exportPdf(ctx) {
    const file = await generatePdf(ctx);
    ctx.download(file.filename, file.bytes, file.mime);
    ctx.showToast('Summary PDF downloaded.');
  }

  window.hlPdfExport = { exportPdf, generatePdf };
})();
