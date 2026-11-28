// Browser check for #12: a chart drawn with SVG attributes (as React components write them).
// The numbers in attributes that every engine also applies as CSS properties in an <img>
// (bench/svg-binding.mjs) follow the views as CSS: no variants of the <svg>. A colour and a child
// that switch with another view (on) are variants of those elements only, wrapped in a <g> inside
// the <svg>. (A view that changes markup has its numbers switched too, so they use their own view.)
export default function SvgChart({ dx, dy, sel, hits, on }) {
  return (
    <div style={{ width: 320, height: 150, background: '#fff' }}>
      <svg width="320" height="150">
        <rect x="0" y="0" width="320" height="150" fill="#f3f5f7" />
        <rect x={20} y={140 - dy} width={18} height={dy} rx={3} fill="#2a7" />
        <rect x={44} y={140 - hits * 2} width={18} height={hits * 2} fill="#c63" />
        <circle cx={70 + dx} cy={30 + dy / 2} r={4 + sel * 2} opacity={(5 + sel * 3) / 20} fill="#36c" />
        <ellipse cx={250} cy={75} rx={10 + dx / 8} ry={12} fill="none" stroke="#535" strokeWidth={1 + sel} strokeDasharray={4 + sel} strokeDashoffset={dx} />
        <text x="240" y="24" fontSize={10 + sel * 2} fill="#333">size</text>
        {/* discrete changes inside the SVG: each element's variants are wrapped in a <g> */}
        <rect x="290" y="120" width="14" height="14" fill={on ? '#2a7' : '#a72'} />
        <g>{on ? <circle cx="297" cy="100" r="6" fill="#c63" /> : null}</g>
      </svg>
    </div>
  );
}
