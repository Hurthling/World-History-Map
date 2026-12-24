// =============================================================================
// apply-package.mjs — moves a package into the registers (only after the owner's «применяй»).
//   node tools/historical/apply-package.mjs --pkg <package> [--approve "E0012, C0031, states:estonia 1940"] [--write]
//   node tools/historical/apply-package.mjs --approve "E0012" [--write]     rows already in the registers
// Without --write only shows what would change. First the preview is built with the package: any
// error there stops everything. The mark «не согласовано» is taken off only from the rows named in
// --approve (approving an event does not approve its changes); on the others it stays and keeps
// stopping the publication. A name that matches no such row is an error, so a typo cannot pass.
// A row is named by its key: ID; for states «ID год»; for base the unit. If the same key is marked
// in two tables, put the table first: «base:GEA».
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadTables, readTsv, writeTsv, COLUMNS, keyOf } from './tables.mjs';
import { ROOT, REG, PREVIEW, arg } from './paths.mjs';

const reg = arg('reg') || REG, pkg = arg('pkg'), out = arg('out') || PREVIEW, WRITE = process.argv.includes('--write'), MARK = 'не согласовано';
const stop = list => { console.error('СТОП, реестры не изменены:\n' + list.map(x => '  - ' + x).join('\n')); process.exit(1); };
const approve = (arg('approve') || '').split(/[,;]/).map(s => s.trim()).filter(Boolean);
if (!pkg && !approve.length) stop(['нужен --pkg или --approve']);
if (pkg && !fs.existsSync(pkg)) stop([`нет папки пакета ${pkg}`]);
if (pkg) {
  const known = [...Object.keys(COLUMNS), 'raw', 'shapes'], odd = fs.readdirSync(pkg).filter(f => !known.includes(f) && !f.endsWith('.md'));
  if (odd.length) stop(odd.map(f => `в пакете лишнее: ${f}`));
}

// --- the preview with the package ---------------------------------------------------------
try {
  const log = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'historical', 'build.mjs'), '--reg', reg, ...(pkg ? ['--pkg', pkg] : []), '--out', out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  console.log(log);
} catch (e) { stop([(e.stderr || e.message).trim()]); }

// --- marks ----------------------------------------------------------------------------------
const { t: before } = loadTables(reg), { t, errors } = loadTables(reg, pkg);
if (errors.length) stop(errors);
const files = Object.keys(COLUMNS), name = f => f.replace('.tsv', ''), marked = [];
for (const f of files) for (const r of t[name(f)]) if (r['Отметка'] === MARK) marked.push({ f, r, key: keyOf(f, r) });
const bad = [], cleared = [];
for (const a of approve) {
  const m = /^([a-z]+):(.+)$/.exec(a), hit = marked.filter(x => m && COLUMNS[m[1] + '.tsv'] ? name(x.f) === m[1] && x.key === m[2].trim() : x.key === a);
  if (hit.length !== 1) bad.push(hit.length ? `--approve ${a}: такая запись есть в таблицах ${hit.map(x => name(x.f)).join(', ')} — укажи таблицу, например ${name(hit[0].f)}:${a}` : `--approve ${a}: нет такой записи с отметкой «${MARK}»`);
  else cleared.push(hit[0]);
}
if (bad.length) stop(bad);
for (const x of cleared) x.r['Отметка'] = '';

// --- what changes ---------------------------------------------------------------------------
const lines = [], writes = [];
for (const f of files) {
  const old = new Map(before[name(f)].map(r => [keyOf(f, r), r])), now = new Map(t[name(f)].map(r => [keyOf(f, r), r])), diff = [];
  for (const [k, r] of now) {
    const o = old.get(k);
    if (!o) { diff.push(`+ ${k}`); continue; }
    const cells = Object.keys(r).filter(c => (o[c] ?? '') !== r[c]);
    if (cells.length) diff.push(`~ ${k}: ` + cells.map(c => `${c} «${o[c] ?? ''}» → «${r[c]}»`).join('; '));
  }
  for (const k of old.keys()) if (!now.has(k)) diff.push(`− ${k}`);
  if (!diff.length) continue;
  const head = [...new Set([...(COLUMNS[f] || []), ...t[name(f)].flatMap(r => Object.keys(r))])];
  writes.push([f, head, t[name(f)]]); lines.push(`\n### ${f}`, ...diff);
}
const shapes = [], used = new Set([...t.changes, ...t.fixes].map(r => r['Контур'])), dir = pkg && path.join(pkg, 'shapes');
if (dir && fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.geojson') || !used.has(f.replace('.geojson', ''))) stop([`shapes/${f}: ни одна запись на этот контур не ссылается`]);
  const to = path.join(reg, 'shapes', f), text = fs.readFileSync(path.join(dir, f)), old = fs.existsSync(to) ? fs.readFileSync(to) : null;
  if (old?.equals(text)) continue;
  shapes.push([to, text]); lines.push(old ? `~ контур ${f} заменён` : `+ контур ${f}`);
}
const colours = fs.readFileSync(path.join(out, 'colors.json'), 'utf8'), cFile = path.join(reg, 'colors.json');
const newColours = !fs.existsSync(cFile) || fs.readFileSync(cFile, 'utf8') !== colours;
if (newColours) lines.push('~ colors.json: цвета новых держав (в отчёте выше)');
console.log('\n## Что изменится в реестрах' + (lines.length ? '\n' + lines.join('\n') : '\n\nничего'));
const left = marked.filter(x => !cleared.includes(x)).map(x => `${name(x.f)}:${x.key}`);
console.log(`\nОдобрено поимённо: ${cleared.map(x => `${name(x.f)}:${x.key}`).join(', ') || 'нет'}.\nОсталось «${MARK}»: ${left.join(', ') || 'нет'}.`);
if (!WRITE) { console.log('\nНичего не записано. Записать: та же команда с --write.'); process.exit(0); }

for (const [to, text] of shapes) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); }
for (const [f, head, rows] of writes) writeTsv(path.join(reg, f), head, rows);
if (newColours) fs.writeFileSync(cFile, colours);
const after = loadTables(reg);
const same = f => JSON.stringify(after.t[name(f)].map(r => Object.values(r))) === JSON.stringify(t[name(f)].map(r => writes.find(w => w[0] === f) ? writes.find(w => w[0] === f)[1].map(c => r[c] ?? '') : Object.values(r)));
const broken = files.filter(f => !same(f));
if (after.errors.length || broken.length) { console.error('ОШИБКА: реестры записаны, но читаются иначе: ' + [...after.errors, ...broken].join('; ')); process.exit(1); }
console.log('\nЗаписано: ' + ([...writes.map(w => w[0]), ...shapes.map(s => 'shapes/' + path.basename(s[0])), ...(newColours ? ['colors.json'] : [])].join(', ') || 'ничего'));
