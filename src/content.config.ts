import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { counterRolesSchema, counterV2Schema } from './lib/counter-schema';
import { BONUS_LABELS, needsBonusLabel } from './lib/spec';

// 2026-10-04〜 リール配列（メーカーの素材サイトの画像を加工せずに縮小だけして置く）。LP だけに出し、アプリへは送らない（spec.ts に入れない）
const localImage = (label: string) => z.string().regex(/^images\/[\p{L}\p{N}_./ -]+\.(?:png|jpe?g|webp|avif)$/iu, `${label}は images/ から始まるローカル画像パスを指定してください`)
  .refine((src) => !src.split('/').includes('..') && existsSync(resolve('public', src)), { message: `public配下に画像がありません。パスを確認してください` });

// 許諾済み画像をpublic配下に置く。未登録なら画像枠は出さない。
const machineImage = z.object({
  src: z.string().regex(/^images\/[\p{L}\p{N}_./ -]+\.(?:png|jpe?g|webp|avif)$/iu, '画像は images/ から始まるローカル画像パスを指定してください'),
  alt: z.string().trim().min(1, '画像の代替テキストを記入してください'),
  placement: z.enum(['above', 'background']).default('above'),
  credit: z.string().trim().optional(),
  creditImageHeight: z.number().int().min(8).max(160).optional(), // 権利表記の画像を出す高さ（px）。文字の権利表記と同じくらいに見えるよう、機種ごとに決める
  creditImage: localImage('権利表記の画像').optional(), // 2026-11-23〜 メーカーが権利表記を画像で渡してきたとき（フィールズの SF6・ゴジエヴァ2）。文字にせず、その画像をそのまま出す
}).superRefine((image, ctx) => {
  if (image.src.split('/').includes('..') || !existsSync(resolve('public', image.src))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['src'], message: 'public配下に画像がありません。パスを確認してください' });
  }
});

const machineReels = z.object({
  src: localImage('リール配列'), // 3 リールの配列（縦長）
  symbols: localImage('図柄一覧').optional(), // 図柄の一覧
  credit: z.string().trim().min(1, 'リール配列の権利表記を記入してください'), // 素材ガイドの指定どおり（画像の近くにスミ一色で出す）。creditImage があるときは、その代わりの文（alt）
  creditImage: localImage('リール配列の権利表記の画像').optional(), // 2026-11-23〜 権利表記が画像で渡されたとき（フィールズの SF6）
  creditImageHeight: z.number().int().min(8).max(160).optional(),
});

// 出典に使えない配信元（攻略・解析メディア）。
// これらの数値は「編集部調べ」＝各メディアの成果物で、メーカー公表事実ではない。
// 利用規約 第2条「当方が解析値や攻略情報を提供することはありません」と矛盾するので、
// 出典に入れた時点でビルドを落とす（出典なしを落とすのと同じ扱い）。
// 掲載許諾を得た場合はここから外し、notes/MAKER_PERMISSIONS.md（非公開） に記録すること。
const BLOCKED_SOURCE_HOSTS = [
  // 出版社・法人運営（掲載許諾の交渉相手になりうる。許諾が取れたらここから外す）
  'hisshobon.jp', 'hisshobon.com',        // 辰巳出版
  'p-gabu.jp', 'guideworks.co.jp',        // サミーネットワークス × ガイドワークス
  'd-deltanet.com', 'site777.jp',         // ダイコク電機（データロボ サイトセブン）
  '1geki.jp',                             // 株式会社一撃
  'p-town.dmm.com', 'pachinkovillage.jp', 'pachiseven.jp', 'nana-press.com',
  // 個人・小規模運営とみられるもの
  'chonborisuta.com', 'chonborista.com', 'slopachi-quest.com', 'ana-slo.com',
  'sokuho.info', 'slorepo.com', 'a-slot.net', 'pachi-slo.net', 'nanapachi.com',
  '6ki.jp', 'kachi-slo.com', 'amuse-p.com', 'kaku6.jp', 'altema.jp',
  'slobase.jp', 'pachinkovista.com', 'yancha-press.com', 'flick7.net',
  'slogati.com', 'enaiki.com', 'itikatu.jp', 'dechau.com', 'man-soft.com',
  'kenslo65536.com', 'juggler7.com', 'note.com',
];

// URL項目は「空」か「https:// ＋ ホスト名」だけ受ける（javascript:・不正なURL・平文httpを配信しない：監査 F12）
const httpsUrl = (label: string) =>
  z.coerce.string().default('').refine((v) => {
    if (v.trim() === '') return true;
    try {
      const u = new URL(v.trim());
      return u.protocol === 'https:' && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname);
    } catch {
      return false;
    }
  }, { message: `${label}は https:// で始まる正しいURLを指定してください` });

