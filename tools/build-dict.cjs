#!/usr/bin/env node
/**
 * 生成 dict/zh-CN.json：把 lldwb/github-desktop-zh-cn 的 3.6.0 字典（GPL-3.0）
 * 裁剪成“可以整条字符串字面量替换”的词条，并合并本仓库的 dict/extra.json。
 *
 * 用法: node tools/build-dict.cjs [安装根目录]
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'dict', 'source-3.6.0.json');
const EXTRA = path.join(ROOT, 'dict', 'extra.json');
const OUT = path.join(ROOT, 'dict', 'zh-CN.json');
const REPORT = path.join(ROOT, 'dict', 'build-report.txt');

const raw = JSON.parse(fs.readFileSync(SRC, 'utf8').replace(/^\uFEFF/, ''));
const plain = {};
for (const s of ['common', 'windows']) {
  for (const [k, v] of Object.entries(raw[s] || {})) if (!k.includes('|')) plain[k] = v;
}

// 模板字符串规则：官方文案里 `` `Pull ${remote}` `` 这种带插值的，字面量替换碰不到，
// 用一组限定在反引号里的正则改写（只改文案、保留插值）。
const TEMPLATE_RULES = [
  [/`Pull \$\{([^{}]+)\} \$\{[^{}]*\?"commit":"commits"\} from the \$\{([^{}]+)\} remote`/g, '`从 ${$2} 远程拉取 ${$1} 个提交`'],
  [/`Pull \$\{([^{}]+)\} with rebase`/g, '`拉取 ${$1}（变基）`'],
  [/`Pull \$\{([^{}]+)\}`/g, '`拉取 ${$1}`'],
  [/`Push \$\{([^{}]+)\} to the \$\{([^{}]+)\} remote`/g, '`把 ${$1} 推送到 ${$2} 远程`'],
  [/`Push \$\{([^{}]+)\}`/g, '`推送 ${$1}`'],
  [/`Fetch \$\{([^{}]+)\}`/g, '`获取 ${$1}`'],
  [/`Open in \$\{([^{}]+)\}`/g, '`在 ${$1} 中打开`'],
  [/ changed file\$\{[A-Za-z_$][\w$]*\([^{}()]*\)\}/g, ' 个文件有改动'],
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function keyOk(k) {
  return typeof k === 'string' && k.length >= 2 && k.length <= 300 && /[A-Za-z]/.test(k) && !/["\\\r\n]/.test(k) && k.trim() !== '';
}
// 值要能安全塞进双引号 JS 字面量
function valOk(v) {
  return typeof v === 'string' && v.length >= 1 && v.length <= 500 && !/["\\\r\n]/.test(v);
}

// 只看字面量本身是否处在逻辑上下文（比较 / 查表 / 对象键 / 集合），不看邻近整段代码
const OPS = '(?:===|!==|==|!=|\\.includes\\(|\\.indexOf\\(|\\.startsWith\\(|\\.endsWith\\(|\\.has\\()';
const RISK_BEFORE = new RegExp('(?:(?:' + OPS + ')|\\bcase|switch\\s*\\()\\s*$');
const RISK_AFTER = new RegExp('^\\s*(?:' + OPS + '|\\bin\\s+[A-Za-z_$*]|\\)\\s*\\.\\s*(?:includes|indexOf|has)\\()');

function riskyOccurrence(before, after) {
  if (RISK_BEFORE.test(before)) return true;
  if (RISK_AFTER.test(after)) return true;
  if (/\[\s*$/.test(before)) return true;
  if (/^\s*\]\s*\.\s*(?:includes|indexOf|some|every|has)\(/.test(after)) return true;
  if (/^\s*:/.test(after) && /[{,]\s*$/.test(before)) return true; // 对象键（三元分支不算）
  if (/new\s+Set\(\s*$/.test(before)) return true;
  return false;
}

function findApp(installRoot) {
  const dirs = fs
    .readdirSync(installRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^app-\d/.test(d.name))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!dirs.length) throw new Error('未找到 app-<版本> 目录：' + installRoot);
  const ver = dirs[dirs.length - 1];
  return { ver, app: path.join(installRoot, ver, 'resources', 'app') };
}

function loadBundles(app) {
  const files = {};
  const backup = path.join(path.dirname(path.dirname(app)), '.zh-backup');
  for (const f of ['renderer.js', 'main.js']) {
    // 已经汉化过时，拿备份里的官方英文原文来扫描
    const b = path.join(backup, f);
    const p = fs.existsSync(b) ? b : path.join(app, f);
    if (fs.existsSync(p)) files[f] = fs.readFileSync(p, 'utf8');
  }
  return files;
}

const cfgPath = path.join(ROOT, 'config.json');
const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
const root = process.argv[2] || cfg.installRoot;
if (!root) throw new Error('用法: node tools/build-dict.cjs <GitHub Desktop 安装根目录>');

const { ver, app } = findApp(root);
const files = loadBundles(app);

const entries = {};
const skipped = {};
const missing = [];
let filtered = 0;

for (const [k, v] of Object.entries(plain)) {
  if (!keyOk(k) || !valOk(v)) { filtered++; continue; }
  const forms = ['"' + k + '"'];
  if (!/['\\\r\n]/.test(k) && !/['\\\r\n]/.test(v)) forms.push("'" + k + "'");
  let total = 0;
  let danger = null;
  for (const [fname, src] of Object.entries(files)) {
    for (const raw of forms) {
      let idx = -1;
      while ((idx = src.indexOf(raw, idx + 1)) !== -1) {
        total++;
        if (danger) break;
        const before = src.slice(Math.max(0, idx - 40), idx);
        const after = src.slice(idx + raw.length, idx + raw.length + 40);
        if (riskyOccurrence(before, after)) danger = fname + ': …' + before.slice(-32) + raw + after.slice(0, 32);
      }
      if (danger) break;
    }
    if (danger) break;
  }
  if (!total) { missing.push(k); continue; }
  if (danger) skipped[k] = { zh: v, why: danger.replace(/\s+/g, ' ') };
  else entries[k] = v;
}

let extraCount = 0;
if (fs.existsSync(EXTRA)) {
  const extra = JSON.parse(fs.readFileSync(EXTRA, 'utf8').replace(/^\uFEFF/, ''));
  for (const [k, v] of Object.entries(extra.entries || {})) {
    if (!keyOk(k) || !valOk(v)) continue;
    entries[k] = v;
    extraCount++;
  }
}

const out = {
  note: '由 tools/build-dict.cjs 生成：lldwb/github-desktop-zh-cn 3.6.0 字典（GPL-3.0）裁剪 + dict/extra.json 补充。只替换整条字符串字面量。',
  sourceVersion: '3.6.0',
  targetVersion: ver,
  builtAt: new Date().toISOString(),
  entries,
  templates: TEMPLATE_RULES.map(([re, replacement]) => ({ pattern: re.source, flags: re.flags, replacement })),
  skipped,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1), 'utf8');

const lines = [
  `目标版本: ${ver}`,
  `候选词条: ${Object.keys(plain).length}`,
  `过滤(含引号/换行/非文本): ${filtered}`,
  `可替换词条: ${Object.keys(entries).length}（其中补充 ${extraCount} 条）`,
  `因疑似逻辑上下文跳过: ${Object.keys(skipped).length}`,
  `本包内未出现: ${missing.length}`,
  '',
  '== 跳过的词条 ==',
  ...Object.entries(skipped).map(([k, v]) => `  ${JSON.stringify(k)} => ${JSON.stringify(v.zh)}  [${v.why}]`),
];
fs.writeFileSync(REPORT, lines.join('\n'), 'utf8');
console.log(lines.slice(0, 7).join('\n'));
