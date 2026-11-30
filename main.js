// iNumberz — AI와 함께 차시 수업을 설계하고 Numbers 보드를 만드는 맥 앱 (Apple Silicon)
// - AI: 맥에 로그인된 Claude Code(claude)를 불러 씀. 같은 수업은 같은 대화(세션)로 이어감
// - 자료: 교사가 넣은 교과서·지도서·교육과정 PDF를 Claude가 직접 읽음(Read 도구, 쪽 지정)
// - 보드: AI가 만든 보드 설계(JSON)를 Numbers 앱이 직접 그리도록 JXA 스크립트로 전달
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const { spawn, execFile, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

/* ---------- PATH: Finder에서 연 앱은 터미널 PATH를 모름 ---------- */
function fixPath() {
  const extra = [path.join(os.homedir(), '.local/bin'), path.join(os.homedir(), '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin'];
  let shellPath = '';
  try {
    shellPath = execFileSync(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "__P__%s__P__" "$PATH"'], { encoding: 'utf8', timeout: 5000 }).split('__P__')[1] || '';
  } catch (_) { /* 무시 */ }
  process.env.PATH = [...new Set([...shellPath.split(':'), ...(process.env.PATH || '').split(':'), ...extra].filter(Boolean))].join(':');
}
function whichPath(cmd) {
  for (const dir of (process.env.PATH || '').split(':')) {
    const p = path.join(dir, cmd);
    try { fs.accessSync(p, fs.constants.X_OK); if (fs.statSync(p).isFile()) return p; } catch (_) { /* 다음 */ }
  }
  return null;
}
const claudePath = () => {
  const own = S.claudePath;
  if (own) { try { if (fs.statSync(own).isFile()) return own; } catch (_) { /* 자동 */ } }
  return whichPath('claude');
};
function run(cmd, args, { timeout = 20000, input = null, cwd = os.homedir() } = {}) {
  return new Promise(resolve => {
    let out = '', err = '', child;
    try { child = spawn(cmd, args, { cwd }); } catch (e) { resolve({ code: -1, out: '', err: e.message }); return; }
    const t = setTimeout(() => { child.kill('SIGTERM'); err += '\n시간 초과'; }, timeout);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(t); resolve({ code: -1, out, err: e.message }); });
    child.on('close', code => { clearTimeout(t); resolve({ code, out, err }); });
    child.stdin.end(input == null ? '' : input);
  });
}

/* ---------- 설정 · 저장소 ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let S = {};
function loadSettings() { try { S = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}; } catch (_) { S = {}; } }
function saveSettings() { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(S, null, 2)); }
const root = () => S.workspace || path.join(app.getPath('documents'), 'iNumberz');
const lessonsDir = () => path.join(root(), 'lessons');
const safeId = id => String(id).replace(/[^a-zA-Z0-9_-]/g, '');
const lessonDir = id => path.join(lessonsDir(), safeId(id));
const safeName = n => String(n).replace(/[\\/:*?"<>|]/g, ' ').trim() || '자료';
function ensureDirs() { fs.mkdirSync(lessonsDir(), { recursive: true }); }
function writeAtomic(file, text) { fs.writeFileSync(file + '.tmp', text); fs.renameSync(file + '.tmp', file); }

ipcMain.handle('settings:get', () => S);
ipcMain.handle('settings:set', (_e, patch) => { S = { ...S, ...patch }; saveSettings(); return S; });

ipcMain.handle('lesson:list', () => {
  ensureDirs();
  return fs.readdirSync(lessonsDir()).map(d => {
    try {
      const l = JSON.parse(fs.readFileSync(path.join(lessonsDir(), d, 'lesson.json'), 'utf8'));
      return { id: l.id, title: l.title, updated: l.updated, step: l.step, subject: l.info && l.info.subject };
    } catch (_) { return null; }
  }).filter(Boolean).sort((a, b) => (b.updated || 0) - (a.updated || 0));
});
ipcMain.handle('lesson:get', (_e, id) => { try { return JSON.parse(fs.readFileSync(path.join(lessonDir(id), 'lesson.json'), 'utf8')); } catch (_) { return null; } });
ipcMain.handle('lesson:save', (_e, l) => {
  const dir = lessonDir(l.id); fs.mkdirSync(dir, { recursive: true });
  l.updated = Date.now(); writeAtomic(path.join(dir, 'lesson.json'), JSON.stringify(l, null, 2));
  return l.updated;
});
ipcMain.handle('lesson:delete', (_e, id) => {
  const dir = lessonDir(id), trash = path.join(root(), '지운 수업');
  fs.mkdirSync(trash, { recursive: true });
  if (fs.existsSync(dir)) fs.renameSync(dir, path.join(trash, safeId(id) + '-' + Date.now()));
  return true;
});
ipcMain.handle('lesson:openFolder', (_e, id) => { const d = id ? lessonDir(id) : root(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); });
// 자료 PDF를 수업 폴더로 복사 (Claude가 이 파일을 직접 읽음)
ipcMain.handle('material:add', (_e, id, name, bytes) => {
  const dir = path.join(lessonDir(id), 'materials'); fs.mkdirSync(dir, { recursive: true });
  let base = safeName(name).replace(/\.pdf$/i, ''), file = base + '.pdf', k = 2;
  while (fs.existsSync(path.join(dir, file))) file = `${base} (${k++}).pdf`;
  fs.writeFileSync(path.join(dir, file), Buffer.from(bytes));
  return 'materials/' + file;
});
ipcMain.handle('material:read', (_e, id, rel) => new Uint8Array(fs.readFileSync(path.join(lessonDir(id), rel))));
ipcMain.handle('material:remove', (_e, id, rel) => { try { fs.unlinkSync(path.join(lessonDir(id), rel)); } catch (_) { /* 없음 */ } return true; });
// 보드에 넣을 교과서 쪽 그림 (화면에서 그린 PNG를 저장)
ipcMain.handle('image:write', (_e, id, name, bytes) => {
  const dir = path.join(lessonDir(id), 'images'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, safeName(name));
  fs.writeFileSync(file, Buffer.from(bytes));
  return file;
});