const isBlockedSource = (url: string) => {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return BLOCKED_SOURCE_HOSTS.some((h) => host === h || host.endsWith('.' + h));
  } catch {
    return false;
  }
};

// 無クオートの日付はYAMLがDateになるので文字列(YYYY-MM-DD)へ正規化する共通変換
const dateish = z
  .union([z.string(), z.date()])
  .transform((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim()));

// 機種専用の小役カウンタ（設定判別）。2026-10-12〜 機種 md で決める（以前は spec.ts に直書き）
//   status：unchecked＝未確認／none＝対象外（AT 機・疑似ボーナスなど）／bonus＝BIG・REG だけで判別／detail＝小役も数える（Pro で自分の値）
//   判断の順（PIPELINE.md「小役カウンタ」）：Aタイプか → 設定別 BIG・REG の公表 → なな徹の簡易版 → 一撃・けんのスロットの詳細版
const machineCounter = z
  .object({
    status: z.enum(['unchecked', 'none', 'bonus', 'detail']),
    date: dateish.default(''),                              // 判断した日
    checked: z.array(httpsUrl('確かめたツールのURL')).default([]), // 確かめた判別ツール（なな徹・一撃・けんのスロット）
    note: z.coerce.string().default(''),                    // 判断の理由・補足（ページには出さない）
    count: z.string().trim().max(120).default(''),           // アプリと同じ120字上限。数え方の注意を黙って欠落させない
    roles: counterRolesSchema.default([]),                 // detail のときの数える役（確率は持たない）
    v2: counterV2Schema.optional(),                        // 1.2.1以降。旧counterを残してcounter2/count2へ配信
  })
  .strict() // 未対応項目を黙って捨てない
  .superRefine((c, ctx) => {
    if (c.v2 && c.status !== 'detail') {
      ctx.addIssue({ code: 'custom', message: 'counter.v2 は detail の機種だけに指定してください' });
    }
    if (c.status === 'detail') {
      const kinds = c.roles.map((r) => r.kind);
      // BIG・REG は全体（big_total）か内訳（big_solo・big_cherry など）のどちらかで数える（ジャグラーの詳細版は内訳。2026-10-12）
      if (!kinds.some((k) => k.startsWith('big_')) || !kinds.some((k) => k.startsWith('reg_'))) {
        ctx.addIssue({ code: 'custom', message: 'counter.roles に BIG（big_total か big_ の内訳）と REG（reg_total か reg_ の内訳）を入れてください' });
      }
    }
    if ((c.status === 'bonus' || c.status === 'detail') && c.checked.length === 0 && !c.note) {
      ctx.addIssue({ code: 'custom', message: '判別を配る機種は、確かめたツールの URL（checked）か理由（note）を書いてください' });
    }
  });

