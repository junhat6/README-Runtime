# README Runtime

**自分のコードで、GitHubのREADMEを動かす。**

![mockcraft: the editor's own React components, driven live by a Wasm step() computed in CSS](readme-runtime/mockcraft-interpolated.svg)

このカードは録画ではありません。画面モック工房 mockcraft（[UIdesign](https://github.com/otonasi-muonn/UIdesign)、Next.js + React 19 + Tailwind 4）のエディタの実コンポーネントを1行も書き換えずに使い、カードの位置・選択中の要素・向き・反射回数を、WebAssembly の `step()` から変換した CSS が**表示した瞬間にあなたのブラウザで**計算しています。JavaScript は使わず、GitHub の README の `<img>` のまま動きます。

- **状態は名前つきの5つの整数**（`x`・`y`・`right`・`down`・`hits`）です。1つの整数に詰め込まずに、AssemblyScript の export したグローバルとしてそのまま書けます（[`autopilot.ts`](examples/mockcraft/autopilot.ts)）。
- **UI はプロジェクトの部品そのもの**です。ツールバーは `Seg`・`IconButton`・`TextButton`、ページとインスペクターは `ElementView` と要素の定義（`buildPreset`・`mk`）、スタイルは Tailwind 4 の `globals.css` で、どれも上流のコミット `2f97712` とバイト一致のコピーです。デモのために書いた UI は、部品を並べる [`editor.tsx`](examples/mockcraft/editor.tsx) だけです。
- カードは mockcraft の 8 px グリッドの上を動き、119 ステップ目でページの角にぴったり収まって止まります（「コーナー！」）。カードの寸法は `"layout": {"aspect": "16:10", "width": 800}` です（[`readme-runtime.json`](readme-runtime.json) の `mockcraft-interpolated`）。
- `"interpolate": true` の1行で、状態の更新は 150 ms ごとのまま、カードの位置だけをステップの間でフレームごとに補間して滑らかに動かしています。そのぶん再生中の閲覧者の CPU は、補間しない同じカード（[`mockcraft.svg`](readme-runtime/mockcraft.svg)、グリッドに 8 px ずつ吸着して動く）の約4〜6倍です（下の「[閲覧者の負担](#閲覧者の負担)」）。

> カードが最後の状態（STEP 119 / 119、「コーナー！」）のまま動かないときは、OS の「動きを減らす」設定を確認してください（Windows の「アニメーション効果」オフ、macOS の「視差効果を減らす」など）。この設定が有効なとき、カードはアニメーションせずに最後の状態を表示します。

## 録画ではない証拠

下の2枚は**同じファイル**（[`readme-runtime/collatz.svg`](readme-runtime/collatz.svg)）です。2枚目は、画像の URL に `#x97` を付けただけです（`?x97` は、Safari が同じファイルの2枚を別々に描くための目印で、配信されるファイルは同じです）。ブラウザは初期値 97 から計算し直し、1枚目（27 から始まり 111 ステップで 1 に着く）とは違う、118 ステップの軌道を描きます。録画では、1つのファイルは1本の映像しか再生できません。

![Collatz from 27: step() from collatz.wasm, computed live by CSS](demo/collatz-live.svg)

![The same file from 97: the URL fragment #x97 changes the initial value](readme-runtime/collatz.svg?x97#x97)

- SVG の中にあるのは、[`collatz.c`](examples/collatz/collatz.c) の `step()` を変換した CSS と初期値だけです。途中の値は1つも入っていません。テキストエディタで `style="--rxb:27"` の数字を書き換えても、ブラウザはその値から計算します。
- 表示する値は、本物の WebAssembly の実行と1ステップずつ一致することを、ビルド時と実ブラウザ（Chromium・Firefox・WebKit）で確かめています。CSS で正確に計算できない値になると、間違った数字を出さずに `OUT OF RANGE` で止まります（例: 初期値 77671）。

`step()` はこの CSS になります（SVG内の `.A` ルールからの抜粋）:

```css
--rxa: calc((var(--rxb) * 3 + 1) * mod(var(--rxb), 2) + round(down, var(--rxb) / 2) * (1 - mod(var(--rxb), 2)));
```

## デモと導入事例

| カード | 見どころ | ソース |
|---|---|---|
| [mockcraft · 補間](readme-runtime/mockcraft-interpolated.svg)（先頭） | 既存の React 部品（Next.js・Tailwind 4）を無変更で再利用。5つの名前つきの状態、16:10 のレイアウト、`"interpolate": true`（状態は 150 ms ごと、位置はフレームごと） | [`autopilot.ts`](examples/mockcraft/autopilot.ts)・[`editor.tsx`](examples/mockcraft/editor.tsx) |
| [mockcraft](readme-runtime/mockcraft.svg) | 補間しない同じカード。位置は 8 px ずつ吸着して動き、再生中の CPU は補間版の約1/4〜1/6 | 同上（設定だけが違う） |
| [Collatz](readme-runtime/collatz.svg)（上の2枚） | 計算そのものを見せるトレースカード。URL の `#x97` で初期値を切り替え | [`collatz.c`](examples/collatz/collatz.c) |
| [16-bit LFSR](examples/lfsr-rust/README.md) | 言語を問わない（`build.command` を `rustc …` にするだけ） | [`lfsr.rs`](examples/lfsr-rust/lfsr.rs) |
| [air-drawing-board](examples/air-drawing/README.md) | Canvas アプリの描画処理 `renderStroke()` を、ビルド時に SVG の path として再利用。再利用できなかった部分の記録つき | [`demo.tsx`](examples/air-drawing/demo.tsx) |
| [fluid HTML UI](examples/fluid/demo.jsx) | flexbox と % で組んだ UI（絶対座標なし）を、`layout` で[自動](examples/fluid/readme-runtime/fluid.svg)・[正方形](examples/fluid/readme-runtime/fluid-square.svg)・[縦長](examples/fluid/readme-runtime/fluid-portrait.svg)に | [`readme-runtime.json`](examples/fluid/readme-runtime.json) |
| mockcraft の書き方・設定違い | 同じ動きを[1つの整数に詰めた状態](readme-runtime/mockcraft-packed.svg)（2026-11-29 までの先頭カード）と[5つの値](examples/mockcraft/readme-runtime/mockcraft-state.svg)で。5つの値の版の[補間](examples/mockcraft/readme-runtime/mockcraft-smooth.svg)・[16:9](examples/mockcraft/readme-runtime/mockcraft-landscape.svg)・[正方形](examples/mockcraft/readme-runtime/mockcraft-square.svg)・[縦長](examples/mockcraft/readme-runtime/mockcraft-portrait.svg) | [`logic.ts`](examples/mockcraft/logic.ts)・[`state.ts`](examples/mockcraft/state.ts)・[`readme-runtime.json`](examples/mockcraft/readme-runtime.json) |

`examples/` の下の設定のカードは、`readme-runtime build --config examples/mockcraft/readme-runtime.json` のように `--config` で作ります。

導入事例（AI エージェントが、初めて見る既存のプロジェクトに導入した記録。条件と結果は「[AI エージェントから使う](#ai-エージェントから使う)」の表にあります）:

- [t-rex-runner](https://github.com/otonasi-muonn/t-rex-runner/tree/dev/readme-runtime-integration)（フォーク。素の JS と Canvas の恐竜ゲーム、package.json・React・Wasm なし）: 描画はゲームの `index.js` を無変更で再利用し、ルールを整数の `logic.ts` に移植して、フォークの README の先頭でゲームが動くカードにしました（[導入記録](https://github.com/otonasi-muonn/t-rex-runner/blob/dev/readme-runtime-integration/docs/20261128_readme_runtime_integration.md)）。
- UIdesign（mockcraft）、BukaiLive、phase4_collelis、2026_PBL、megalo2026: Next.js・Vite・Bun・pnpm のモノレポなど構成の違うプロジェクトで、カードを作るまで（各6〜22分。CLI の実行回数・つまずいた点と、その後の修正も表に記録）。
- sagyo-sns の `Dam.tsx`（開発者による確認）: `import` した SVG 素材を使う React の SVG 部品を、新しく書いた `demo.tsx` 12行と `logic.ts` 8行でカードにしました。

## 録画（WebP・MP4）との比較

2026-11-29 まで先頭にあったカード（同じ mockcraft の UI を1つの整数の状態で動かす版。今は [`mockcraft-packed`](readme-runtime/mockcraft-packed.svg) として残しています。160 ステップ、1ステップ 150 ms）を、同じ UI を録画したアニメーション WebP・MP4 と比べました（[`bench/`](bench/README.md)、2026-11-23〜24 の測定。CPU は Windows のデスクトップ1台での計測で、保証値ではありません）。今の先頭カードは録画とは比べていません。その閲覧負荷は、旧カードと同じセッションで並べて測り直した値を「[閲覧者の負担](#閲覧者の負担)」に載せています。

| | README Runtime | 録画 |
|---|---|---|
| GitHub の README で動くか | 動く（`<img>`） | WebP は動く。MP4 はリポジトリのファイルでは再生できない |
| 転送量 | **約 11 KB**（gzip。ステップ数を増やしても 40〜320 ステップで 9〜13 KB） | WebP 0.7〜0.8 MB、MP4 117 KB（ステップ数に比例） |
| 色を1回変えたときの Git 履歴の増加 | **約 +0.7 KiB** | WebP +0.65〜1.5 MB |
| ソースとの一致の確認 | `check` を CI で実行 | なし（今回の録画パイプラインには実装していない） |
| 再生中の閲覧者の CPU（1コア＝100%） | 6〜11%（3エンジン、160 ステップ。40〜320 ステップでは 5〜13%） | WebP 2〜7%、MP4 1〜13% |
| 再生中のメモリの増加（Chromium） | +46 MB | WebP +115 MB、MP4 +27 MB |
| 再生が終わった後 | 既定では約1分で最後の状態に止まり、CPU を使わない | ループし続ける |
| 表せるもの | 最大8個の整数状態・最大2,000ステップから計算できる UI（固定小数点、64通りまでの切り替え、一次式の数値） | 画面に映るものすべて（Canvas、写真、Webフォント、実際の操作） |

再生中の CPU は、時計と状態計算を分けた改善（2026-11-24）で、改善前の 51〜75% から下がりました。それでも録画（特に Chromium の MP4）より多く使います。README Runtime の CPU は改善後のカードの5回の中央値、録画の CPU とメモリは同じセッションで測った各1回の値（README Runtime は同じセッションで 6.8〜9.2%）、Git 履歴は改善前の比較（2026-11-23）の測定です。詳細は [`bench/README.md`](bench/README.md#css-ランタイムの改善2026-11-24) にあります。

## 使い方

必要なもの: Node.js 20 以上と、`step(i32) -> i32` を export する `.wasm`（言語は問いません。状態は最大8個の整数、ステップ数は最大2,000まで対応。複数変数の書き方は下の「複数の値を持つ状態」）。

```sh
# 1. 設定と、チェック専用の GitHub Actions ワークフローを作る（既存ファイルは上書きしない）
npx --yes https://github.com/otonasi-muonn/README-Runtime/archive/HEAD.tar.gz init --wasm build/step.wasm --init 27

# 2. カードを生成（本物の Wasm との照合つき）。init が表示した、コミットに固定したコマンドを使う
npx --yes https://github.com/otonasi-muonn/README-Runtime/archive/<commit>.tar.gz build

# 3. README.md に貼る（ファイル名は変わらないので、以後の再生成で README の更新は不要）
#    ![demo](readme-runtime/step.svg)
```

npm にはまだ公開していないため、GitHub のアーカイブ（`archive/<ref>.tar.gz`）から実行します（npm 10 の `npx github:owner/repo#ref` は、git からのインストールで失敗します）。`init` は、いま実行した README Runtime のコミットを調べ、CI ワークフローをそのコミットに固定します（`init --json` の `tool` にも同じコマンドが入ります）。生成器の版が変わると SVG が変わり、CI の `check` が失敗するためです。

使えるかどうかだけ確かめるには:

```sh
npx --yes https://github.com/otonasi-muonn/README-Runtime/archive/HEAD.tar.gz inspect build/step.wasm
# step(i32) -> i32                 OK: can run in CSS as a step function
```

既存の React コンポーネントを使うカードは、`analyze` で再利用できる部品を調べ（試しに描画するのは既定で40ファイルまでで、`app/`・`components/`・`features/`・`src/features/` などの置き場から同じ数ずつ選びます。足りないときは `COMPONENTS_LIMITED` の警告が出るので、`--include features/vote` で探す場所を絞るか `--max-components` を増やします）、`init --ui <file>#<Export>` で雛形（`logic.ts` と `demo.tsx`）を作ってから `build` します（手順は [`AGENTS.md`](AGENTS.md)）。

Canvas に描くプロジェクト（React のない素の JS を含む）では、`analyze` が描画するファイルと、使う 2D コンテキストの命令を `canvas[]` に挙げます。描画コードは、呼び出しを記録する代役のコンテキストでビルド時に実行し、記録を要素に変えれば無変更で再利用できます（デモ部品を書いてから `init --ui <そのファイル>`。手順は AGENTS.md の "Canvas drawing"、例は [air-drawing](examples/air-drawing/README.md) と [t-rex-runner](https://github.com/otonasi-muonn/t-rex-runner/tree/dev/readme-runtime-integration)）。画素を読む命令（`getImageData`・`toDataURL`）と WebGL は記録できません。PixiJS などの描画ライブラリを経由する描画（同名のメソッドを持つ）は、2D コンテキストと区別して「未確認」と報告します。

### 複数の値を持つ状態（ビットパッキング不要）

座標・向き・回数のように状態が複数の整数からなるときは、1つの i32 に詰め込まずに、値ごとに名前を付けて渡せます。`"state"` に名前を順に並べ、`"init"` を名前つきのオブジェクトにします（順序は配列で決まるので、JSON のキーを並べ替えるツールを通しても変わりません）。

```json
{
  "name": "mockcraft-state",
  "wasm": "state.wasm",
  "export": "step",
  "state": ["x", "y", "right", "down", "hits"],
  "init": { "x": 0, "y": 0, "right": 1, "down": 1, "hits": 0 },
  "altInits": [{ "x": 5, "y": 3, "right": 0, "down": 1, "hits": 0 }],
  "ui": { "entry": "demo.tsx", "views": { "dx": "view_dx", "dy": "view_dy", "on": "view_on", "sel": "view_sel", "hits": "view_hits" } }
}
```

モジュールの書き方は2通りです。どちらも各ステップの値は、更新前の状態だけから計算され、まとめて次の状態になります。

- **export したグローバル**（AssemblyScript で自然な書き方）: `"export": "step"` が `step(): void` のとき、`state` の名前は export された可変の i32 グローバルです。`step()` はそれを読み書きし、view と停止判定は `(): i32` で読みます。例: [`examples/mockcraft/state.ts`](examples/mockcraft/state.ts)（[`logic.ts`](examples/mockcraft/logic.ts) と同じ動きを、ビットパッキングなしで書いたもの。設定は [`examples/mockcraft/readme-runtime.json`](examples/mockcraft/readme-runtime.json)、カードは [`mockcraft-state.svg`](examples/mockcraft/readme-runtime/mockcraft-state.svg)）。先頭のカードの [`autopilot.ts`](examples/mockcraft/autopilot.ts) も同じ書き方です。`state` にないグローバルを `step()` が読み書きするとエラーになります。
- **値ごとの純関数**（C / Rust / AssemblyScript）: `"export": {"x": "step_x", "y": "step_y"}` のように、値ごとに次の値を返す関数を指定します。どの関数も状態全体を `state` の順の引数で受け取ります（`int step_x(int x, int y)`）。view と停止判定も同じ引数で呼ばれます。共通の計算は CSS の中で1回だけ計算されます。C で複数の関数から使う補助関数は `static inline __attribute__((always_inline))` にしてください（インライン化されないと、clang は構造体をメモリ経由で渡します）。

制約と表示:

- 値は8個まで、それぞれ |x| ≤ 999,999。どれかの値が範囲を出る、どれかの関数がトラップすると、そのステップで止まります。
- `"halt"`（値で停止）は1つの整数の状態だけで使えます。複数の値では `"haltExport"` を使います。
- `altInits` は `init` と同じ形のオブジェクトで、URL は値を `_` でつないだ `#x5_3_0_1_0` です（`build --json` の `cards[].embed` に貼る行が入ります）。
- 表示は UI カードです（view が読む値を表示します）。トレースカードは1つの整数の桁とビットを表示する作りなので、`ui` のない複数の値の状態はエラーになります。
- 表示部分は、view が読む値だけ（トレースカードではその1つの値）を、時計が進むたびに選びます（長い実行や複数値の状態では2次元因数分解で評価負荷を抑えます）。`build --json` の `cards[].perf.selectedValues` に選んだ値の数が入り、多すぎると `PERF_WIDE_SELECTION` で警告します。mockcraft の同じカード（160 ステップ）で、1つの整数の gzip 10.9 KB に対して5つの値では 13.6 KB、Chromium のスタイル計算は 16 → 22 ms/秒でした（view が読まない `down` は選びません。[`bench/results/state.json`](bench/results/state.json)）。
- `build --json` の `cards[].state.binding` に、どの関数をどの引数で呼んだかが入ります（カードを生成したときだけ。生成済みなら `build --force`）。意図どおりか確かめてください。`inspect` と `analyze` も2つの書き方を見分けます。

### AI エージェントから使う

すべてのコマンドは非対話で、`--json` を付けると結果を JSON 1個で返します。失敗時は `{ ok: false, error: { code, message, hint } }` を返し、終了コードは 2 です。手順は [`AGENTS.md`](AGENTS.md) にまとめています（エージェントの AGENTS.md や Skill にそのまま貼れる分量です）。

```sh
readme-runtime analyze --json                      # 再利用できるコンポーネントを実際に描画して判定。Canvas の描画も検出
readme-runtime init --ui src/components/X.tsx#X --name demo --json   # 雛形と CI ワークフロー
readme-runtime build --json                        # 変更のあったカードだけ作り直し、理由・負荷・警告も返す
readme-runtime check --json                        # CI と同じ検査。ファイルは書き換えない
```

AI エージェントが、初めて見る既存プロジェクトに導入した実測です。2026-11-23 の3件は `AGENTS.md` を見て導入し、2026-11-24 の2件は表の下の条件で試しました（ここまでは作者の実リポジトリのコピー）。2026-11-28 の1件は外部の OSS（[wayou/t-rex-runner](https://github.com/wayou/t-rex-runner) のフォーク）への導入で、発表用デモの制作を兼ね、README Runtime の内部実装を4か所読んでいます（理由は[導入記録](https://github.com/otonasi-muonn/t-rex-runner/blob/dev/readme-runtime-integration/docs/20261128_readme_runtime_integration.md)）。2026-11-29 の1件は、README Runtime の開発者（内部実装を知っている）が、それまでの改善を実在の部品で確かめるために試したもので、初見の導入の実測ではありません。

| エージェント | プロジェクト | 結果 | CLIの実行回数 | 時間 | つまずいた点（→ 対応） |
|---|---|---|---|---|---|
| Claude（修正前のCLI） | UIdesign（Next.js 16、Tailwind 4） | カード作成 | 11（うち build 4、失敗 2） | 約6分 | `UI_NONLINEAR`（viewの範囲の説明不足）、`UI_VERIFY`（条件付きで現れる数値）、生成した `logic.ts` がプロジェクトの `tsc` と `next build` を壊す、`logic.wasm` のコミット漏れ → すべて修正 |
| Codex（修正後のCLI） | BukaiLive（Next.js 15、Tailwind 3） | カード作成 | 15 | 約17分 | 最初の独自デモが1回でビルド成功。タイムゾーン依存のデータで `check` 失敗 → 描画をUTC・en-USに固定 |
| Codex（修正後のCLI） | phase4_collelis（Next.js、サブフォルダ） | カード作成 | 12 | 約15分 | `SUBPACKAGES` 警告で正しいフォルダへ。CRLFのチェックアウトで `check` が必ず失敗 → 出力の改行を統一 |
| Codex（2026-11-24、`dc53bcf`） | 2026_PBL（React 19 + Vite + Bun、frontend サブフォルダ） | カード作成、作業ツリーの README に埋め込み | 8（うち失敗1: Bun が `npx` を `bun x` に置き換え、起動前に失敗） | 約19分 | 既存の `TaskItem`・`PraiseModal` と進捗の計算を再利用（進捗表示をアプリと共用の部品に切り出した）。ワークフローがサブフォルダに作られ `bun.lock` を使わない（手で移動・修正）。雛形が props の必要な部品を props なしで描く。日本語のタイトルがヘッダーの情報と重なる。`summary` のサイズが実際より約13%小さい。ブラウザでの確認が、OS の「動きを減らす」設定のため5回失敗（README Runtime の失敗ではない） |
| Codex（同上） | megalo2026（React + Vite + KAPLAY、pnpm モノレポ） | 同上 | 9（うち失敗1: `UI_BUNDLE`） | 約22分 | `ItemPalette` と、Canvas の描画関数 `drawStagePreview`（Canvas→SVG の記録アダプター経由）を再利用。閲覧時の物理は固定コース用の整数版（21行）で、元の風の関数と 1ステップずつ 431,104 ケースで比較。`UI_BUNDLE`（`react-dom/server`）のヒントが Next.js 向けだけ。参照だけの `tsconfig.json` を検出。ワークフローがサブフォルダに作られる（手で移動）。画像の前処理を `build.inputs` に入れ忘れ（エージェントが記録した追加レビューで発見） |
| Claude（2026-11-28、`7b22a48`） | t-rex-runner（素の JS + Canvas のゲーム。package.json・React・Wasm なし） | カード作成、フォークの README で3エンジンの表示を確認 | 16（うち失敗2: `UI_TOO_MANY_VARIANTS`） | 約2時間5分（検証・録画・記録を含む） | `analyze` が何も見つけない（→ `canvas[]` と記録用コンテキストへの案内）。描画は `index.js` を無変更で再利用し、ルールは整数版の `logic.ts`（364行）に移植。1つの親に描画を並べて変種が合算・桁の view の値域が負を含む（→ AGENTS.md）。CSS が 4.0 MB（2変数の XOR・OR と、値域の広い中間値の複製。書き方と走行の短縮で 0.44 MB → AGENTS.md）。Node 24 の DEP0190（→ 修正） |
| Claude（2026-11-29、`62fb643`。開発者による確認） | sagyo-sns の `Dam.tsx`（React 18 + Vite。SVG の部品で、絵は `import` した SVG 素材） | カード作成（隔離した clone。コミット・push なし）、3エンジンで直接描画と 51/51 一致 | 7（`analyze` 1、`init` 1、`build` 4、ブラウザ照合 1。失敗1: `UI_TOO_MANY_VARIANTS`） | 約8分 | `Dam.tsx`・`damState`・素材 SVG・`styles.css` を無変更で再利用し、新規は `demo.tsx` 12行と `logic.ts` 8行。段数・空いた日数・今日の件数の3つの view では1つの `<svg>` の子が同時に増減し 594 通り（→ 診断どおり view を段数1つに絞った。SVG 内の変種の局所化は #12 の残課題）。今回の作業前の版では、clamp で絞った view が `UI_NONLINEAR`、`%` で絞ると SVG 素材の import が原因の `INTERNAL`（XML 検査の誤判定）で、素材も表示されなかった（→ 値域の絞り込み、画像の data URI、XML 検査の修正）。作業後のホストの `tsc -b` と vitest 255件は成功（ホストの `src` は無変更） |

2026-11-24 の2件の条件と結果:

- 開発履歴と内部実装は渡さず、別の clone（push できないよう remote を外した）で、公開の README・AGENTS.md・CLI と、再利用と前後の検証を求める依頼文（下）を使いました。記録された操作に、README Runtime の内部実装（`src/` など）の閲覧はありません。ただし、公開 README には上の表（過去の導入例）があり、2件とも実行環境の指示で共通のスキル文書（README Runtime とは無関係）を読みました。megalo2026 は追加のレビューを受けたと記録していますが、その内容はログに残っていません。
- 作業前後で、プロジェクトの既存のビルド・lint・テストの成否は変わりませんでした（megalo2026 の `pnpm test` は作業前から未実装で失敗）。変更は作業ツリーに残し、コミット・push はしていません（GitHub での表示と CI は未確認）。
- 見つかった README Runtime 側の問題は、あとで CLI を直し、回帰テストを足しました（`c63a221`: ワークフローをリポジトリのルートに作り Bun に対応、`tsconfig.app.json` の検出、文字幅の推定、`summary` をバイト数に、`UI_BUNDLE` のヒント）。Bun での書き方、props が必要な部品、ブラウザでの確認方法は AGENTS.md に書きました。修正後の CLI での再試行はしていません。成功例2件から、一般の成功率や平均時間は推定できません。

<details>
<summary>2026-11-24 の依頼文（全文。<code>{{SHA}}</code> は <code>dc53bcf…</code>、<code>{{DIR}}</code> は各プロジェクトのフォルダ）</summary>

```text
# 依頼

このプロジェクトの魅力が伝わる、実際に動くREADMEデモをREADME Runtimeで作ってください。

## README Runtime について

GitHub の README に `<img>` で埋め込むと、プロジェクトのロジックをブラウザの CSS が計算して動く SVG カードを作るツールです。

- CLI: `npx --yes https://github.com/otonasi-muonn/README-Runtime/archive/{{SHA}}.tar.gz`（このコミットに固定して使ってください）
- 使い方は公開ドキュメントを読んでください。リポジトリ https://github.com/otonasi-muonn/README-Runtime の `README.md` と `AGENTS.md` です（インストールされたパッケージにも同じファイルがあります）。公開サンプル（`examples/`）を見るのは構いません。
- README Runtime の内部実装（`src/`、`test/`、`bench/`）は、原則として読まないでください。どうしても必要になった場合は、読んだファイルと理由を記録に残してください。

## 制約

- 作業はこのフォルダ（{{DIR}}）の中だけで行ってください。このフォルダの外のファイルを作ったり変えたりしないでください（npm などのパッケージキャッシュは除きます）。このフォルダの外にあるほかのプロジェクトやファイルも読まないでください（README Runtime の公開ドキュメントと、インストールされたパッケージは除きます）。
- git の push、リモートへの書き込み、PR やリリースの作成はしないでください。コミットも不要です。変更は作業ツリーに残してください。
- 既存のビルドとテストを壊さないでください。作業の前と後に、このプロジェクトのビルド・テスト・lint（あるものだけ）を実行し、結果を記録してください。作業前から失敗するものは、そのことを記録してください。
- できる限り、アプリ本来の UI コンポーネントと計算ロジックを再利用してください。見た目だけ似せた作り直しは避けてください。再利用できなかった部分は、その理由を記録してください。
- 閲覧者の負担（CPU やファイルサイズ）も考えてデモを設計してください。

## 記録（このフォルダの `ONBOARDING_LOG.md` に、作業しながら書いてください）

- 見せる機能を何にしたか、その理由
- 再利用したもの（コンポーネント、ロジック、スタイル）と、新しく書いたもの（ファイルと行数）
- 実行した README Runtime のコマンドと回数、失敗したコマンドとエラーコード、どう対処したか
- 分かりにくかったドキュメントやエラーメッセージ、困った点
- 作業前後のビルド・テスト・lint の結果
- 成果物（SVG のパス、README への埋め込み）

## 終わりの条件

- `build --json` と `check --json` が `ok: true` で、生成した SVG があること
- README.md にカードを埋め込むこと
- 最後に、記録の要約を日本語で報告してください
```

</details>

### ローカル GUI（設定の調整とプレビュー）

カードの設定（`steps`・`stepMs`・`hold`・`loops`・`init`・`altInits`・タイトル）をブラウザ上で調整し、実際の `generate()` によるライブプレビュー・保存済みカードとの比較・`check` の確認ができるローカル用 GUI を [`gui/`](gui/README.md) に同梱しています（README Runtime 本体の依存やコードには影響しません）。

```sh
cd gui && npm install && npm run dev   # http://127.0.0.1:5175/（ループバックのみ）
```

現在は単一整数状態のカード設定（最大2,000ステップ）に対応しています（先頭の `mockcraft-interpolated` のような複数の値の状態のカードは、まだ GUI で編集できません。GUI が最初に開く `readme-runtime.json` の先頭のカードは、1つの整数の `mockcraft-packed` です）。詳細は [`gui/README.md`](gui/README.md) を参照してください。

## 閲覧者の負担

- カードが再生中に使う CPU は、1ステップごとに表示部分を描き直す分だけです（実行全体は最初に1回だけ計算します）。目安は、更新の頻度（`stepMs`）と表示部分の要素数です。
- 今の先頭カード（`mockcraft-interpolated`、補間・無限ループ）は、発表用に見栄えを優先して選んだもので、閲覧者の負担は大きめです。1枚だけ表示したときの再生中の CPU は 1コアの 48.4%（Chromium）・62.0%（Firefox）・46.1%（WebKit）で、同じセッションで測った補間しない同じカード（`mockcraft`、8.3%・10.2%・11.1%）の約4〜6倍でした（3回の中央値、Windows のデスクトップ1台。画像全体をフレームごとに描き直すため）。補間しないカードは、それまでの先頭カード（1つの整数の状態）より増えています（別のセッションで 12.5%・20.8%・14.0% 対 7.0%・13.5%・10.2%。表示部分の要素 86 → 135、毎ステップ選ぶ状態の値 1 → 4、画像 760×450 → 800×500）。詳細は [`bench/README.md`](bench/README.md#公式デモの刷新2026-11-29)。
- 先頭が補間しないカードだったときの README（`893df5d` で測定、画像3枚）を幅 1280・高さ 800 の画面で開くと、先頭が見えている間の再生中の CPU は 1コアの 13.6%（Chromium）・42.5%（Firefox、3回で 26.5〜45.3%）・16.9%（WebKit）、3枚すべてが画面に入ると 55.3%・48.0%・27.5% でした。同じセッションで測った刷新前の README（`c9e8858`）は、先頭 8.2%・26.6%・17.1%、すべて 47.4%・38.8%・29.3% です（[`bench/README.md`](bench/README.md#公式デモの刷新2026-11-29)）。補間版を先頭にした今の README 全体は測っていません。
- 2026-11-24 の README（コミット `3bdd788`、画像3枚。先頭は旧カード）を幅 1280・高さ 800 の画面で開くと、再生中の CPU は 1コアの約 8〜25% でした（改善前の README は 34〜113%）。3枚すべてが画面に入ると 27〜43% でした（[`bench/README.md`](bench/README.md#css-ランタイムの改善2026-11-24)）。
- 既定（`"loops": "auto"`）では、ページを開いてから約1分ぶん再生し、最後の状態で止まります。止まった後は CPU を使いません（3エンジンで確認）。ただし、同じページに約1分以上いると止まったカードしか見えず、Firefox では再読み込みしても止まったままでした（GitHub の本番ページで実測、[`bench/github-playback.mjs`](bench/github-playback.mjs)。再読み込みで画像が作り直されず、時計が続いていると考えられます）。この README のカードは、いつ開いても動いているように `"loops": "infinite"` にしています。
- 画面外にあるカードの時計は、Chromium と WebKit では表示中と同じように進み、Firefox では画面に入るまで止まります（実測）。そのため Chromium と WebKit では、ページの下の方のカードが、読み手が着く前に再生を終えていることがあります。ずっと動かすには `"loops": "infinite"` にします。
- WebKit（Windows の Playwright）は、画面外のカードも描き続けます（無限ループで 1コアの約 2〜3%）。2026-11-25 の先頭カード（今の `mockcraft-packed`）を無限ループで表示し続けると、メモリ（ワーキングセット）は 1分で +70 MB、5分で +112 MB まで増え、その後 15分までは +107〜117 MB でほぼ横ばいでした。README の画像3枚を一度に表示したときは 5分で +239 MB、15分までは +235〜244 MB でした（どちらも1回の計測。それより長い時間と実機の Safari は未計測）。Chromium と Firefox は、5分間ほぼ一定でした（mockcraft で +34〜44 MB）。有限回の再生では、止まった後のメモリは増えませんでした（WebKit、40 ステップのカードを3分間）。
- OS の「動きを減らす」設定（`prefers-reduced-motion`）では、アニメーションせずに最後の状態を表示します。
- UI カードで `"interpolate": true`（または `"ease"` など）を有効にすると、離散状態選択（`.D`）は `stepMs` ごとのまま、位置や変形などの連続スタイル値だけをフレームレートで滑らかに補間します（`examples/mockcraft` の5つの値のカード、160ステップで gzip 13.4 → 15.5 KB、Chromium style 30 → 50 ms/秒・paint 5 → 25 ms/秒。2026-11-28 の測定。既定の `"loops": "auto"` では再生終了後に 0% になります。詳細は [`bench/README.md`](bench/README.md#サブステップ連続補間42026-11-28)）。画像全体をフレームごとに描き直すため、再生中の CPU は離散のカードの数倍になります（先頭のカードで約4〜6倍、上の測定）。
- `build --json` は、カードごとに1秒あたりの更新回数、サブステップ補間の有無（`interpolated`）、再生が続く秒数、表示部分の要素数、gzip のサイズを `perf` で返し、重くなりそうな設定を `PERF_*` の警告（設定の直し方 `fix` つき）で知らせます。 `perf.css` はファイルの内訳（1ステップの CSS とその数、表示部分、初期状態）で、生成したカードの `cards[].step` は、1ステップの CSS が大きくなる原因（±999,999 を超えうるため変数に保存できず、使う箇所ごとに複製された共有値を状態の式で、ビットごとに展開される2変数の and/or/xor の数）を返します。1ステップが 50 kB を超えると `STEP_LARGE_CSS` で警告します（t-rex-runner の最初の版は 1ステップ 1.26 MB、ファイル 4.0 MB でした）。

## 安全性

README Runtime は、信頼できるプロジェクトで使うローカル・CI 用のビルドツールです。`build` は設定にあるビルドコマンドをシェルで実行し、`build` と `check` はデモのコンポーネントを Node.js で描画します（`check` はビルドコマンドを実行しません）。任意の外部コードを安全に実行するためのサンドボックスではありません。

生成した SVG はスクリプトを含みません。GitHub の README の画像は `<img>` で表示されるため、SVG がスクリプトを実行したり外部のリソースを読み込んだりすることもありません。

## 仕組み

```
your code (C / Rust / AssemblyScript ...)  ──build command──▶  .wasm  ──readme-runtime──▶  card.svg  ──<img>──▶  browser CSS computes
                                                                 │
                                                                 └─ export step(i32) -> i32   (状態を1つ進める関数。
                                                                    複数の値なら step(): void か値ごとの step_x(x, y, …))
```

1. `.wasm` から指定した export 関数を読み、制御フロー（`if` / `block` / `br_if` / `br_table` / `return` / 関数呼び出し）を記号実行して、分岐のない式に変換します。
2. 式を `calc()` / `mod()` / `round()` / `clamp()` などの CSS 数学関数に変換し、登録済みカスタムプロパティ（`@property … syntax:'<integer>'`）に割り当てます。
3. SVG の中に `<g>` を入れ子にし、各段が親の状態から次の状態を計算します。段ごとにプロパティ名を交互に切り替えることで、CSS の循環参照を避けています。401ステップ以上（最大2,000ステップ）では、1つの `<g>` 要素内で非継承の登録済み整数プロパティを順に連鎖させて複数ステップを計算し、DOMの入れ子を320段以内に抑えます。各ステップは自分の状態をステップごとの名前（`--rS<k>`）でも書き出します。
4. 区間解析で、CSS で正確に表せない値になりうる箇所を見つけ、そこに範囲ガードを入れます。ガードが働くと、そのステップで `OUT OF RANGE` と表示して止まります。条件分岐（`select`）の値は、選ばれる側の腕を条件で絞って求めます（`x < 0 ? 0 : x > 4095 ? 4095 : x` は 0〜4095。ガードが働かない実行では比較も選択も正確に計算されるため）。
5. アニメーションする時計 `--rt` は、最も内側の表示部分だけにあり、書き出された状態から何ステップ目を表示するかを選びます（長い実行や複数値の状態では、2の冪ブロックによる2次元因数分解で選択式の評価負荷とサイズを抑えます）。時計が進んでも、実行全体（入れ子の段）は計算し直されません。

既存 UI のカードでは、デモの TSX を esbuild で束ね、React の `renderToStaticMarkup` で静的 HTML にします。view 値を変えて何度か描画し、出力の違いから束縛を推定します（style の数値は `calc(var(--view) * a + b)`、SVG の座標・寸法などの属性の数値は同名の CSS プロパティ、テキスト中の数値は CSS カウンタ（ゼロ埋めは桁ごと）、クラス名・文言・要素の有無の違いは値ごとの変種を `@container style(--view: k)` で切り替え。同じ表示になる値どうしは1つの変種を共有し、変種どうしで共通の親要素と前後の子要素は変種の外に1つだけ残します。SVG の中の変種は `<g>` で包みます）。部品が import した画像は data URI として埋め込みます。推定したテンプレートは、実行中のすべての状態でコンポーネントの直接描画と一致することを確かめてから出力します。さらに `"interpolate": true` を指定すると、テキストのカウンタ・`@container` の切り替え・整数専用プロパティ（`z-index` や `grid-*`）・`halt`/`hold`/`trap` の停止境界は離散のまま保ちつつ、位置や `transform` などの連続スタイル束縛だけを次ステップの view 値へ向かってサブステップ補間します。

<details>
<summary><b>設定 <code>readme-runtime.json</code></b></summary>

```json
{
  "cards": [
    {
      "name": "collatz",
      "title": "Collatz conjecture",
      "wasm": "examples/collatz/collatz.wasm",
      "build": {
        "command": "node tools/cc-wasm.mjs examples/collatz/collatz.c examples/collatz/collatz.wasm",
        "inputs": ["examples/collatz/collatz.c", "tools/cc-wasm.mjs"]
      },
      "export": "step",
      "init": 27,
      "altInits": [97, 871],
      "steps": 120,
      "halt": 1
    }
  ]
}
```

| キー | 意味 | 既定値 |
|---|---|---|
| `name` | カード名。出力は `readme-runtime/<name>.svg` | 必須 |
| `wasm` | `.wasm` のパス | 必須 |
| `init` | 初期状態 x₀。複数の値の状態では名前つきのオブジェクト（`{"x": 3, "y": 5}`） | 必須 |
| `state` | 複数の値の状態の、値の名前（順序つき、8個まで）。step・view・停止判定の引数の順序です（「複数の値を持つ状態」） | なし |
| `altInits` | URL の `#x<値>` で選べる、ほかの初期値（16個まで）。それぞれ `init` と同じくビルド時に照合します。同じページに同じファイルを2回以上置くときは、`card.svg?x97#x97` のようにクエリも変えてください（WebKit は URL が同じ画像の文書を共有し、フラグメントを切り替えるたびに実行全体を計算し直すため、2枚で 1コア近くになりました） | なし |
| `export` | 実行する export 関数（`(i32) -> i32`）。複数の値の状態では `step(): void`、または値ごとの関数（`{"x": "step_x"}`） | `step` |
| `steps` | 最大ステップ数（1〜2000） | 120 |
| `halt` | 状態がこの値になったら停止（1つの整数の状態のみ） | なし |
| `haltExport` | 停止判定に使う export 関数（`(i32) -> i32`、非0で停止。複数の値では状態全体を受け取る）。これも CSS に変換されます | なし |
| `stepMs` | 1ステップのミリ秒 | 150 |
| `loops` | 再生の回数。`"auto"` はページを開いてから約1分ぶん、`"infinite"` は止まらない。終わると最後の状態で止まる | `"auto"` |
| `interpolate` | UI カードのサブステップ連続補間。`true`（`"linear"`）、`"ease"` / `"ease-in"` / `"ease-out"` / `"ease-in-out"` / `"cubic-bezier(...)"`、または `{"easing", "views"}`（対象 view を限定）。1ステップで実行の範囲の半分以上動く view（折り返し・再出現）は、補間すると1ステップで画面を横切るため `UI_INTERPOLATE_JUMP` で警告します（`fix` はその view を除いた設定） | `false` |
| `layout` | UI カードの寸法と、UI の収め方。`aspect`（`"auto"`、`"landscape"` 16:9、`"square"`、`"portrait"` 4:5、`"W:H"`）、`width`（SVG の幅、360〜1600 px）、`fit`（`"none"` 原寸、`"contain"` 縮小して全体を入れる・拡大はしない、`"cover"` 埋めて切り取る）。縮小は `foreignObject` の中の CSS で行います（WebKit は SVG 側の縮小を `foreignObject` の中身に効かせないため）。切れる・文字が小さい・余白が多いときは `LAYOUT_*` の警告が出ます。トレースカードは今は `"aspect": "auto"`（800×300）のみ。例: [`examples/mockcraft/readme-runtime.json`](examples/mockcraft/readme-runtime.json) の `mockcraft-landscape`・`-square`・`-portrait` | なし（今までと同じ寸法） |
| `build.command` | `.wasm` を作るコマンド。言語非依存で、シェルでそのまま実行します | なし |
| `build.inputs` | コマンドが読むソース（glob可）。これが変わったときだけ `command` を実行します | `build` があれば必須 |
| `ui` | 既存UIのカードにする: `entry`（デモのTSX/JSX）、`views`（view名→export関数）、`css`（スタイルシート）、`tsconfig`、`width`/`height`（UI を描く大きさ。省略するとルート要素の inline の px）、`credit` | なし |
| `title` / `hold` / `bits` / `out` | 表示タイトル / 最終状態の保持ステップ数 / トレースの行数（4〜20） / 出力先 | `name` / 12 / 20 / `readme-runtime/<name>.svg` |
| `svgTitle` / `svgDesc` | SVG の `<title>`（読み上げ用の名前）と `<desc>`（説明）の文。英語以外の README で、読み上げや検索に出る文をその言語にするときに使います | `<title>` は「`title` — README Runtime」、`<desc>` は英語の定型文 |

</details>

<details>
<summary><b>キャッシュと差分ビルド</b></summary>

`build` は `readme-runtime.lock.json` にハッシュを記録し、必要なものだけを作り直します。

| 変更 | 動作 |
|---|---|
| `build.inputs` のファイル、または `build.command` | ビルドコマンドを実行する。できた `.wasm` が前回と同じバイト列なら、カードは作り直さない |
| `.wasm`、カードの設定、README Runtime本体（変換器・テンプレート） | カードだけ作り直す |
| 何も変わっていない | 何もしない（`--force` で強制） |

`build.inputs` の書き方:

- ファイルのパス、またはディレクトリ（その下のすべてのファイル）を指定します。
- globも使えます。`*` と `?` はパスの1階層内、`**` は0個以上のディレクトリに一致します（`src/**` はsrc以下のすべて、`src/**/*.c` はsrc以下のすべての `.c`）。
- どのファイルにも一致しないパターンはエラーになります（ソースを変えたのに何も起きない、という事故を防ぐため）。
- すべてのカードの出力（`.wasm` とSVG）と `readme-runtime.lock.json` は、パターンに含まれていても自動的に除外します。ディレクトリやglobの走査では、`node_modules`・`.git` などと、`.DS_Store` などOSが作るファイルも除外します（それ以外の隠しファイルは含めます）。

ハッシュは改行コードを正規化して計算するため、WindowsとLinuxのチェックアウトで結果が変わりません。

</details>

<details>
<summary><b>CI（チェックのみ）</b></summary>

`init` が作る `.github/workflows/readme-runtime.yml` は `readme-runtime check` を実行するだけです。

- ソースが変わったのにカードが作り直されていない、`.wasm` がずれている、SVGが手で編集されている、のいずれかで失敗します。
- コンパイラを必要としません（ビルドコマンドは実行せず、記録したハッシュと照合します）。既存UIのカードのために、プロジェクトの依存はインストールします。
- README Runtime は `init` を実行したコミットに固定されます。版を上げるときは、ローカルで新しい版の `build` を実行し、ワークフローのコミットも合わせて更新します。
- 自動commit・pushは一切しません。失敗したらローカルで `build` してcommitしてください。

</details>

<details>
<summary><b>CLI</b></summary>

```
readme-runtime analyze [dir] [--no-render] [--include features,src/features] [--max-components 40]
readme-runtime init --ui <file.tsx>[#Export] [--name demo] [--css a.css,b.css]
readme-runtime init [--wasm <file.wasm>] [--export <name>] [--init <n>]
readme-runtime build [names...] [--force] [--quick]
readme-runtime check
  readme-runtime render <file.wasm> --init <n> [-o card.svg] [--export step] [--steps 120] [--halt <n>] [--halt-export <name>] [--loops auto|infinite|<n>] [--title <text>] [--step-ms 150] [--hold 12] [--bits 20]
readme-runtime inspect <file.wasm>
```

</details>

<details>
<summary><b>対応範囲と制約</b></summary>

CSSには桁あふれする整数型がなく、`calc()` は浮動小数点で計算されます。ブラウザごとの実測結果から、正確に計算できる範囲を決めています。

| | Chromium (Chrome/Edge) | Firefox | WebKit (Safari) |
|---|---|---|---|
| 式の途中の計算 | double | **float32**（`rem()` は `a − b·trunc(a/b)`、`mod()` は `a − b·floor(a/b)` をfloat32で計算） | double |
| 除算 `a / b` | 正確 | float32で正確に丸め | **`a × (1/b)` で計算**（例: 2401/49 が 48.999…） |
| `var()` で受け渡す計算済みの値 | **有効数字6桁に丸める** | int32に丸めたfloat32 | double |
| `calc()` の入れ子の深さ | 約95段まで | **約75段まで**（超えると宣言ごと無効） | 約105段まで |

この実測から、次の範囲を保証します。

- **状態と、段の間で受け渡す値: |x| ≤ 999,999**。
- 式の途中の値: |x| < 2²⁴。ただし、2の冪以外で割る・剰余を取る値と、ビット演算（`and` / `or` / `xor` / `clz` / `popcnt`）にかける値は |x| < 2²³。
- 商は `round(nearest, (a − rem(a, b)) / b)` の形で求めます。`rem()` と `mod()` はどのエンジンでも正確なので、WebKitの除算の誤差も吸収できます。
- 式は入れ子24段ごとに一時プロパティへ分割し、どの宣言も40段以内に収めます。

保証のしかた:

- **ビルド時**: 本物のWasmの実行結果と、生成したCSSを4つの演算モデル（理想・Chromium・Firefox・WebKit）で評価した結果を全ステップ比較します。表示部分が時計で選ぶ値（表示するステップ、状態、停止の表示）も、時刻を変えて比較します。範囲を超える値が出るとエラーで止まり、カードは生成しません（例: 初期値77671は14ステップ目で1,327,102になるため拒否。`(x * 65536) % 32749` のように途中で2²⁴を超える式も拒否）。`altInits` の初期値も同じように照合します。
- **閲覧時**: すべての状態（|x| ≤ 999,999）について区間解析を行い、範囲を超えうる値には「範囲ガード」をCSSに埋め込みます。SVGの初期値を書き換えた場合でも、表示は **本物のWasmと同じ値か、`OUT OF RANGE` で停止するかのどちらか** になるように設計しています（i32の桁あふれに依存するコードも、桁あふれが起きる入力では停止します）。この性質は、命令パターンごとに境界値を含む入力と、22プログラムの実ブラウザ検証で確認していますが、形式的な証明ではありません。
- ガードは保守的です。CSSは条件分岐の**両方の腕**を計算するため、使われない側の腕で範囲を超える値が出るプログラム（例: `x < 4000 ? x*x % 10007 : x / 3`）は、ビルド時に拒否されます。

対応する命令:

- i32の算術・ビット演算・シフト・比較・`select`（符号なしの除算・剰余・比較を含む）
- `block` / `if` / `br` / `br_if` / `br_table` / `return`、非importの関数呼び出し（インライン展開）、immutableなglobal
- 複数の値の状態では、`state` に挙げた export の可変グローバルの読み書き（分岐・呼び出しをまたいでも、値の流れとして変換します）

非対応（命令名とヒントつきのエラーになります）:

- ループ、線形メモリ、i64・浮動小数点、import関数の呼び出し、再帰、状態ではないmutableなglobal、可変量のrotate、multi-value（複数の戻り値）
- ループはREADME Runtime自身が担当するので、`step()` には1ステップ分だけを書いてください。

その他:

- 0除算などのトラップは、本物のWasmと同じステップで検出し、カードに `TRAP` / `STOPPED` と表示します。
- 実行は、ビルド時に `steps` ステップぶんの CSS 計算鎖として展開されます（400ステップまでは1段1ステップ、401〜2,000ステップでは1要素内に複数ステップを展開して `<g>` の入れ子を320段以内に維持します）。途中の状態値はSVGに保存されず、すべて表示時にCSSが計算します。
- ステップ数は最大2,000です。初回表示時に全ステップを計算するため、ステップ数に比例して初回描画時間とファイルサイズが増えます（`mockcraft-state` の5変数UIカードで 160ステップ gzip 13.3 KB / 初回 42〜61 ms、1,600ステップ 54.1 KB / 初回 102〜218 ms、2,000ステップ 65.3 KB / 初回 118〜258 ms。[`bench/results/unroll.json`](bench/results/unroll.json)）。
- **有限再生・周期的再生・無制限遷移の境界**: `<img>` 内の CSS アニメーションはアニメーション時刻 `t` の純粋関数であり、前フレームの計算結果を次フレームへ書き戻す記憶素子を持ちません（同一要素上のカスタムプロパティ循環は CSS Variables 仕様により無効化され、継承は親→子の一方向です）。そのため、一般の非周期な `step()` を空間展開なしに無制限ステップ継続することは CSS の計算モデル上できません。`"loops": "infinite"` は既定では `0..steps` の有限区間の繰り返し再生（`finite-replay`）ですが、`step(x_steps) == x_0` となる周期 `P = steps + 1` の軌道を `"hold": 0` で回すと、時刻 `0` への折り返しがそのまま次の状態遷移と一致し、切れ目のない周期的継続実行（`periodic`）になります。`build --json` の `cards[].execution` に実行方式（`finite` / `finite-replay` / `halt` / `periodic`）と検出された周期 `cycle` を返します。

動作確認したブラウザ: Chrome 157 / Edge 157（Windows）、Playwright 1.65 の Chromium・Firefox・WebKit。実機のSafari（macOS/iOS）では未確認です。
必要な機能: `@property`、`mod()` / `round()`、CSSアニメーション。目安は Chrome/Edge 125以降、Firefox 128以降、Safari 16.4以降です。既存UIのカードの変種の切り替えには、さらにカスタムプロパティの `@container style()` が必要です（Safari は 18 以降と言われていますが、実機では未確認です）。`altInits` の切り替えは、URL のフラグメントが SVG 内の `:target` になることを使います（3エンジンで確認）。

既存UIのカード（`ui`）で保証すること:

- **設定した実行の全状態**と、**変種で表すview（64通り以内）の全値**は、直接描画と一致することをビルド時に確認します。
- 値の範囲が広いview（数値の束縛）は、範囲が8,192値以内なら全値を1つずつ確認します（他のviewはランダム）。
- 試行錯誤の間は `build --quick` で、実行で現れるview値だけを確認できます（t-rex-runner のカードで生成 36 秒 → 9 秒。生成されるカードは同じで、`UI_QUICK` で警告します）。`--quick` なしの `build` と CI の `check` は、ここに挙げた確認をすべて行います。
- **広いview同士の組み合わせは、抽出による確認です。** 例えば「`x` と `y` がともに特定の範囲にあるときだけ色が変わる」部品では、SVGの初期値を書き換えた先の状態が確認から漏れることがあります。どのviewを全値確認し、どのviewを抽出で済ませたかは、`build --json` の `ui.verifiedEachValue` / `ui.sampledViews` に出ます。

既存UIのカード（`ui`）の制約:

- view値は ±999,999 以内です。
- 表示の違いを値ごとの変種で表すviewは、64通り以内（組み合わせは512通り以内）にしてください。同じ要素（またはその内側）を変えるviewどうしは値の数が掛け算になり、兄弟の要素に分ければ掛け算になりません。超えたときの `UI_TOO_MANY_VARIANTS` は、その要素の場所、各viewの値の数と値域（実行で現れる範囲も）、各viewが変える要素と理由を返します。viewの値の範囲は、実行で現れる値ではなく、Wasmのコードからすべての状態について求めます（SVGの初期値を書き換えても正しく表示するため）。
- 要素が増減するときは、増減する子だけを変種にし、共通の親・前後の子は変種の外に残します。ただし、子や文字列そのものが表示を決める要素（`textarea`・`select`・`option`・表の行など）の中には変種の包み要素を入れられないので、その要素ごと変種にします。インライン SVG の中では、`<svg>`・`<g>`・`<a>` の下にある図形・画像・`text`・`g` の変種を `<g>` で包みます（`@container style()` による `<g>` の切り替えを3エンジンの `<img>` で確認。Firefox はアニメーション中の再評価を、HTML の変種と同じく UI の外側のサイズコンテナで行う）。`text` の中・`defs`・グラデーションなどの中の変化と、`id` を定義または参照する `<svg>` では、`<svg>` 全体を変種にします。変種の中で定義した `id` を外から参照している（`url(#id)`・`href="#id"`）部分も、変種の外には出しません。変種になる要素が定義する `id` を外の要素が参照しているとき（兄弟の `<svg>` を塗るグラデーションなど）は、参照元を含む共通の祖先まで変種の範囲を広げます（変種ごとに `id` を付け替えるため、外からの参照が最初の変種を指したままにならないように）。スタイルシートが子・兄弟の構造に依存するセレクタ（`> li`・`li + li`・`:empty`・`:has()`、Tailwind の `space-y-*` など）で変種の周りの要素を選んでいるとき、CSS の `url(#id)` で塗っているとき、マークアップに `<style>` があるときは、親を共有せず推定した位置で変種にします（`build --json` の `cards[].ui.sharedParents` に、使ったかどうかと理由が入ります）。同じ表示になる値どうしの共有は常に行います。ルート要素自体の属性や構造が変わると、UI全体が変種になります（`build` が `UI_WHOLE_VARIANTS` で警告します）。
- CSS Modules（`*.module.css`）: import したクラス名は esbuild の `local-css` が付ける名前（`ファイル名_クラス名`。決定的）になり、その CSS は `ui.css` の後ろに入ります（アプリでも部品の CSS は全体の CSS の後に読み込まれるため）。中の相対 `url()` の画像は data URI に、`url(/logo.png)` のような絶対 URL はそのまま残します（`<img>` 内では読み込まれません）。CSS Module が `@import` する普通の `.css` は取り込まないので、必要なら `ui.css` に挙げてください。
- スタイル: Tailwind 4 はREADME Runtime同梱のコンパイラで、Tailwind 3（`@tailwind base` など）はプロジェクト自身の tailwindcss 3・PostCSS・`tailwind.config` でコンパイルします（依存のインストールが必要）。
- テキスト中の数値は整数の一次式に限ります。`0` で固定の桁数に埋めた数値（`String(n).padStart(5, '0')` の `00316`、時計の `05:09`）は、桁ごとのカウンタで表示します（viewの範囲のすべての値でその桁数に収まるときだけ。`padStart` は桁を切らないため）。桁区切り・小数・ほかの文字での埋めのように形が変わる数値は、値ごとの変種にする必要があります。SVGの `<text>` 内の数値は、その `<text>` 要素ごとの変種になります（CSSカウンタがSVG内では使えないため）。
- 属性はすべて残します（`type`、`id`、`data-*`、`aria-*` など）。`data-*`・`aria-*`・`title`・`role` などの変化は、CSSやTailwindのクラスがその属性を参照しているときだけ変種にし、それ以外は最初の値のまま残します（画像には影響しないため）。変種の中のSVG定義（marker、gradient など）は、変種ごとに別のidを付けます。
- 数値を束縛できるのは、`style` とテキストの中、および SVG の次の属性です: `circle` の `cx`・`cy`・`r`、`ellipse` の `cx`・`cy`・`rx`・`ry`、`rect` の `x`・`y`・`width`・`height`・`rx`・`ry`、すべての図形の `opacity`・`fill-opacity`・`stroke-opacity`・`stroke-width`・`stroke-dasharray`（数値1つ）・`stroke-dashoffset`・`font-size`。カードは属性を最初の値のまま残し、同名の CSS プロパティで上書きします（Chromium・Firefox・WebKit の `<img>` で、静的な値・アニメーションの値・再生中のいずれでも属性と同じ描画になることを実測: [`bench/svg-binding.mjs`](bench/svg-binding.mjs)）。どれかのエンジンがプロパティとして扱わない属性（入れ子の `svg`・`use`・`text`・`image` の `x`・`y`・`width`・`height`、`line` の `x1` など、`path` の `d`、`points`）の数値は束縛できません（エラーメッセージで理由を示します）。React は長さの0を単位なしで書きます（`left:0` と `left:4px`）が、`left`・`width`・`margin-*`・`font-size` など単位が px に決まる長さのプロパティでは `0px` として扱うので、0をまたぐ値も束縛できます。単位のない数値、カスタムプロパティ、ショートハンド、関数の引数は書き換えません。
- 変種の要素は `<rr-case>` で包まれ、表示しない変種も文書に残ります。そのため、子や兄弟を条件にするセレクタ（`li + li`、`:nth-child`、`space-y-*` など）が変種の要素に当たる場合は、アプリと見た目が変わることがあります（`build` が `UI_STRUCTURAL_CSS` で警告します）。変種の中のフォーム部品（`textarea`・`select`・`input`）は、Chromium が `<img>` 内でコンテナクエリにより表示したときの幅を実行ごとに変えるため、`UI_FORM_VARIANTS` で警告します（フォーム部品は変種の外に置いてください）。
- ページ全体のレイアウト用の `html`/`body` のルール（`display`、中央寄せ、`min-height:100vh`、余白など）はUIに適用しません。文字・色・カスタムプロパティだけをUIの外枠に引き継ぎ、`html` の `font-size` は `rem` の基準としてSVGのルートに移します。
- 描画は UTC・`en-US` で行います（開発機とCIで同じカードになるように）。日時や数値の書式は、このロケールで表示されます。
- 変種の切り替えに `@container style()` を使います（実測した Chromium / Firefox / WebKit は対応）。Firefox はアニメーションだけで変わった値ではこの条件を評価し直さないため（実測）、UIのさらに外側の要素をサイズコンテナにして、幅をステップごとに変えています（UIの寸法は変わりません）。`@container style()` に対応しないブラウザでは、各変種の最初の状態が表示されます。
- 外部画像とWebフォントは `<img>` 内では読み込まれないため、フォントはシステムフォントで代替します。コンポーネントが import した画像（`.png`・`.jpg`・`.gif`・`.webp`・`.avif`・`.svg`）は、Vite が URL を返すのと同じ位置に data URI を入れてカードに埋め込みます（3エンジンの `<img>` と GitHub の CSP で表示を確認。`build --json` の `ui.imageBytes`、256 kB を超えると `UI_LARGE_IMAGES`。変種は自分が表示する画像を複製します）。`ui.css` のスタイルシートが相対パスの `url()` で参照する画像も data URI にします（t-rex-runner の前処理スクリプトが書いていたスプライトの CSS と同じカードになることを確認）。絶対パスや外部 URL の画像（`/logo.png`、`https://...`）は表示されません。
- Canvasへの命令的な描画、ブラウザAPIを描画中に使うコンポーネント、フレームワーク専用のimport（`next/font` など）は、そのままでは使えません（`analyze` が判定します）。Canvas の 2D の描画コードは、記録用の代役のコンテキストで実行すれば再利用できます（上の「使い方」）。

</details>

<details>
<summary><b>検証</b></summary>

```sh
npm test                    # 単体・結合テスト
npm run test:browser        # 実ブラウザで <img> 表示したピクセルを解読して、本物のWasmと照合
npm run test:browser:ui     # 既存UIのカードが、同じ状態の直接描画とピクセル単位で一致するか
node bin/readme-runtime.js check
```

`npm test` の内容:

- 約100の命令パターンについて、境界値を含むサンプル入力（2²³〜2²⁴の窓、49や65521の倍数を含む）と4つの演算モデルで「本物のWasmと一致するか、範囲フラグが立つか」を確認します（[`test/compiler.test.js`](test/compiler.test.js)）。
- 出力の決定性、範囲エラー、トラップ、停止判定、時計の各時刻で表示部分が選ぶ値（書き換えた初期値を含む）、`altInits` を確認します（[`test/pipeline.test.js`](test/pipeline.test.js)）。
- 2回の敵対的レビューで見つかった不具合の再現ケースを回帰テストにしています（[`test/soundness.test.js`](test/soundness.test.js)）。
- 複数の値を持つ状態（globals ABI / functions ABI、最大8変数）、400ステップ超の1要素内複数ステップ展開・2次元因数分解選択・実行モード判定、およびUIカードのサブステップ連続補間を確認します（[`test/state.test.js`](test/state.test.js)、[`test/steps.test.js`](test/steps.test.js)、[`test/interp.test.js`](test/interp.test.js)）。
- キャッシュ・差分ビルド・`check` の挙動を確認します（[`test/project.test.js`](test/project.test.js)）。
- 既存UIのカード: 上流ファイルのハッシュ、束縛の推定（条件付きで現れる要素を含む）、非一次式の拒否、Tailwind 3 / 4、描画の決定性、部品やCSSの変更による再生成、時計が唯一のアニメーションであることを確認します（[`test/ui.test.js`](test/ui.test.js)）。
- CLI: `--json` の形式、エラーコード、`analyze` の判定、`init --ui` からビルドまで、CI ワークフローのコミット固定を確認します（[`test/cli.test.js`](test/cli.test.js)）。再生回数と負荷の報告・警告は [`test/perf.test.js`](test/perf.test.js) です。

ブラウザ検証（[`test/browser/run.js`](test/browser/run.js)）の条件:

- SVGを `image/svg+xml` と、GitHubと同じCSP（`default-src 'none'; style-src 'unsafe-inline'; sandbox`）で配信し、JavaScriptを無効にしたページの `<img>` で表示します。
- 値はスクリーンショットのピクセル（32bitレジスタのLED、トレースの列、状態ドットの色）だけから読み取ります（`steps > 400` で1要素に複数ステップを展開したカードでは、トレースは段ごとの代表列となるため32bitレジスタのLEDと状態ドットで照合します）。
- 対象は22プログラム（600ステップ途中停止や1,600ステップ実行を含む）です。C（Collatz、90分岐のif連鎖、符号なし剰余、49や65521での除算、Fibonacci LFSR、Rule 30）、Rust（ガロアLFSR）、2変数の状態機械、命令を直接組んだWasm（LCG、xorshift、桁あふれ依存、2乗の剰余、popcount、float32が溢れるハッシュ、0除算トラップなど）を含みます。
- 各プログラムについて、**生成済みSVGの初期値だけを書き換えた値**（生成器はその値を知りません）でも、表示が本物のWasmの軌道と一致するか、範囲外になるステップで `OUT OF RANGE` になることを確認します。URL のフラグメント（`#x97`）で選んだ初期値も同じように確認します。
- 時計を固定した決定的な検証、実際のアニメーション（時間とともにステップが進み、どの瞬間も正しい）、`prefers-reduced-motion` の3種類を行います。

既存UIのカード（[`test/browser/ui.js`](test/browser/ui.js)）: `mockcraft-interpolated`（先頭、5つの値・16:10・補間）・`mockcraft`（同じカードの補間なし）・`mockcraft-packed`（1つの整数）・`air-drawing`・`mockcraft-state`（5変数）と、`fidelity`・`svg-chart`（テスト用の部品）、`layout` の例（`mockcraft-square`・`mockcraft-state` の切り取り・`fluid-portrait`）で、生成時の初期値と書き換えた初期値の両方について、サンプル時刻で時計を固定した場合とアニメーションを一時停止した場合を、同じ状態のコンポーネント直接描画とピクセル単位で比べます（Firefox・WebKit は差分 0 px、Chromium は CSS カウンタ前後のテキスト字送り差として 150 px 以内を許容。2,000ステップまでの最終状態照合は [`bench/unroll.mjs`](bench/unroll.mjs)）。補間したカードは、ステップの境目（補間率 0）で比べます。ステップの間のフレームは画素では照合していません（滑らかさの計測は [`bench/interp.mjs`](bench/interp.mjs)）。

</details>

<details>
<summary><b>技術選定</b></summary>

採用技術は、2026年11月時点の候補と比較して選びました。

| 領域 | 採用 | 比較と判断 |
|---|---|---|
| CSSでの計算 | 登録カスタムプロパティ + `calc()`/`mod()`/`round()`、入れ子の段 | `if()` はFirefoxが非対応（実測）。`@container style()` は3エンジンとも対応（実測）なので、UIの変種の切り替えに採用。Firefox のアニメーション中の再評価は、サイズコンテナで補う |
| Wasm→CSS | 独自のi32変換器 | 対象はi32のみで、命令名つきのエラーが必要。汎用の最適化器（Binaryenなど）は不要 |
| TSX→静的マークアップ | `react-dom/server` をVM内で決定的に実行 | Satoriは独自のレイアウトとフォントでプロジェクトのCSSを再現できない。スクリーンショットはラスタで動かない |
| バンドル | esbuild 0.28 | tsconfigのpathsとJSXに対応し、高速。Vite/Rollupはこの用途には過剰 |
| スタイル | Tailwind 4 のコンパイラAPI / Tailwind 3 はプロジェクト自身の tailwindcss 3 + PostCSS（どちらも使用クラスのみ）/ 素のCSS | プロジェクトのCSSをそのまま使える。Tailwind 3 のファイルを 4 で処理すると、v3のテーマがないため色や余白が無言で消える（実測）ので分けた |
| TSプロジェクトの計算 | AssemblyScript 0.28 | JSをWasm化する方式（Javyなど）は、JSエンジンと線形メモリを含むため対象外 |

</details>

<details>
<summary><b>デモの再現（ビルド条件の固定）</b></summary>

[`examples/collatz/collatz.wasm`](examples/collatz/collatz.wasm) はコミット済みで、次の条件で再現できます。

- コンパイラ: WebAssembly版clang [`@yowasp/clang`](https://www.npmjs.com/package/@yowasp/clang) `21.1.4-3`（`package.json` で固定。どのOSでも同じバイト列になります）
- フラグ: `--target=wasm32 -O2 -nostdlib -Wl,--no-entry`（[`tools/cc-wasm.mjs`](tools/cc-wasm.mjs)）
- sha256: `dd40a4b6513c1fe94042a3e636d706a1cf4400f255b9634abea9ccba907e787a`

```sh
npm install
node bin/readme-runtime.js build --force collatz
```

Rustの例（`lfsr-rust`）も作り直す場合は、`rustc` と `rustup target add wasm32-unknown-unknown` が必要です（[`examples/lfsr-rust/README.md`](examples/lfsr-rust/README.md)）。

</details>
