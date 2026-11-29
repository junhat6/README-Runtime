// README demo for mockcraft (github.com/otonasi-muonn/UIdesign): its editor on auto-pilot.
// Everything visual comes from the project's own code, unchanged (see upstream.json):
//   Seg, SegButton, IconButton, TextButton, Icon -> the toolbar  (src/components/ui, src/lib/icons.tsx)
//   buildPreset / mk / LABELS                    -> element data (src/lib/templates.ts, defaults.ts, types.ts)
//   ElementView                                  -> element markup (src/components/board/ElementView.tsx)
//   globals.css                                  -> styles and design tokens (src/app/globals.css, Tailwind 4)
// The page and the inspector on the right are laid out here from mockcraft's own elements. The
// props are view values that README Runtime computes in CSS from autopilot.wasm.
import { ElementView } from "@/components/board/ElementView";
import { IconButton, TextButton } from "@/components/ui/buttons";
import { Seg, SegButton } from "@/components/ui/Seg";
import { Icon } from "@/lib/icons";
import { buildPreset } from "@/lib/templates";
import { mk } from "@/lib/defaults";
import { LABELS } from "@/lib/types";

type Views = { dx: number; dy: number; on: number; sel: number; hits: number; corner: number };

const PAGE = { x: 14, y: 60, w: 516, h: 304 }; // the screen being edited, in the canvas
const PAD = 12; // card offset inside the page at dx = dy = 0
const PANEL = { x: 544, y: 60, w: 194, h: 304 }; // the inspector
const ink = { panel: "#17171d", field: "#1d1d24", fg: "#eceae5", dim: "#a4a19a", mute: "#7d7a73" };
const segIcon = "h-[15px] w-[15px]";

export default function Editor({ dx, dy, on, sel, hits, corner }: Views) {
  const card = buildPreset("card", PAD + dx, PAD + dy, PAGE.w);
  const field = (x: number, y: number, text: string) =>
    mk("input", x, y, { w: 80, h: 32, props: { text, fill: ink.field, color: ink.fg, radius: 8, fontSize: 13, border: false } });
  const inspector = [
    mk("text", 14, 12, { w: 166, h: 16, props: { text: "インスペクター", fontSize: 11, weight: 700, color: ink.mute, align: "left" } }),
    mk("text", 14, 32, { w: 166, h: 22, props: { text: `選択中 · ${LABELS[card[sel]?.type ?? "box"]}`, fontSize: 14, weight: 700, color: ink.fg, align: "left" } }),
    field(14, 64, `X  ${PAD + dx}`),
    field(100, 64, `Y  ${PAD + dy}`),
    field(14, 104, "W  300"),
    field(100, 104, "H  200"),
    mk("text", 14, 152, { w: 100, h: 20, props: { text: on ? "→ 右へ移動" : "← 左へ移動", fontSize: 13, weight: 600, color: ink.dim, align: "left" } }),
    // the toggle's own props: its knob follows "on", its fill turns grey when off
    mk("toggle", 128, 148, { props: { on: on === 1, fill: on ? "#ff6a45" : "#3a3a45" } }),
    mk("badge", 14, 196, { w: 166, h: 30, props: { text: `反射 ${hits} 回`, fill: "#ff6a45", color: "#fff", fontSize: 13 } }),
    // always there (one element whose look switches), so the corner does not change the panel's children
    mk("badge", 14, 240, { w: 166, h: 30, props: corner ? { text: "コーナー！", fill: "#ffe6df", color: "#e6502d", fontSize: 13 } : { text: "グリッド 8 px", fill: ink.field, color: ink.mute, fontSize: 12 } }),
  ];
  return (
    <div className="mc-dotgrid" style={{ position: "relative", width: 752, height: 380, background: "#0a0a0d", borderRadius: 12, overflow: "hidden" }}>
      <header className="flex h-[46px] items-center gap-[9px] border-b border-line bg-ink-850 px-3 text-fg">
        <div className="flex select-none items-center gap-[9px] font-disp text-lg font-extrabold tracking-[-0.02em]">
          <span className="h-[9px] w-[9px] rounded-full bg-accent shadow-[0_0_0_4px_var(--color-accent-soft)]" />
          <span>mockcraft</span>
        </div>
        <IconButton icon="undo" label="元に戻す" />
        <IconButton icon="redo" label="やり直し" />
        <Seg>
          <SegButton accent><Icon name="flow" className={segIcon} />フロー</SegButton>
          <SegButton accent active><Icon name="pen" className={segIcon} />編集</SegButton>
          <SegButton accent><Icon name="play" className={segIcon} />プレビュー</SegButton>
        </Seg>
        <div className="min-w-[6px] flex-1" />
        <TextButton icon="export" primary>書き出し</TextButton>
      </header>
      <div style={{ position: "absolute", left: PAGE.x, top: PAGE.y, width: PAGE.w, height: PAGE.h, background: "#ffffff", borderRadius: 10, overflow: "hidden" }}>
        {card.map((el, i) => (
          // ElementView names a button "el-button" while globals.css styles ".el-btn" (the legacy
          // name): the class is passed through ElementView's own className prop, so the button
          // is centred as globals.css intends
          <ElementView key={i} el={el} selected={sel === i} className={el.type === "button" ? "el-btn" : undefined} />
        ))}
      </div>
      <div style={{ position: "absolute", left: PANEL.x, top: PANEL.y, width: PANEL.w, height: PANEL.h, background: ink.panel, borderRadius: 10, border: "1px solid #2c2c35", boxSizing: "border-box" }}>
        {inspector.map((el, i) => (
          <ElementView key={i} el={el} />
        ))}
      </div>
    </div>
  );
}
