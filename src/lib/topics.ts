// ホームの TOPICS（2026-10-30〜）。機種ページへの入口。上から順に並べる。
// 画像はメーカー提供の素材を加工せずにレイアウトしたバナー（大都＝Dコレ：素材ガイドどおり・LP だけ／北電子＝権利表記つき・改変なし）。
// 「新台・注目機種」としてメーカーの機種の紹介に使う（スロログの宣伝には使わない。2026-10-30 ユーザー判断）。
// 権利表記は画像の中に入っている。サミー・SANKYO・パイオニアなど画像の許諾がないメーカーの機種は載せない。
// text は機種ページに載っている事実だけ（公式の出典があるもの）。導入日は機種 md の released から自動で出す。
// 機種名は機種 md の name（正式名称）をそのまま出す（メーカーの素材ガイド：機種名は正式表記で。2026-10-31）
export type Topic = {slug: string; image: string; text: string};

export const topics: Topic[] = [
  // ライザのアトリエ：北電子の監修 OK（2026-12-08・導入日を 1/12 に直す条件つき／スペックなどは 2026-12-10 に OK）
  {slug: 'ryza-atelier', image: 'images/topics/ryza-atelier.png', text: '設定別のスペック・天井・ゲーム性・PVを掲載'},
  {slug: 'bancho-banduke', image: 'images/topics/bancho-banduke.png', text: '設定別のスペック・天井・PVを掲載'},
  {slug: 'vivy', image: 'images/topics/vivy.png', text: '機械割・天井・リール配列を掲載'},
  {slug: 'myjuggler6', image: 'images/topics/myjuggler6.png', text: '設定別のボーナス確率・リール配列。専用カウンターに対応'},
];
