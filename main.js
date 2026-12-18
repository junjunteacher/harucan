/* 쌤의 하루칸 — 바탕화면 달력 & 메모지 · made by junjunT */
const { app, BrowserWindow, ipcMain, Menu, Tray, dialog, shell, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const SD = require('./renderer/shared.js');

app.setName('쌤의 하루칸');
app.setAppUserModelId('com.junjunt.ssamharukan');
app.setPath('userData', path.join(app.getPath('appData'), 'SsamHaruKan'));

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const DATA_DIR = app.getPath('userData');
const DATA_FILE = path.join(DATA_DIR, 'harukan-data.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const ICON = path.join(__dirname, 'build', 'icon.png');

let S = null;
let calWin = null, memoWin = null, settingsWin = null, tray = null;
const freeWins = new Map();
let quitting = false;
let ignoreMemoMoveUntil = 0;

/* ───────── 저장 ───────── */
function loadState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DATA_FILE)) return SD.normalize(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
  } catch (e) {
    try { fs.copyFileSync(DATA_FILE, DATA_FILE + '.broken-' + Date.now()); } catch (_) {}
  }
  return SD.defaultState();
}
let saveTimer = null;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); }
function saveNow() {
  clearTimeout(saveTimer);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(S));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) { console.error('save fail', e); }
}
function dailyBackup() {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const name = 'auto-' + ymd(new Date()) + '.json';
    const f = path.join(BACKUP_DIR, name);
    if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify(S));
    const list = fs.readdirSync(BACKUP_DIR).filter(n => n.startsWith('auto-')).sort();
    while (list.length > 7) fs.unlinkSync(path.join(BACKUP_DIR, list.shift()));
  } catch (_) {}
}
function ymd(d) { return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); }

function allWidgets() {
  return [calWin, memoWin, ...freeWins.values()].filter(w => w && !w.isDestroyed());
}
function allWins() { return [...allWidgets(), settingsWin].filter(w => w && !w.isDestroyed()); }

function patch(p, from) {
  const before = JSON.stringify(S.settings);
  SD.applyPatch(S, p);
  saveSoon();
  for (const w of allWins()) w.webContents.send('state:changed', { patch: p, from: from || 'main' });
  if (p.settings && JSON.stringify(S.settings) !== before) syncWindows();
}
function resetAll() {
  for (const w of allWins()) w.webContents.send('state:reset');
}

/* ───────── 창 ───────── */
function defaultCalBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const [cw, ch] = SD.SIZES.cal.M, [mw] = SD.SIZES.memo.M;
  return { x: wa.x + wa.width - cw - mw - 24, y: wa.y + 16, w: cw, h: ch };
}
function onScreen(b) {
  const ds = screen.getAllDisplays();
  return ds.some(d => {
    const a = d.workArea;
    return b.x + 60 > a.x && b.x < a.x + a.width - 40 && b.y + 30 > a.y && b.y < a.y + a.height - 30;
  });
}
function boundsOf(kind, id) {
  let b;
  if (kind === 'free') b = (S.free[id] || {}).b;
  else b = S.win[kind];
  if (!b || !onScreen(b)) {
    if (kind === 'cal') b = defaultCalBounds();
    else if (kind === 'memo') {
      const c = S.win.cal && onScreen(S.win.cal) ? S.win.cal : defaultCalBounds();
      const [mw, mh] = SD.SIZES.memo.M;
      b = { x: c.x + c.w, y: c.y, w: mw, h: mh };
    } else {
      const wa = screen.getPrimaryDisplay().workArea;
      const [fw, fh] = SD.SIZES.free.M;
      const n = freeWins.size;
      b = { x: wa.x + wa.width - fw - 40 - n * 24, y: wa.y + 400 + n * 24, w: fw, h: fh };
    }
  }
  return b;
}

