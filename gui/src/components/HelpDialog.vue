<script setup lang="ts">
import { onMounted, ref } from 'vue';

// What this screen is for, in four steps. Shown once on the first visit (remembered in this
// browser), and again from the "使い方" button in the top bar.
const SEEN = 'readme-runtime-gui:help-seen';
const dialog = ref<HTMLDialogElement | null>(null);

function open() { dialog.value?.showModal(); }
function close() {
  dialog.value?.close();
  try { localStorage.setItem(SEEN, '1'); } catch { /* private mode: show it again next time */ }
}
onMounted(() => {
  let seen = false;
  try { seen = localStorage.getItem(SEEN) === '1'; } catch { /* ignore */ }
  if (!seen) open();
});
defineExpose({ open });
</script>

<template>
  <dialog ref="dialog" class="help" aria-labelledby="help-title" @cancel.prevent="close()">
    <h2 id="help-title">README に載せる、動くカードを調整する画面です</h2>
    <ol>
      <li>
        <strong>カードを選ぶ</strong>
        <span>左の一覧から選びます。<b>UI</b> カードは自分のプロジェクトのコンポーネントを動かすもの、<b>trace</b> カードは計算の推移を描くものです。</span>
      </li>
      <li>
        <strong>動きと見た目を変える</strong>
        <span>初期値、速さ、何コマ動かすか、ループ、寸法などを左で変えます。</span>
      </li>
      <li>
        <strong>プレビューで確かめる</strong>
        <span>実際に生成して、ブラウザでの見え方と負荷の目安を確認します。この時点ではファイルを書き換えません。</span>
      </li>
      <li>
        <strong>保存して README に貼る</strong>
        <span>保存すると <code>readme-runtime.json</code> と SVG を更新し、貼り付け用の Markdown をコピーできます。</span>
        <span>コピーした Markdown をリポジトリ直下の <code>README.md</code> に貼り、更新された SVG と一緒にコミットして push すると、GitHub 上で動きます。</span>
      </li>
    </ol>
    <div class="actions">
      <button type="button" class="primary" autofocus @click="close()">はじめる</button>
    </div>
  </dialog>
</template>

<style scoped>
.help { max-width: 560px; width: calc(100% - 32px); padding: 22px 24px 18px; border: 1px solid var(--border-strong); border-radius: 10px; background: var(--panel); color: var(--text); box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5); }
.help::backdrop { background: rgba(0, 0, 0, 0.55); }
h2 { margin: 0 0 14px; font-size: 16px; }
ol { margin: 0; padding: 0; list-style: none; counter-reset: step; display: flex; flex-direction: column; gap: 12px; }
li { counter-increment: step; display: grid; grid-template-columns: 26px 1fr; column-gap: 10px; row-gap: 3px; }
li::before { content: counter(step); grid-row: span 3; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 700; background: var(--accent-soft); color: var(--accent); }
li strong { font-size: 13px; }
li span { grid-column: 2; font-size: 12px; color: var(--muted); line-height: 1.6; }
li b { color: var(--text); font-weight: 600; }
.actions { display: flex; justify-content: flex-end; margin-top: 18px; }
</style>
