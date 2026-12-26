#!/usr/bin/env node
/**
 * GitHub Desktop 中文翻译模式 — 开关工具
 *
 *   node tools/zh-mode.cjs            交互式菜单（双击 中文模式.cmd 走这里）
 *   node tools/zh-mode.cjs on         开启中文
 *   node tools/zh-mode.cjs off        还原英文
 *   node tools/zh-mode.cjs status     查看状态
 *   node tools/zh-mode.cjs --path "D:\\xxx\\GitHub Desktop"   指定安装根目录
 *
 * 原理：GitHub Desktop 是 Electron 应用，界面文本直接写在 resources/app/renderer.js / main.js
 * 的字符串字面量里。本工具按字典把整条 "英文" 字面量替换成 "中文"，不改逻辑代码，
 * 并在替换前自动备份两个文件，随时可以一键还原。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const DICT_PATH = path.join(ROOT, 'dict', 'zh-CN.json');
const CONFIG_PATH = path.join(ROOT, 'config.json');
const BACKUP_DIRNAME = '.zh-backup';
const TARGETS = ['renderer.js', 'main.js'];

const c = (code, s) => (process.stdout.isTTY ? `\u001b[${code}m${s}\u001b[0m` : s);
const ok = (s) => c('32', s);
const warn = (s) => c('33', s);
const err = (s) => c('31', s);

function die(msg) {
  console.error(err('✗ ' + msg));
  process.exit(1);
}

function loadJSON(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
}

function locateInstallRoot(explicit) {
  if (explicit) return explicit;
  if (fs.existsSync(CONFIG_PATH)) {
    const cfg = loadJSON(CONFIG_PATH);
    if (cfg.installRoot && fs.existsSync(cfg.installRoot)) return cfg.installRoot;
  }
  const local = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'GitHubDesktop');
  if (fs.existsSync(local)) {
    try {
      const real = fs.realpathSync(local);
      if (fs.existsSync(real)) return real;
    } catch (e) {
      /* 搬家后的断链 junction，忽略 */
    }
  }
  return null;
}

function currentVersionDir(root) {
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^app-\d/.test(d.name))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!dirs.length) return null;
  const name = dirs[dirs.length - 1];
  return { name, dir: path.join(root, name) };
}

function appFiles(versionDir) {
  const app = path.join(versionDir, 'resources', 'app');
  return { app, files: TARGETS.map((f) => path.join(app, f)).filter((p) => fs.existsSync(p)) };
}

function statePath(versionDir) {
  return path.join(versionDir, BACKUP_DIRNAME, 'state.json');
}

function readState(versionDir) {
  const p = statePath(versionDir);
  if (!fs.existsSync(p)) return null;
  try { return loadJSON(p); } catch { return null; }
}

