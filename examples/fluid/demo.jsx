// A fluid HTML UI for the "layout" examples (#11): flexbox and percentages, no absolute
// coordinates (the opposite of mockcraft, whose elements sit at fixed px positions).
// The state is mockcraft's: examples/mockcraft/logic.wasm, read through the same views.
// Only the root has a fixed size: the design box README Runtime lays the UI out in.
export default function Fluid({ dx, dy, on, hits }) {
  return (
    <div className="fl" style={{ width: 560, height: 236 }}>
      <header className="fl-head">
        <span className="fl-title">Auto-pilot</span>
        <span className={on ? 'fl-pill fl-right' : 'fl-pill fl-left'}>{on ? 'moving right →' : '← moving left'}</span>
      </header>
      <div className="fl-stats">
        <div className="fl-stat"><span className="fl-k">x</span><span className="fl-v">{16 + dx}</span></div>
        <div className="fl-stat"><span className="fl-k">y</span><span className="fl-v">{16 + dy}</span></div>
        <div className="fl-stat"><span className="fl-k">bounces</span><span className="fl-v">{hits}</span></div>
      </div>
      <div className="fl-row">
        <span className="fl-k">position</span>
        <div className="fl-track"><div className="fl-dot" style={{ left: `${dx * 0.375}%` }} /></div>
      </div>
      <div className="fl-row">
        <span className="fl-k">bounces</span>
        <div className="fl-track"><div className="fl-bar" style={{ width: `${hits * 1.5}%` }} /></div>
      </div>
    </div>
  );
}
