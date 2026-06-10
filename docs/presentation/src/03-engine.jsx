// mise-engine.jsx — screen ②: the agent graph lighting up + a streaming log.
// Reads NODES/EDGES/ROLE/GW/GH/FRAMES from window. Props: { f, idx }.

function edgePath(a, b, o) {
  const N = window.NODES, x1 = N[a].x, y1 = N[a].y, x2 = N[b].x, y2 = N[b].y;
  if (o && o.retry) { const mx = (x1 + x2) / 2; return `M${x1},${y1 - 15} Q${mx},${y1 - 48} ${x2},${y2 - 15}`; }
  if (o && o.dash) return `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`;
  if (o && o.curve) return `M${x2},${y2 - 17} C${x2},${y2 - 78} ${x1},${y1 + 78} ${x1},${y1}`;
  const dx = (x2 - x1) * 0.5; return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
}

function EngineView({ f, idx }) {
  const { NODES, EDGES, ROLE, GW, GH, FRAMES } = window;
  const on = {}; (f.active || []).forEach((id) => (on[id] = 1));
  const retryLit = !!f.retry;

  // accumulate log lines up to current frame (cap to last 9)
  const logRef = React.useRef(null);
  const allLogs = [];
  for (let i = 0; i <= idx; i++) (FRAMES[i].log || []).forEach((l) => allLogs.push(l));
  const shown = allLogs.slice(-9);
  React.useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [idx]);

  const rd = f.read;

  return (
    <div className="engine">
      <div className="eng-top">
        <span className="eng-title">the engine</span>
        <span className="eng-sub">{f.phLabel}</span>
        <span className="eng-spacer" />
        <span className="eng-live"><i />Vercel · AWS · Exa · Gateway</span>
      </div>

      <div className="graph">
        <svg className="edges" viewBox={`0 0 ${GW} ${GH}`} preserveAspectRatio="none">
          {EDGES.map((e, i) => {
            const o = e[2] || {};
            const lit = o.retry ? retryLit : (on[e[0]] && on[e[1]]);
            const c = ROLE[NODES[e[1]].c];
            return <path key={i} className={"edge" + (o.dash ? " dash" : "") + (o.retry ? " retry" : "") + (lit ? " on" : "")}
              d={edgePath(e[0], e[1], o)} style={{ "--ec": o.retry ? ROLE.red : c }} />;
          })}
        </svg>
        {Object.keys(NODES).map((id) => {
          const n = NODES[id], lit = on[id];
          return (
            <div key={id} className={"gn" + (lit ? " on pulse" : "")} style={{ left: `${n.x / GW * 100}%`, top: `${n.y / GH * 100}%`, "--gc": ROLE[n.c] }}>
              <div className="dot" />
              <div className="lbl"><b>{n.b}</b><span className="alt">{n.a}</span></div>
            </div>
          );
        })}
      </div>

      {rd && (
        <div className={"rc " + (rd.cls || "")} style={{ "--rcc": ROLE[rd.c] || ROLE.violet }}>
          <div className="rk"><i />{rd.k}</div>
          {(rd.lines || []).map((l, i) => (
            <div key={i} className={"rl " + (l.cls || "")}><span className="mk">{l.mk || "·"}</span><span dangerouslySetInnerHTML={{ __html: l.t }} /></div>
          ))}
          {rd.meter && (
            <React.Fragment>
              <div className={"meter " + rd.meter.cls}><i style={{ width: rd.meter.pct + "%" }} /></div>
              <div className={"mpct " + rd.meter.cls}>{rd.meter.lbl}</div>
            </React.Fragment>
          )}
        </div>
      )}

      <div className="eng-log" ref={logRef}>
        {shown.map((l, i) => (
          <div key={i} className="logline" style={{ "--lc": window.ROLE[l.role] || "#6b7280" }}>
            <span className="caret">›</span>
            <span className="logtxt">{l.t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

Object.assign(window, { EngineView });
