// iNumberz — 보드 설계(JSON)를 받아 Numbers 문서를 직접 만드는 JXA 스크립트
// 실행: osascript -l JavaScript build-board.js spec.json 저장경로.numbers
// 요소: text(텍스트 상자) · box(색 상자=1칸 표) · table(표) · blank(학생 활동 칸=빈 줄 표) · image(그림)
// 요소 하나가 실패해도 나머지는 계속 만들고, 실패 목록을 돌려줌

ObjC.import('Foundation');

function readText(p) {
  return $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null).js;
}
function rgb(hex, fallback) {
  let c = String(hex || fallback || '#000000').replace('#', '').trim();
  if (c.length === 3) c = c.split('').map(x => x + x).join('');
  const n = parseInt(c, 16);
  if (isNaN(n)) return rgb(fallback || '#000000');
  return [((n >> 16) & 255) * 257, ((n >> 8) & 255) * 257, (n & 255) * 257];
}
function colName(i) { // 0 → A
  let s = '', n = i + 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
const FONT = { regular: 'AppleSDGothicNeo-Regular', bold: 'AppleSDGothicNeo-Bold' };
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const ALIGN = { left: 'left', center: 'center', right: 'right' };

function lastOf(coll) { return coll[coll.length - 1]; }
function place(item, el) {
  try { item.position = { x: num(el.x, 40), y: num(el.y, 40) }; } catch (e) { /* 위치 못 바꿔도 계속 */ }
}
function styleRange(r, o) {
  try { if (o.fill) r.backgroundColor = rgb(o.fill); } catch (e) {}
  try { if (o.color) r.textColor = rgb(o.color); } catch (e) {}
  try { if (o.size) r.fontSize = o.size; } catch (e) {}
  try { r.fontName = o.bold ? FONT.bold : FONT.regular; } catch (e) {}
  try { if (o.align) r.alignment = ALIGN[o.align] || 'left'; } catch (e) {}
  try { r.verticalAlignment = o.valign || 'center'; } catch (e) {}
  try { r.textWrap = true; } catch (e) {}
}
function newTable(N, sh, rows, cols, headerRows) {
  sh.tables.push(N.Table({ rowCount: rows, columnCount: cols, headerRowCount: headerRows, headerColumnCount: 0, footerRowCount: 0 }));
  return lastOf(sh.tables);
}
function setCell(t, r, c, v) {
  const cell = t.cells.byName(colName(c) + (r + 1));
  cell.value = v == null ? '' : String(v);
  return cell;
}
function sizeTable(t, widths, heights) {
  widths.forEach((w, i) => { try { t.columns[i].width = w; } catch (e) {} });
  heights.forEach((h, i) => { try { t.rows[i].height = h; } catch (e) {} });
}

const BUILD = {
  text(N, sh, el) {
    sh.textItems.push(N.TextItem({ objectText: String(el.text || '') }));
    const ti = lastOf(sh.textItems);
    try { if (el.w) ti.width = el.w; } catch (e) {}
    place(ti, el);
    try { ti.objectText.size = num(el.size, 16); } catch (e) {}
    try { ti.objectText.color = rgb(el.color, '#1d1d1f'); } catch (e) {}
    try { ti.objectText.font = el.bold ? FONT.bold : FONT.regular; } catch (e) {}
  },
  box(N, sh, el) { // 색 상자: 1칸 표 (표는 배경색·글꼴을 확실히 바꿀 수 있음)
    const t = newTable(N, sh, 1, 1, 0);
    sizeTable(t, [num(el.w, 260)], [num(el.h, 90)]);
    const cell = setCell(t, 0, 0, el.text);
    styleRange(cell, { fill: el.fill || '#E8F5E9', color: el.color || '#1d1d1f', size: num(el.size, 18), bold: !!el.bold, align: el.align || 'center' });
    place(t, el);
  },
  table(N, sh, el) {
    const header = Array.isArray(el.header) ? el.header : [];
    const rows = Array.isArray(el.rows) ? el.rows : [];
    const cols = Math.max(header.length, ...rows.map(r => (Array.isArray(r) ? r.length : 0)), 1);
    const hr = header.length ? 1 : 0;
    const t = newTable(N, sh, rows.length + hr || 1, cols, hr);
    const widths = Array.from({ length: cols }, (_, i) => num((el.colWidths || [])[i], Math.max(60, num(el.w, cols * 140) / cols)));
    const heights = Array.from({ length: rows.length + hr }, (_, i) => (i < hr ? num(el.headerHeight, 30) : num((el.rowHeights || [])[i - hr], num(el.rowHeight, 36))));
    sizeTable(t, widths, heights);
    header.forEach((v, c) => setCell(t, 0, c, v));
    rows.forEach((row, r) => (row || []).forEach((v, c) => setCell(t, r + hr, c, v)));
    try { styleRange(t.ranges.byName(`A1:${colName(cols - 1)}${rows.length + hr}`), { size: num(el.size, 13), color: '#1d1d1f', align: 'left', valign: 'top' }); } catch (e) {}
    if (hr) try { styleRange(t.ranges.byName(`A1:${colName(cols - 1)}1`), { fill: el.headerFill || '#3a9b4c', color: el.headerColor || '#ffffff', size: num(el.size, 13), bold: true, align: 'center' }); } catch (e) {}
    (el.merges || []).forEach(m => { try { t.ranges.byName(String(m)).merge(); } catch (e) {} });
    place(t, el);
  },
  blank(N, sh, el) { // 학생 활동 칸: 머리 칸(질문) + 빈 줄
    const lines = Math.max(1, Math.min(30, num(el.lines, 4)));
    const t = newTable(N, sh, lines + 1, 1, 1);
    sizeTable(t, [num(el.w, 480)], [num(el.headerHeight, 34), ...Array(lines).fill(num(el.lineHeight, 30))]);
    setCell(t, 0, 0, el.label || '');
    try { styleRange(t.ranges.byName('A1:A1'), { fill: el.fill || '#F1F8F2', color: '#1d1d1f', size: num(el.size, 14), bold: true, align: 'left' }); } catch (e) {}
    place(t, el);
  },
  image(N, sh, el) {
    if (!el.path) throw new Error('그림 파일이 없어요');
    sh.images.push(N.Image({ file: Path(el.path) }));
    const im = lastOf(sh.images);
    try { if (el.w) im.width = el.w; } catch (e) {}
    try { if (el.h) im.height = el.h; } catch (e) {}
    place(im, el);
  }
};

function run(argv) {
  const spec = JSON.parse(readText(argv[0]));
  const out = argv[1];
  const N = Application('Numbers');
  N.activate();
  const doc = N.Document().make();
  delay(0.6);
  const errors = [];
  (spec.sheets || []).forEach((sd, si) => {
    let sh;
    try {
      if (si === 0) sh = doc.sheets[0];
      else { doc.sheets.push(N.Sheet({ name: String(sd.name || `시트 ${si + 1}`) })); sh = lastOf(doc.sheets); }
      try { sh.name = String(sd.name || `시트 ${si + 1}`); } catch (e) {}
      // 새 시트에 기본으로 생기는 표 지우기
      try { for (let k = sh.tables.length - 1; k >= 0; k--) sh.tables[k].delete(); } catch (e) {}
    } catch (e) { errors.push(`${sd.name || si}: 시트를 만들지 못함 (${e.message})`); return; }
    (sd.elements || []).forEach(el => {
      const fn = BUILD[el.type];
      if (!fn) { errors.push(`${el.id || '?'}: 모르는 종류 ${el.type}`); return; }
      try { fn(N, sh, el); } catch (e) { errors.push(`${el.id || el.type}: ${e.message}`); }
    });
  });
  try { doc.activeSheet = doc.sheets[0]; } catch (e) {}
  doc.save({ in: Path(out) });
  return JSON.stringify({ ok: true, errors });
}