function makeWidget(kind, id) {
  const b = boundsOf(kind, id);
  const w = new BrowserWindow({
    x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.w), height: Math.round(b.h),
    minWidth: 180, minHeight: 160,
    frame: false, transparent: true, resizable: false, hasShadow: false,
    skipTaskbar: true, minimizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: !!S.settings.alwaysOnTop, show: false, title: '쌤의 하루칸', icon: ICON,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  w.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { panel: kind, id: id || '' } });
  w.once('ready-to-show', () => { w.showInactive(); w.setOpacity(Number(S.settings.opacity) || 1); });
  w.on('system-context-menu', e => { e.preventDefault(); popupMenu(w, kind, id); });

  let tm = null;
  const remember = () => {
    clearTimeout(tm);
    tm = setTimeout(() => {
      if (w.isDestroyed()) return;
      const [x, y] = w.getPosition(), [ww, hh] = w.getSize();
      const nb = { x, y, w: ww, h: hh };
      if (kind === 'free') { if (S.free[id]) { S.free[id].b = nb; saveSoon(); } }
      else { S.win[kind] = nb; saveSoon(); }
    }, 250);
  };
  w.on('move', () => {
    if (kind === 'cal') placeMemo();
    if (kind === 'memo' && Date.now() > ignoreMemoMoveUntil && S.settings.attached && S.settings.layout !== 'memo') {
      S.settings.attached = false;
      patch({ settings: { attached: false } });
    }
    remember();
  });
  w.on('resize', () => { if (kind === 'cal') placeMemo(); remember(); });
  w.on('closed', () => {
    if (kind === 'cal') calWin = null;
    else if (kind === 'memo') memoWin = null;
    else freeWins.delete(id);
  });
  return w;
}

function placeMemo() {
  if (!S.settings.attached || !calWin || !memoWin || calWin.isDestroyed() || memoWin.isDestroyed()) return;
  const [x, y] = calWin.getPosition(), [cw, ch] = calWin.getSize();
  const lay = S.settings.layout;
  ignoreMemoMoveUntil = Date.now() + 300;
  if (lay === 'v') {
    const [, mh] = memoWin.getSize();
    memoWin.setBounds({ x, y: y + ch - 6, width: cw, height: mh });
  } else if (lay === 'h') {
    const [mw] = memoWin.getSize();
    memoWin.setBounds({ x: x + cw - 6, y, width: mw, height: ch });
  }
}

function syncWindows() {
  const st = S.settings;
  const needCal = st.layout !== 'memo';
  const needMemo = st.layout !== 'cal';
  if (needCal && !calWin) calWin = makeWidget('cal');
  if (!needCal && calWin) { calWin.destroy(); calWin = null; }
  if (needMemo && !memoWin) memoWin = makeWidget('memo');
  if (!needMemo && memoWin) { memoWin.destroy(); memoWin = null; }
  for (const id of Object.keys(S.free)) if (!freeWins.has(id)) freeWins.set(id, makeWidget('free', id));
  for (const [id, w] of freeWins) if (!S.free[id]) { w.destroy(); freeWins.delete(id); }
  for (const w of allWidgets()) {
    w.setAlwaysOnTop(!!st.alwaysOnTop, 'floating');
    w.setOpacity(Math.min(1, Math.max(0.3, Number(st.opacity) || 1)));
  }
  setTimeout(placeMemo, 50);
  applyAutoStart();
}

function applyAutoStart() {
  if (!app.isPackaged) return;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  try { app.setLoginItemSettings({ openAtLogin: !!S.settings.autoStart, path: exe, args: ['--autostart'] }); } catch (_) {}
}

function setWinSize(kind, id, key) {
  const [w, h] = SD.SIZES[kind][key];
  if (kind === 'free') {
    const win = freeWins.get(id); if (!win) return;
    win.setSize(w, h);
    S.free[id].size = key; patch({ free: { [id]: S.free[id] } });
    return;
  }
  const win = kind === 'cal' ? calWin : memoWin;
  if (win) win.setSize(w, h);
  patch({ settings: { [kind + 'Size']: key } });
  placeMemo();
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 560, height: 760, minWidth: 460, minHeight: 500, title: '쌤의 하루칸 설정', icon: ICON,
    autoHideMenuBar: true, backgroundColor: '#F6F3EC',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  settingsWin.setMenu(null);
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { panel: 'settings' } });
  settingsWin.on('closed', () => { settingsWin = null; });
}

