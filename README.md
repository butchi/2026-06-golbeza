# 2026-06-golbeza

研究用の右下方向データフロー・スプレッドシート実験プロジェクト。

通常のスプレッドシートのような任意セル参照ではなく、各セルが主に `left` と `up` を参照して値を更新する。これにより、依存関係を単純化し、評価順序の固定化と将来的なGPU実行の検討をしやすくする。

## 目的

- 研究向けの2次元データフロー計算環境を実装する
- まずはJavaScript式の評価を動かす
- 将来的にMatra言語の評価モデルへ接続する

## コンセプト

セル `(x, y)` は、次の文脈を使って次状態を計算する。

- `left`: 左セル（同一pass内で更新済み）
- `up`: 上セル（同一pass内で更新済み）
- `value`: 現在セルの前pass値
- `input`: セル固有の入力
- `x`, `y`, `pass`: 座標と反復回数

更新の基本形:

```ts
next[y][x] = f({
  left: next[y][x - 1],
  up: next[y - 1][x],
  value: current[y][x],
  input: data[y][x],
  x,
  y,
  pass,
});
```

この設計により、情報は「左 -> 右」「上 -> 下」に流れる。

## Excel型との違い

Excel型モデル:

- 任意セル参照
- 依存グラフの管理が必要
- 循環参照や再計算順序が複雑になりやすい

本プロジェクトのモデル:

- 主参照は `left` / `up`
- 評価順序が固定
- 右下方向の有向データフローとして扱える

## データモデル（初期案）

```ts
type CellValue =
  | null
  | number
  | string
  | boolean
  | CellValue[]
  | { [key: string]: CellValue };

type Cell = {
  input: CellValue;
  value: CellValue;
  program?: string;
  meta?: Record<string, unknown>;
};

type Sheet = {
  width: number;
  height: number;
  cells: Cell[]; // 1次元配列: index = y * width + x
};
```

1次元配列を採用し、将来のTypedArray化やGPU転送を見据える。

## 評価モデル

反復回数 `maxPasses`（例: 9）を上限に評価する。

```ts
for (let pass = 0; pass < maxPasses; pass++) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      evaluateCell(x, y, pass);
    }
  }
}
```

ポイント:

- `left` / `up` は `next`（同一pass内の更新済み値）
- `value` は `current`（前pass値）
- 有限回反復で停止し、無限ループを防ぐ

## GPU実行に向けた考え方

同一pass内で `left` / `up` に依存するため、単純な全セル同時並列はできない。

代わりに、`x + y = k` の対角線ごとに処理する wavefront 評価を使う。

```ts
for (let pass = 0; pass < maxPasses; pass++) {
  for (let diagonal = 0; diagonal < width + height - 1; diagonal++) {
    // 同一 diagonal 上のセルは並列化しやすい
  }
}
```

## JavaScript実行（MVP）

最初はセル式をJavaScript文字列として持ち、`new Function` で評価する。

```ts
function compile(source: string) {
  return new Function(
    "ctx",
    `
    const { value, input, left, up, x, y, pass } = ctx;
    return (${source});
    `,
  ) as (ctx: {
    value: CellValue;
    input: CellValue;
    left: CellValue | null;
    up: CellValue | null;
    x: number;
    y: number;
    pass: number;
  }) => CellValue;
}
```

例:

```js
(left ?? 0) + (up ?? 0) + (input ?? 0)
```

注意:

- `new Function` は安全ではない
- ローカル研究用途のMVPとしては許容
- Web公開時はサンドボックス化またはDSL化を検討

## MVP仕様

- グリッド: 16x16程度
- セル状態: `input`, `program`, `value`
- 参照可能変数: `left`, `up`, `value`, `input`, `x`, `y`, `pass`
- 評価: 最大9pass、左上から右下へ
- 履歴: passごとのレイヤーを保持
- UI: セル編集、現在pass表示、passスライダー

## Matra連携（将来）

将来的にはセル値を数値だけでなくASTとして扱い、左と上から来た式を合成する評価器へ拡張する。

例:

```js
["Mul", left, up]
```

この方向性により、数式処理・文書構造化・推論実験などへ応用しやすくなる。

## 仮称

- Matra Flow Grid
- Right-Down Dataflow Spreadsheet
- 右下方向データフロー・スプレッドシート