// 機種スペック（メーカー公表事実のみ）。1機種＝1 markdown（frontmatter＋本文メモ）。
// このフォルダ（src/content/machines）を Obsidian の vault にすれば、md執筆→push→自動デプロイ。
const machines = defineCollection({
  // 機種mdだけ読む。_ 始まりのフォルダ/ファイル（日記・下書き）は無視＝ビルドが壊れない安全網
  loader: glob({ pattern: ['**/*.md', '!**/_*/**', '!**/_*.md'], base: './src/content/machines' }),
  schema: z.object({
    name: z.string(), // 機種名（必須）
    maker: z.coerce.string().default(''), // メーカー
    ceiling: z.coerce.string().default(''), // 天井（例：1480G / モード別）※数値でも可。実機は「メーカー発表」のときだけ（ceilingSource 必須）
    ceilingSource: httpsUrl('天井の出典URL'), // 2026-09-29〜 天井を発表したメーカー公式ページ、またはメーカー発表を報じた業界紙の記事。攻略サイトは不可（ページに出典として出る）
    // 2026-09-29 夜〜 メーカー非公表の天井：2 か所の公開情報で一致を確かめた記録（ページには出さない・表記も付けない。北電子だけ「※独自調査値」）
    ceilingCheck: z.object({
      urls: z.array(z.string().url()).min(2), // 一致を確かめたページ（別々のサイト 2 か所以上）
      date: dateish,                          // 確かめた日
      note: z.coerce.string().default(''),    // 補足（表記の違い・条件の読み替えなど）
    }).optional(),
    junzo: z.coerce.string().default(''), // 純増（例：7.0枚/G）
    zone: z.coerce.string().default(''), // ゾーン
    // 導入日 YYYY-MM-DD／メーカーが月までしか公表していない場合は YYYY-MM
    released: dateish
      .refine((v) => v === '' || /^\d{4}-\d{2}(?:-\d{2})?$/.test(v), {
        message: '導入日は YYYY-MM または YYYY-MM-DD 形式で入力してください',
      })
      .default(''),
    koyaku: z.coerce.string().default(''), // 小役ロール（カウンター用・任意・カンマ区切り）
    counter: machineCounter.optional(), // 機種専用の小役カウンタ（設定判別）。上の machineCounter を参照
    // 基本情報（メーカー公式の記載）
    type: z.coerce.string().default(''),    // タイプ（例 ノーマル／AT／ボーナストリガー）
    gen: z.coerce.string().default(''),     // 分類・号機（例 6号機（スマスロ））※アプリの号機チップに入る
    modelName: z.coerce.string().default(''), // 型式名（公安委員会の検定公示に載る正式名。例 SマイジャグラーVI KK）
    modelNameSource: z.coerce.string().default(''), // 型式名を確認したページ（検定公示を転記している媒体のURL。ページには出さない）
    kenteiNo: z.coerce.string().default(''), // 検定番号（公示の識別子。ページには出さない・照合用）
    // 設定別スペック（メーカー公式が公表している場合のみ）。範囲で持つ：設定1〜6
    bonus: z.coerce.string().default(''),  // 確率の範囲（例 1/163.8〜1/114.6）。何の確率かは次の bonusLabel に書く
    bonusLabel: z.enum(BONUS_LABELS).optional(), // 2026-12-30〜 bonus が何の確率か（基本スペックの見出しになる。省略＝ボーナス合成確率）。AT 機は必ず書く
    payout: z.coerce.string().default(''), // 出玉率＝機械割（例 97.0%〜109.4%）
    // 天井まわり（どのメーカーも非公表。法人2媒体で一致を確認したものだけ載せる）
    ceilingBonus: z.coerce.string().default(''),  // 天井恩恵
    resetBehavior: z.coerce.string().default(''), // 設定変更・電源OFF/ON時の挙動
    noCeiling: z.boolean().default(false),        // 天井が仕様上存在しない（ノーマルAタイプ等）。天井の見張りから外す印。2026-10-14〜アプリにも配信し期待値ツールの表示を制御
    // 確認元。ceiling/zone/ceilingBonus/resetBehavior に値を入れるなら必須
    verified: z.object({
      by: z.array(z.string().trim().min(1)).min(1), // 表示する確認元（例 ['777パチガブ']）
      url: httpsUrl('確認元URL'),                    // 代表URL（任意）
      date: dateish,                                // 確認日
      crosscheck: httpsUrl('照合URL'),               // 照合に使った2件目のURL（QA用・ページには出さない）
    }).optional(),
    reels: machineReels.optional(), // リール配列（LP だけ。アプリへは送らない）
    // 2026-10-26〜 メーカー公式のPV（YouTube）。LP だけ（アプリへは送らない）。押すまで YouTube を読み込まない
    pv: z.object({
      youtube: z.string().regex(/^[A-Za-z0-9_-]{11}$/, 'YouTube の動画IDは11文字です'),
      title: z.string().trim().min(1),
      channel: z.string().trim().min(1), // 公開元（例：大都技研 公式YouTube）
    }).strict().optional(),
    image: machineImage.optional(), // 許諾済み筐体画像。上部／タイトル背景を選べる
    // 出典・トレーサビリティ（メーカー公表事実の裏取り。出典明示にもなる）
    source: httpsUrl('出典URL'), // 出典URL（メーカー公式/ニュース）
    fetched: dateish.default(''), // 取得日 YYYY-MM-DD
    specNote: z.coerce.string().default(''), // スペックの注記（メーカー指定の文言。例 北電子＝「※独自調査値」）。基本スペックの下と表の下に出す
    bonusPayout: z.coerce.string().default(''), // ボーナスの終了条件・獲得枚数（メーカー公表。例 BIG 266枚超の払い出しで終了）
    specSource: httpsUrl('スペックの出典URL'), // 設定別スペックが載っているメーカーのページ（source と別のとき。ページの出典に並べる）
    newsSource: httpsUrl('業界紙URL'), // 導入日・製造元・型式名を確かめた業界紙の記事（ページの出典に並べる。アプリには出さない）
    // 更新履歴（ホームの新着ブロック用。一覧の並び順は導入日のままにする）
    crosscheckUrl: httpsUrl('照合URL'), // 転記ミス検出の照合先（verified が無い機種用・非表示）
    // 情報が増えたかを見張る追加のページ（製品ページなど。scripts/watch-sources.mjs が読む・ページには出さない）
    watch: z.array(z.string().url()).default([]),
    watchKeyword: z.coerce.string().default(''), // 2 媒体を検索するときの語（省略時は機種名の先頭の語）
    added: dateish.default(''),       // LPに載せた日
    updated: dateish.default(''),     // 最後に内容を更新した日（任意）
    updateNote: z.coerce.string().default(''), // 新着に出す一言（例 天井・ゾーンを追加）
    draft: z.boolean().default(false), // 下書きは配信しない
    // 自社のオリジナル機（回胴キナナ）。実機ではないので出典が存在しない。
    // サイトには「架空機」と明示して載せるが、アプリ配信用のJSONには入れない
    // （アプリはサンプルとして同じ機種を内蔵しており、取り込むと二重になる）。
    fictional: z.boolean().default(false),
  }).refine(
    // 2026-09-29 夜〜 実機の天井は ①メーカー発表（ceilingSource・攻略サイト不可）か ②2 か所で一致を確かめた記録（ceilingCheck）のどちらか一方が必須。
    // 天井の数値はアプリへ送らない（spec.ts の ceiling は常に空）。「天井なし」の真偽だけは noCeiling で送る
    (d) => {
      if (d.fictional || !d.ceiling) return !(!d.fictional && (d.ceilingSource || d.ceilingCheck));
      const maker = d.ceilingSource.trim() !== '' && !isBlockedSource(d.ceilingSource);
      const hosts = new Set((d.ceilingCheck?.urls ?? []).map((u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } }));
      const checked = !!d.ceilingCheck && hosts.size >= 2 && String(d.ceilingCheck.date).trim() !== '';
      return maker !== checked; // どちらか一方だけ
    },
    {
      message: '実機の天井は、ceilingSource（メーカー発表・攻略サイト不可）か ceilingCheck（別々のサイト 2 か所以上の URL と確認日）のどちらか一方を付けてください。天井が空なら両方とも空に',
      path: ['ceiling'],
    },
  ).refine(
    // 2026-09-23〜 ゾーン・天井恩恵・設定変更時の単独欄・確認元（verified）は扱わない（条件の注釈を漏らすとクレームになるため）。天井は上の refine で扱う。noCeiling は天井が空のときだけ（内部の印）
    (d) => d.fictional || !(d.zone || d.ceilingBonus || d.resetBehavior || d.verified || (d.noCeiling && d.ceiling)),
    {
      // メーカー非公表の項目は、確認元と確認日を持たずに配信させない。
      // 詳細は PIPELINE.md「どこから取るか」と SOURCES.md。
      message: 'ゾーン・天井恩恵・設定変更時・天井なし・確認元（verified）は扱いません（2026-09-23 決定）。天井はメーカー発表のときだけ ceilingSource つきで入れられます',
      path: ['verified'],
    },
  ).refine((d) => d.draft || d.fictional || d.source.trim() !== '', {
    // 「出典と取得日を明示」がハブの原則。出典の無い機種は draft のままにする。
    // ルーティンが自動で draft を外すようになっても、出典なしでは絶対に配信されない安全網
    message: '出典（source）が無い機種は draft: true のままにしてください（配信するには出典URLが必要。自社のオリジナル機は fictional: true）',
    path: ['source'],
  }).refine((d) => !isBlockedSource(d.source), {
    // 攻略・解析メディアを出典にしない（詳細は SOURCES.md）
    message: '攻略・解析メディアは出典にできません。メーカー公表（公式サイト・公式リリース・公式SNS/動画・メディア登録で提供された資料）を出典にしてください',
    path: ['source'],
  }).refine((d) => !needsBonusLabel(d) || !!d.bonusLabel, {
    // 2026-12-30〜 AT 機の AT確率・初当たり確率が「ボーナス合成確率」と出ていた（ダブルチェックの指摘）。発表元の言い方を見て選ぶ
    message: `AT 機の bonus には、何の確率か（bonusLabel）を書いてください：${BONUS_LABELS.join('／')}`,
    path: ['bonusLabel'],
  }).refine((d) => !/AT|初当|確率|合成|合算/.test(d.bonus), {
    message: 'bonus は数字の範囲だけにしてください。「AT 確率」「初当たり」などの名前は bonusLabel に書きます',
    path: ['bonus'],
  }),
});

export const collections = { machines };