/* ───────── 메모장 ───────── */
function addFree() {
  const id = 'f' + Date.now().toString(36);
  const near = memoWin || calWin;
  let b;
  if (near) {
    const [x, y] = near.getPosition(), [, h] = near.getSize();
    const [fw, fh] = SD.SIZES.free.M;
    const n = Object.keys(S.free).length;
    b = { x: x + n * 22, y: y + h + 8 + n * 22, w: fw, h: fh };
    if (!onScreen(b)) b = null;
  }
  const colors = ['lemon', 'mint', 'sakura', 'sky', 'lavender', 'peach'];
  const item = { title: '메모장', color: colors[Object.keys(S.free).length % colors.length], size: 'M', lines: [{ t: '', k: 0 }], order: Date.now() };
  if (b) item.b = b;
  patch({ free: { [id]: item } });
  if (!freeWins.has(id)) freeWins.set(id, makeWidget('free', id));
}
async function removeFree(id, parent) {
  const f = S.free[id]; if (!f) return;
  const hasText = (f.lines || []).some(l => (l.t || '').trim());
  if (hasText) {
    const r = await dialog.showMessageBox(parent, {
      type: 'question', buttons: ['지우기', '취소'], defaultId: 1, cancelId: 1,
      title: '메모장 지우기', message: `「${f.title || '메모장'}」 메모장을 지울까요?`, detail: '안에 적힌 글도 함께 지워집니다.'
    });
    if (r.response !== 0) return;
  }
  patch({ free: { [id]: null } });
  const w = freeWins.get(id); if (w) { w.destroy(); freeWins.delete(id); }
}