function isRunning() {
  try {
    const out = cp.execFileSync('tasklist', ['/FI', 'IMAGENAME eq GitHubDesktop.exe', '/NH'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return /GitHubDesktop\.exe/i.test(out);
  } catch { return false; }
}

function ensureNotRunning() {
  if (!isRunning()) return;
  die('GitHub Desktop 正在运行。请先完全退出（托盘图标也要退出），再执行。');
}

function syntaxCheck(file) {
  const node = process.execPath;
  try {
    cp.execFileSync(node, ['--check', file], { stdio: ['ignore', 'ignore', 'pipe'] });
    return null;
  } catch (e) {
    return (e.stderr && e.stderr.toString().trim().split('\n')[0]) || e.message;
  }
}

function quoteLiteral(s) {
  return '"' + s + '"';
}

function applyTemplates(src, rules) {
  let out = src;
  let hits = 0;
  for (const r of rules || []) {
    let re;
    try { re = new RegExp(r.pattern, r.flags || 'g'); } catch (e) { continue; }
    out = out.replace(re, (...args) => {
      const groups = args.slice(1, args.length - 2);
      let rep = r.replacement;
      for (let i = groups.length; i >= 1; i--) {
        if (groups[i - 1] === undefined) continue;
        rep = rep.split('$' + i).join(groups[i - 1]);
      }
      hits++;
      return rep;
    });
  }
  return { out, hits };
}
function applyTranslation(src, entries) {
  let out = src;
  let hits = 0;
  for (const [en, zh] of Object.entries(entries)) {
    for (const q of ['"', "'"]) {
      if (q === "'" && (/['\\]/.test(en) || /['\\]/.test(zh))) continue;
      const pat = q + en + q;
      if (out.indexOf(pat) === -1) continue;
      const parts = out.split(pat);
      hits += parts.length - 1;
      out = parts.join(q + zh + q);
    }
  }
  return { out, hits };
}

function cmdStatus(root) {
  const v = currentVersionDir(root);
  if (!v) die('安装目录里没有 app-<版本> 文件夹：' + root);
  const st = readState(v.dir);
  console.log('安装目录 : ' + root);
  console.log('当前版本 : ' + v.name);
  console.log('运行状态 : ' + (isRunning() ? '正在运行' : '未运行'));
  if (st) {
    console.log('中文模式 : ' + ok('已开启') + `（${st.appliedAt} 替换 ${st.hits} 处，字典 ${st.entries} 条）`);
  } else {
    console.log('中文模式 : 未开启（官方英文原版）');
  }
  return { root, v, st };
}

function cmdOn(root) {
  ensureNotRunning();
  const v = currentVersionDir(root);
  if (!v) die('安装目录里没有 app-<版本> 文件夹：' + root);
  if (readState(v.dir)) {
    // 已经打过补丁：先恢复官方原文再重打一遍，这样换了字典也能刷新，且始终从干净状态出发
    restoreFromBackup(v.dir);
  }
  if (!fs.existsSync(DICT_PATH)) die('字典不存在：' + DICT_PATH + '（先运行 tools/build-dict.cjs）');
  const dict = loadJSON(DICT_PATH);
  const entries = dict.entries || {};
  const { app, files } = appFiles(v.dir);
  if (!files.length) die('没找到 renderer.js / main.js：' + app);

  const backupDir = path.join(v.dir, BACKUP_DIRNAME);
  fs.mkdirSync(backupDir, { recursive: true });

  // 1. 先算好新内容并做语法检查（写临时文件，检查通过才落地）
  const staged = [];
  let totalHits = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const a = applyTranslation(src, entries);
    const b = applyTemplates(a.out, dict.templates);
    const out = b.out;
    const hits = a.hits + b.hits;
    if (!hits) continue;
    const tmp = f + '.zh-tmp.js';
    fs.writeFileSync(tmp, out, 'utf8');
    const bad = syntaxCheck(tmp);
    if (bad) {
      fs.unlinkSync(tmp);
      die(`替换后语法检查没通过（${path.basename(f)}）：${bad}\n已放弃本次操作，未改动任何文件。`);
    }
    staged.push({ file: f, tmp, srcPath: f, backup: path.join(backupDir, path.basename(f)), hits });
    totalHits += hits;
  }
  if (!staged.length) die('字典里的词条在当前版本里一个都没匹配到。');

  // 2. 备份 + 落地
  for (const s of staged) {
    if (!fs.existsSync(s.backup)) fs.copyFileSync(s.srcPath, s.backup);
    fs.renameSync(s.tmp, s.srcPath);
  }

  fs.writeFileSync(
    statePath(v.dir),
    JSON.stringify({ version: v.name, appliedAt: new Date().toISOString().slice(0, 19).replace('T', ' '), hits: totalHits, entries: Object.keys(entries).length }, null, 1),
    'utf8'
  );

  console.log(ok('✓ 中文模式已开启'));
  console.log(`  版本 ${v.name}，替换 ${totalHits} 处，字典 ${Object.keys(entries).length} 条`);
  console.log(`  原文件备份在 ${backupDir}`);
  console.log('  现在启动 GitHub Desktop 就能看到中文界面；想还原就再运行一次本工具选「还原英文」。');
}

function restoreFromBackup(versionDir) {
  const backupDir = path.join(versionDir, BACKUP_DIRNAME);
  let restored = 0;
  for (const f of TARGETS) {
    const bak = path.join(backupDir, f);
    const dst = path.join(versionDir, 'resources', 'app', f);
    if (fs.existsSync(bak) && fs.existsSync(dst)) {
      fs.copyFileSync(bak, dst);
      restored++;
    }
  }
  return restored;
}

function cmdOff(root) {
  ensureNotRunning();
  const v = currentVersionDir(root);
  if (!v) die('安装目录里没有 app-<版本> 文件夹：' + root);
  const st = readState(v.dir);
  const backupDir = path.join(v.dir, BACKUP_DIRNAME);
  const restored = restoreFromBackup(v.dir);
  if (!restored) {
    console.log(warn('没有找到备份，无法还原。'));
    return;
  }
  if (st) fs.unlinkSync(statePath(v.dir));
  console.log(ok(`✓ 已还原官方英文原版（恢复 ${restored} 个文件）`));
}

function menu(root) {
  console.log('GitHub Desktop 中文翻译模式');
  console.log('');
  const { st } = cmdStatus(root);
  console.log('');
  console.log('  [1] 开启中文');
  console.log('  [2] 还原英文');
  console.log('  [3] 刷新状态');
  console.log('  [0] 退出');
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
  rl.question('\n请选择: ', (ans) => {
    rl.close();
    const a = String(ans).trim();
    console.log('');
    if (a === '1') cmdOn(root);
    else if (a === '2') cmdOff(root);
    else if (a === '3') menu(root);
  });
}

const argv = process.argv.slice(2);
let explicitRoot = null;
const pi = argv.indexOf('--path');
if (pi !== -1) { explicitRoot = argv[pi + 1]; argv.splice(pi, 2); }
const cmd = argv[0] || 'menu';

const root = locateInstallRoot(explicitRoot);
if (!root) {
  die('没找到 GitHub Desktop 安装目录。请编辑 ' + CONFIG_PATH + ' 的 installRoot，或加 --path 指定。');
}
if (!fs.existsSync(root)) die('安装目录不存在：' + root);

if (cmd === 'on') cmdOn(root);
else if (cmd === 'off') cmdOff(root);
else if (cmd === 'status') cmdStatus(root);
else if (cmd === 'menu') menu(root);
else {
  console.log('用法: node tools/zh-mode.cjs [on|off|status|menu] [--path <安装根目录>]');
}