/* ---------- Claude 연결 ---------- */
ipcMain.handle('ai:check', async () => {
  const p = claudePath();
  const res = { found: !!p, path: p, version: '', loggedIn: false, detail: '' };
  if (!p) return res;
  const v = await run(p, ['--version'], { timeout: 15000 });
  res.version = (v.out || v.err).trim().split('\n')[0].slice(0, 80);
  const r = await run(p, ['auth', 'status'], { timeout: 20000 });
  let decided = false;
  if (r.code === 0 && r.out.trim()) {
    try {
      const j = JSON.parse(r.out);
      if (typeof j.loggedIn === 'boolean') { res.loggedIn = j.loggedIn; res.detail = [j.email, j.subscriptionType || j.authMethod].filter(Boolean).join(' · '); decided = true; }
    } catch (_) {
      if (/logged in/i.test(r.out) && !/not logged/i.test(r.out)) { res.loggedIn = true; res.detail = r.out.trim().split('\n')[0]; decided = true; }
    }
  }
  if (!decided) {
    const t = await run(p, ['-p', '--output-format', 'json', '--max-turns', '1'], { timeout: 90000, input: 'Reply with exactly: ok' });
    try { const j = JSON.parse(t.out); res.loggedIn = !j.is_error; res.detail = res.loggedIn ? '응답 확인됨' : String(j.result || '').slice(0, 200); }
    catch (_) { res.detail = (t.err || t.out).trim().split('\n').slice(-2).join(' ').slice(0, 200); }
  }
  return res;
});
ipcMain.handle('ai:login', () => {
  const p = claudePath();
  if (!p) return { ok: false, error: 'Claude Code를 찾지 못했어요. 먼저 설치해 주세요.' };
  const q = `'${p.replace(/'/g, `'\\''`)}'`;
  const as = `${q} /login`.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  spawn('osascript', ['-e', `tell application "Terminal" to do script "${as}"`, '-e', 'tell application "Terminal" to activate']);
  return { ok: true };
});
ipcMain.handle('ai:install', () => {
  // 공식 설치 명령을 터미널에서 실행 (Node.js 필요 없음)
  spawn('osascript', ['-e', 'tell application "Terminal" to do script "curl -fsSL https://claude.ai/install.sh | bash"', '-e', 'tell application "Terminal" to activate']);
  return { ok: true };
});
ipcMain.handle('ai:pickPath', async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'claude 실행 파일 고르기', properties: ['openFile', 'showHiddenFiles'] });
  if (r.canceled || !r.filePaths[0]) return null;
  S.claudePath = r.filePaths[0]; saveSettings(); return S.claudePath;
});
ipcMain.handle('ai:resetPath', () => { delete S.claudePath; saveSettings(); return claudePath(); });

const running = new Map();
// req: { id, lessonId, prompt, model, resume, allowRead }
ipcMain.handle('ai:send', (e, req) => new Promise(resolve => {
  const send = msg => { if (!e.sender.isDestroyed()) e.sender.send('ai:event', { id: req.id, ...msg }); };
  const cmd = claudePath();
  if (!cmd) { resolve({ ok: false, error: 'Claude Code를 찾지 못했어요. 설정 → AI 연결에서 설치해 주세요.' }); return; }
  const cwd = req.lessonId ? lessonDir(req.lessonId) : os.tmpdir();
  fs.mkdirSync(cwd, { recursive: true });
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--disallowedTools', 'Bash,Edit,Write,NotebookEdit,MultiEdit,WebFetch,WebSearch,Task'];
  if (req.allowRead) args.push('--allowedTools', 'Read,Glob');
  if (req.model) args.push('--model', String(req.model).replace(/[^\w.\-]/g, ''));
  if (req.resume) args.push('--resume', String(req.resume).replace(/[^\w\-]/g, ''));
  const child = spawn(cmd, args, { cwd, env: process.env });
  running.set(req.id, child);
  let buf = '', full = '', err = '', finalText = null, failed = null, sessionId = null;
  child.stdout.on('data', d => {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let o; try { o = JSON.parse(line); } catch (_) { continue; }
      if (o.session_id) sessionId = o.session_id;
      if (o.type === 'stream_event' && o.event && o.event.type === 'content_block_delta' && o.event.delta && o.event.delta.type === 'text_delta') {
        full += o.event.delta.text; send({ text: full });
      } else if (o.type === 'assistant' && o.message && Array.isArray(o.message.content)) {
        for (const c of o.message.content) {
          if (c.type === 'tool_use') send({ tool: { name: c.name, input: c.input } });
        }
      } else if (o.type === 'result') {
        if (o.is_error) failed = o.result || o.subtype; else finalText = o.result;
      }
    }
  });
  child.stderr.on('data', d => { err += d.toString('utf8'); if (err.length > 8000) err = err.slice(-8000); });
  child.on('error', ex => { running.delete(req.id); resolve({ ok: false, error: ex.message }); });
  child.on('close', code => {
    running.delete(req.id);
    const text = finalText != null ? finalText : full;
    if (failed || (code !== 0 && !text)) {
      let msg = failed || err.trim().split('\n').slice(-3).join('\n') || `종료 코드 ${code}`;
      if (/login|log in|auth|unauthori|credential/i.test(msg)) msg += '\n설정 → AI 연결에서 Claude 로그인을 확인해 주세요.';
      resolve({ ok: false, error: msg, text, sessionId });
    } else resolve({ ok: true, text, sessionId });
  });
  child.stdin.end(req.prompt);
}));
ipcMain.handle('ai:cancel', (_e, id) => { const c = running.get(id); if (c) c.kill('SIGTERM'); return !!c; });

/* ---------- Numbers 보드 만들기 ---------- */
ipcMain.handle('numbers:build', async (e, spec, suggestedName) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(w, {
    title: 'Numbers 보드로 저장',
    defaultPath: path.join(app.getPath('documents'), safeName(suggestedName || '수업 보드') + '.numbers'),
    filters: [{ name: 'Numbers', extensions: ['numbers'] }]
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  let out = r.filePath; if (!/\.numbers$/i.test(out)) out += '.numbers';
  try { fs.rmSync(out, { recursive: true, force: true }); } catch (_) { /* 없음 */ }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'inumberz-'));
  const specFile = path.join(work, 'spec.json'), script = path.join(work, 'build-board.js');
  fs.writeFileSync(specFile, JSON.stringify(spec));
  fs.writeFileSync(script, fs.readFileSync(path.join(__dirname, 'numbers', 'build-board.js'), 'utf8'));
  return await new Promise(resolve => {
    execFile('osascript', ['-l', 'JavaScript', script, specFile, out], { timeout: 300000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      setTimeout(() => fs.rm(work, { recursive: true, force: true }, () => {}), 5000);
      if (!err) {
        let info = {}; try { info = JSON.parse(String(stdout).trim() || '{}'); } catch (_) { /* 무시 */ }
        resolve({ ok: true, path: out, errors: info.errors || [] });
        return;
      }
      const msg = String(stderr || err.message || '');
      if (/-1743|not authori[sz]ed|허용되지/i.test(msg)) resolve({ ok: false, error: 'iNumberz이 Numbers를 제어하도록 허용해 주세요. 시스템 설정 → 개인정보 보호 및 보안 → 자동화 → iNumberz → Numbers 켜기.' });
      else if (/-1728|-600|-10814|can.t get application|찾을 수 없/i.test(msg)) resolve({ ok: false, error: 'Numbers 앱을 찾지 못했어요. App Store에서 Numbers를 설치해 주세요.' });
      else if (err.killed) resolve({ ok: false, error: '시간이 너무 오래 걸려 멈췄어요.' });
      else resolve({ ok: false, error: msg.trim().split('\n').slice(-2).join(' ') || '알 수 없는 오류' });
    });
  });
});
ipcMain.handle('file:reveal', (_e, p) => { shell.showItemInFolder(p); });

/* ---------- 메뉴 ---------- */
function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [{ role: 'about', label: 'iNumberz 정보' }, { type: 'separator' }, { role: 'hide', label: '가리기' }, { role: 'hideOthers', label: '기타 가리기' }, { type: 'separator' }, { role: 'quit', label: '종료' }] },
    { label: '편집', submenu: [{ role: 'undo', label: '실행 취소' }, { role: 'redo', label: '실행 복귀' }, { type: 'separator' }, { role: 'cut', label: '오려두기' }, { role: 'copy', label: '복사하기' }, { role: 'paste', label: '붙여넣기' }, { role: 'selectAll', label: '모두 선택' }] },
    { label: '보기', submenu: [{ role: 'reload', label: '새로 고침' }, { role: 'toggleDevTools', label: '개발자 도구' }, { type: 'separator' }, { role: 'resetZoom', label: '실제 크기' }, { role: 'zoomIn', label: '확대' }, { role: 'zoomOut', label: '축소' }, { type: 'separator' }, { role: 'togglefullscreen', label: '전체 화면' }] },
    { label: '윈도우', submenu: [{ role: 'minimize', label: '최소화' }, { role: 'close', label: '닫기' }] }
  ]));
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1100, minHeight: 700, title: 'iNumberz',
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}
app.whenReady().then(() => { loadSettings(); fixPath(); ensureDirs(); buildMenu(); createWindow(); });
app.on('window-all-closed', () => app.quit());
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