/* ───────── 사진·백업 ───────── */
async function pickPhoto(parent) {
  const r = await dialog.showOpenDialog(parent, { title: '제목 옆에 넣을 그림 고르기', properties: ['openFile'], filters: [{ name: '그림', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  let img = nativeImage.createFromPath(r.filePaths[0]);
  if (img.isEmpty()) { dialog.showMessageBox(parent, { type: 'warning', message: '이 그림은 열 수 없어요. PNG나 JPG 파일로 다시 골라 주세요.' }); return null; }
  const { width, height } = img.getSize();
  const side = Math.min(width, height);
  img = img.crop({ x: Math.floor((width - side) / 2), y: Math.floor((height - side) / 2), width: side, height: side }).resize({ width: 320, height: 320, quality: 'best' });
  const isPng = /\.png$/i.test(r.filePaths[0]);
  const src = isPng ? img.toDataURL() : 'data:image/jpeg;base64,' + img.toJPEG(88).toString('base64');
  patch({ photo: { src } });
  return src;
}
async function exportBackup(parent) {
  const r = await dialog.showSaveDialog(parent, { title: '메모 백업하기', defaultPath: path.join(app.getPath('documents'), `쌤의하루칸_백업_${ymd(new Date())}.json`), filters: [{ name: '쌤의 하루칸 백업', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  const out = Object.assign({}, S, { exportedAt: new Date().toISOString() });
  fs.writeFileSync(r.filePath, JSON.stringify(out, null, 1), 'utf8');
  dialog.showMessageBox(parent, { type: 'info', title: '백업 완료', message: '메모와 설정을 파일 하나로 저장했어요.', detail: r.filePath });
  return true;
}
async function importBackup(parent) {
  const r = await dialog.showOpenDialog(parent, { title: '백업 불러오기', properties: ['openFile'], filters: [{ name: '쌤의 하루칸 백업', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return false;
  let data;
  try { data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch (e) { data = null; }
  if (!data || typeof data !== 'object' || !data.notes) {
    dialog.showMessageBox(parent, { type: 'error', message: '쌤의 하루칸 백업 파일이 아니에요.' });
    return false;
  }
  const ok = await dialog.showMessageBox(parent, {
    type: 'question', buttons: ['불러오기', '취소'], defaultId: 0, cancelId: 1, title: '백업 불러오기',
    message: '지금 메모를 백업 파일 내용으로 바꿀까요?', detail: '바꾸기 전 지금 메모는 저장 폴더의 backups 안에 따로 남겨 둡니다.'
  });
  if (ok.response !== 0) return false;
  try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); fs.writeFileSync(path.join(BACKUP_DIR, 'before-import-' + Date.now() + '.json'), JSON.stringify(S)); } catch (_) {}
  const keepWin = S.win;
  delete data.exportedAt;
  S = SD.normalize(data);
  S.win = keepWin;
  saveNow();
  for (const [, w] of freeWins) w.destroy();
  freeWins.clear();
  syncWindows();
  resetAll();
  return true;
}

/* ───────── 오른쪽 클릭 메뉴 ───────── */
function radioColors(current, onPick, withAuto) {
  const items = [];
  if (withAuto) items.push({ label: '계절 테마에 맞추기', type: 'radio', checked: current === 'auto', click: () => onPick('auto') }, { type: 'separator' });
  for (const [k, c] of Object.entries(SD.COLORS)) items.push({ label: c.name, type: 'radio', checked: current === k, click: () => onPick(k) });
  return items;
}
function sizeItems(kind, id) {
  const cur = kind === 'free' ? (S.free[id] || {}).size : S.settings[kind + 'Size'];
  return Object.keys(SD.SIZES[kind]).map(k => ({ label: SD.SIZE_NAMES[k], type: 'radio', checked: cur === k, click: () => setWinSize(kind, id, k) }));
}
function popupMenu(win, kind, id) {
  const st = S.settings;
  const set = (o) => patch({ settings: o });
  const send = (ch, v) => allWidgets().forEach(w => w.webContents.send(ch, v));
  const tpl = [];

  if (kind === 'free' && S.free[id]) {
    const f = S.free[id];
    tpl.push(
      { label: `🗒  「${f.title || '메모장'}」`, enabled: false },
      { label: '🎨  이 메모장 색', submenu: radioColors(f.color, k => patch({ free: { [id]: Object.assign({}, S.free[id], { color: k }) } }), false) },
      { label: '📏  이 메모장 크기', submenu: sizeItems('free', id) },
      { label: '🗑  이 메모장 지우기', click: () => removeFree(id, win) },
      { type: 'separator' }
    );
  }

  tpl.push(
    { label: '📅  오늘로 가기', click: () => send('cmd', 'today') },
    { label: '🌸  계절 테마', submenu: [['auto', '달에 맞춰 자동'], ['spring', '봄'], ['summer', '여름'], ['autumn', '가을'], ['winter', '겨울'], ['plain', '기본(꾸밈 없음)']]
        .map(([k, n]) => ({ label: n, type: 'radio', checked: st.season === k, click: () => set({ season: k, calColor: 'auto', memoColor: 'auto' }) })) },
    { label: '🎨  달력 색', submenu: radioColors(st.calColor, k => set({ calColor: k }), true) },
    { label: '📝  메모지 색', submenu: radioColors(st.memoColor, k => set({ memoColor: k }), true) },
    { type: 'separator' },
    { label: '🧭  배치', submenu: [
      ...[['h', '가로 (달력 | 메모지)'], ['v', '세로 (달력 위, 메모지 아래)'], ['cal', '달력만'], ['memo', '메모지만']]
        .map(([k, n]) => ({ label: n, type: 'radio', checked: st.layout === k, click: () => set({ layout: k, attached: true }) })),
      { type: 'separator' },
      { label: st.attached ? '메모지가 달력에 붙어 있어요' : '📎 메모지를 달력에 다시 붙이기', enabled: !st.attached && st.layout !== 'cal' && st.layout !== 'memo', click: () => set({ attached: true }) }
    ] },
    { label: '📏  크기', submenu: [
      { label: '달력', submenu: sizeItems('cal') },
      { label: '메모지', submenu: sizeItems('memo') }
    ] },
    { label: '✅  다가오는 할 일', submenu: [
      { label: '메모지에 보이기 (오늘~모레)', type: 'checkbox', checked: !!st.upcoming, click: () => set({ upcoming: !st.upcoming }) },
      { type: 'separator' },
      ...[[11, '글자 작게'], [13, '글자 보통'], [15, '글자 크게'], [18, '글자 아주 크게']]
        .map(([v, n]) => ({ label: n, type: 'radio', checked: Number(st.upcomingFont) === v, click: () => set({ upcomingFont: v }) }))
    ] },
    { label: '🔤  메모 글자 크기', submenu: [[12, '작게'], [14, '보통'], [16, '크게'], [19, '아주 크게']]
        .map(([v, n]) => ({ label: n, type: 'radio', checked: Number(st.memoFont) === v, click: () => set({ memoFont: v }) })) },
    { label: '🖼  제목 옆 사진', submenu: [
      { label: S.photo.src ? '사진 바꾸기…' : '사진 넣기…', click: () => pickPhoto(win) },
      { type: 'separator' },
      ...[['circle', '동그라미'], ['heart', '하트'], ['round', '둥근 네모'], ['star', '별'], ['square', '네모']]
        .map(([k, n]) => ({ label: n, type: 'radio', checked: S.photo.shape === k, click: () => patch({ photo: { shape: k } }) })),
      { type: 'separator' },
      { label: '사진 빼기', enabled: !!S.photo.src, click: () => patch({ photo: { src: null } }) }
    ] },
    { label: '🗒  메모장 하나 더 붙이기', click: () => addFree() },
    { type: 'separator' },
    { label: '📌  항상 위에 보이기', type: 'checkbox', checked: !!st.alwaysOnTop, click: () => set({ alwaysOnTop: !st.alwaysOnTop }) },
    { label: '🌫  투명도', submenu: [[1, '100% (불투명)'], [0.92, '90%'], [0.82, '80%'], [0.7, '70%'], [0.55, '55%']]
        .map(([v, n]) => ({ label: n, type: 'radio', checked: Math.abs(Number(st.opacity) - v) < 0.02, click: () => set({ opacity: v }) })) },
    { label: '⚙️  설정…', click: () => openSettings() },
    { type: 'separator' },
    { label: '⏻  위젯 끄기', click: () => { quitting = true; app.quit(); } }
  );
  Menu.buildFromTemplate(tpl).popup({ window: win });
}

/* ───────── IPC ───────── */
ipcMain.handle('state:get', () => S);
ipcMain.on('state:patch', (e, { patch: p, from }) => patch(p, from));
ipcMain.on('menu:open', (e, { panel, id }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (win) popupMenu(win, panel, id);
});
ipcMain.on('win:resize', (e, { w, h }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return;
  win.setSize(Math.max(180, Math.round(w)), Math.max(160, Math.round(h)));
});
ipcMain.handle('photo:pick', e => pickPhoto(BrowserWindow.fromWebContents(e.sender)));
ipcMain.handle('backup:export', e => exportBackup(BrowserWindow.fromWebContents(e.sender)));
ipcMain.handle('backup:import', e => importBackup(BrowserWindow.fromWebContents(e.sender)));
ipcMain.on('folder:open', () => shell.openPath(DATA_DIR));
ipcMain.on('free:add', () => addFree());
ipcMain.on('free:remove', (e, id) => removeFree(id, BrowserWindow.fromWebContents(e.sender)));
ipcMain.on('settings:open', () => openSettings());
ipcMain.on('app:quit', () => { quitting = true; app.quit(); });
ipcMain.on('win:size', (e, { kind, id, key }) => setWinSize(kind, id, key));
ipcMain.handle('app:info', () => ({ version: app.getVersion(), dataDir: DATA_DIR, packaged: app.isPackaged }));

/* ───────── 시작 ───────── */
function makeTray() {
  let img = nativeImage.createFromPath(ICON);
  if (!img.isEmpty()) img = img.resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('쌤의 하루칸');
  const showAll = () => { syncWindows(); allWidgets().forEach(w => w.showInactive()); };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '쌤의 하루칸 보이기', click: showAll },
    { label: '메모장 하나 더 붙이기', click: () => addFree() },
    { label: '설정…', click: () => openSettings() },
    { type: 'separator' },
    { label: '위젯 끄기', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', showAll);
}

app.on('second-instance', () => { syncWindows(); allWidgets().forEach(w => w.showInactive()); });
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  S = loadState();
  if (!S.settings.calSize) S.settings.calSize = 'M';
  if (!S.settings.memoSize) S.settings.memoSize = 'M';
  makeTray();
  syncWindows();
  dailyBackup();
  screen.on('display-removed', () => setTimeout(() => { for (const w of allWidgets()) { const [x, y] = w.getPosition(), [ww, hh] = w.getSize(); if (!onScreen({ x, y, w: ww, h: hh })) { const a = screen.getPrimaryDisplay().workArea; w.setPosition(a.x + 40, a.y + 40); } } }, 500));
});
app.on('window-all-closed', () => { /* 트레이에 남아 있음 — 위젯 끄기로만 종료 */ });
app.on('before-quit', () => { quitting = true; saveNow(); });
