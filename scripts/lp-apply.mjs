// 進行表の「OK 待ち」を反映する。  node scripts/lp-apply.mjs A1 A3   （all で全部）
//   new    … 用意済みの md の draft を外して公開
//   update … frontmatter の値を書き換え、updated / updateNote を付ける。body: [[旧, 新]] があれば本文も置き換える
//            changes.counter（小役カウンタ）は {status, date, checked, note, count, roles, v2?}。v2省略時は既存の新アプリ向け定義を保持
// 反映したら notes/lp-proposals.json に appliedAt を記録する。このあと npm run build → crosscheck → push。
// new を公開したら、同じ機種を候補（notes/lp-queue.json）から外す（PIPELINE.md「候補がページになったら消す」。2026-10-30〜）
import { readFileSync, writeFileSync } from 'node:fs';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { counterFrontmatterLines } from './counter-frontmatter.mjs';
import { norm } from './lib-names.mjs';
const P = 'notes/lp-proposals.json';
const props = JSON.parse(readFileSync(P, 'utf8'));
const want = process.argv.slice(2); const _n = new Date(); const ymd = new Date(_n - _n.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const q = (v) => (/^[\w./-]+$/.test(String(v)) && !/^\d/.test(String(v)) ? v : `'${String(v).replace(/'/g, "''")}'`);
for (const p of props) {
  if (p.appliedAt || !(want.includes('all') || want.includes(p.id))) continue;
  const file = `src/content/machines/${p.slug}.md`;
  let [, fm, ...rest] = readFileSync(file, 'utf8').split('---'); let body = rest.join('---');
  const set = (k, v) => { const line = `${k}: ${q(v)}`; fm = new RegExp(`^${k}:.*$`, 'm').test(fm) ? fm.replace(new RegExp(`^${k}:.*$`, 'm'), line) : fm.replace(/\n$/, `\n${line}\n`); };
  if (p.kind === 'new') fm = fm.replace(/^draft:\s*true.*$/m, 'draft: false');
  for (const [k, v] of Object.entries(p.changes ?? {})) {
    if (k === 'verified') {
      fm = fm.replace(/^verified:\n(?:\s+.*\n)+/m, '');
      fm = fm.replace(/\n$/, `\nverified:\n  by: [${v.by.map((x) => `'${x}'`).join(', ')}]\n  url: ${v.url}\n  date: ${v.date}\n  crosscheck: ${v.crosscheck}\n`);
    } else if (k === 'ceilingCheck') {
      // 2026-10-05〜 メーカー非公表の天井：2 か所で一致を確かめた記録（ページには出さない）
      fm = fm.replace(/^ceilingCheck:\n(?:\s+.*\n)+/m, '');
      fm = fm.replace(/\n$/, `\nceilingCheck:\n  urls:\n${v.urls.map((u) => `    - ${u}`).join('\n')}\n  date: ${v.date}\n  note: ${q(v.note ?? '')}\n`);
    } else if (k === 'counter') {
      // 2026-10-12〜 機種専用の小役カウンタ（設定判別）。書き方は PIPELINE.md「小役カウンタ」
      const previous = parseFrontmatter(`---${fm}---`).frontmatter.counter;
      const lines = counterFrontmatterLines(v, ymd, previous);
      fm = fm.replace(/^counter:.*\n(?:[ \t]+.*\n)*/m, '');
      fm = fm.replace(/\n$/, `\n${lines.join('\n')}\n`);
    } else if (k === 'pv') {
      // 2026-11-16〜 メーカー公式の PV（YouTube）。{youtube, title, channel}
      fm = fm.replace(/^pv:\n(?:[ \t]+.*\n)+/m, '');
      fm = fm.replace(/\n$/, `\npv:\n  youtube: '${v.youtube}'\n  title: ${q(v.title)}\n  channel: ${q(v.channel)}\n`);
    } else if (k === 'watch') {
      // 2026-12-28〜 見張り先の URL（watch-sources.mjs が読む・ページには出さない）を足す。今ある URL は残す
      const cur = fm.match(/^watch:\n((?:[ \t]+-[ \t]+.*\n)+)/m);
      const have = cur ? [...cur[1].matchAll(/^[ \t]+-[ \t]+['"]?([^'"\s]+)/gm)].map((m) => m[1]) : [];
      const lines = `watch:\n${[...new Set([...have, ...v])].map((u) => `  - ${u}`).join('\n')}\n`;
      fm = cur ? fm.replace(cur[0], () => lines) : fm.replace(/\n$/, () => `\n${lines}`);
    } else set(k, v);
  }
  for (const [from, to] of p.body ?? []) { if (!body.includes(from)) { console.error(`✗ ${p.id}：本文に「${from}」が見つかりません`); process.exit(1); } body = body.replace(from, to); }
  if (p.kind === 'update') { set('updated', ymd); if (p.updateNote) set('updateNote', p.updateNote); }
  writeFileSync(file, `---${fm}---${body}`);
  p.appliedAt = ymd; console.log(`✓ ${p.id} ${p.name} を反映（${file}）`);
}
writeFileSync(P, JSON.stringify(props, null, 1));
const published = new Set(props.filter((p) => p.kind === 'new' && p.appliedAt === ymd).map((p) => norm(p.name)));
if (published.size) {
  const QP = 'notes/lp-queue.json';
  const queue = JSON.parse(readFileSync(QP, 'utf8'));
  const keep = queue.filter((x) => !published.has(norm(x.name)));
  if (keep.length !== queue.length) {
    writeFileSync(QP, `${JSON.stringify(keep, null, 2)}\n`);
    console.log(`✓ 候補から外した：${queue.filter((x) => published.has(norm(x.name))).map((x) => x.name).join('・')}`);
  }
}
