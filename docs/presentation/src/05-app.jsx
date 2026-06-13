// mise-app.jsx — the studio shell: device frame, transport, interactive + reel modes, tweaks.

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "accent": "#6d5cff",
  "speed": 1,
  "stage": "studio"
}/*EDITMODE-END*/;

/* ── status bar + device frame ── */
function StatusBar({ dark }) {
  const c = dark ? "#fff" : "#0b0b0d";
  return (
    <div className="statusbar">
      <span className="sb-time" style={{ color: c }}>9:41</span>
      <span className="sb-right">
        <svg width="18" height="11" viewBox="0 0 18 11"><rect x="0" y="7" width="3" height="4" rx=".6" fill={c} /><rect x="4.5" y="4.5" width="3" height="6.5" rx=".6" fill={c} /><rect x="9" y="2.2" width="3" height="8.8" rx=".6" fill={c} /><rect x="13.5" y="0" width="3" height="11" rx=".6" fill={c} /></svg>
        <svg width="16" height="11" viewBox="0 0 16 11"><path d="M8 3C10 3 11.8 3.8 13.1 5L14 4C12.4 2.4 10.3 1.4 8 1.4C5.7 1.4 3.6 2.4 2 4L2.9 5C4.2 3.8 6 3 8 3Z" fill={c} /><path d="M8 6.2C9.1 6.2 10.1 6.6 10.9 7.4L11.8 6.4C10.7 5.4 9.4 4.8 8 4.8C6.6 4.8 5.3 5.4 4.2 6.4L5.1 7.4C5.9 6.6 6.9 6.2 8 6.2Z" fill={c} /><circle cx="8" cy="9.4" r="1.3" fill={c} /></svg>
        <svg width="25" height="12" viewBox="0 0 25 12"><rect x="0.5" y="0.5" width="21" height="11" rx="3" stroke={c} strokeOpacity=".4" fill="none" /><rect x="2" y="2" width="18" height="8" rx="1.6" fill={c} /><path d="M23 4V8C23.7 7.7 24.2 7 24.2 6C24.2 5 23.7 4.3 23 4Z" fill={c} fillOpacity=".4" /></svg>
      </span>
    </div>
  );
}
function Frame({ dark, children }) {
  return (
    <div className={"device" + (dark ? " dk" : "")}>
      <div className="island" />
      <StatusBar dark={dark} />
      <div className="screen-host">{children}</div>
      <div className="home-ind" />
    </div>
  );
}

/* ── transport ── */
function Transport({ phases, curPhase, idx, total, onPhase, onPrev, onNext, onPlay, playing }) {
  return (
    <div className="transport">
      <div className="tctrls">
        <button onClick={onPrev} title="Previous (←)">‹</button>
        <button className="play" onClick={onPlay} title="Play (space)">{playing ? "❚❚" : "▶"}</button>
        <button onClick={onNext} title="Next (→)">›</button>
      </div>
      <div className="phasebar">
        {phases.map((p) => (
          <button key={p.id} className={"phasechip" + (p.id === curPhase ? " on" : "")} onClick={() => onPhase(p.start)}>
            <span className="pc-name">{p.name}</span>
            <span className="pc-steps">{p.frames.map((fi) => <i key={fi} className={"pcs" + (fi === idx ? " here" : fi < idx ? " past" : "")} />)}</span>
          </button>
        ))}
      </div>
      <div className="tcount">{String(idx + 1).padStart(2, "0")} / {total}</div>
    </div>
  );
}

/* ── app ── */
function App() {
  const { FRAMES } = window;
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const saved = (() => { try { return JSON.parse(localStorage.getItem("mise.v1") || "{}"); } catch { return {}; } })();
  const [idx, setIdx] = React.useState(Number.isInteger(saved.idx) ? Math.min(saved.idx, FRAMES.length - 1) : 0);
  const [mode, setMode] = React.useState(saved.mode === "reel" ? "reel" : "phone");
  const [playing, setPlaying] = React.useState(false);
  const f = FRAMES[idx];

  React.useEffect(() => { localStorage.setItem("mise.v1", JSON.stringify({ idx, mode })); }, [idx, mode]);

  // phases for the scrubber
  const phases = React.useMemo(() => {
    const out = [], names = { profile: "Set up", prep: "Prep", live: "Live", post: "Post", ask: "Ask" };
    FRAMES.forEach((fr, i) => {
      let p = out[out.length - 1];
      if (!p || p.id !== fr.ph) { p = { id: fr.ph, name: names[fr.ph] || fr.ph, start: i, frames: [] }; out.push(p); }
      p.frames.push(i);
    });
    return out;
  }, []);

  const advance = React.useCallback(() => {
    setIdx((i) => {
      if (FRAMES[i].screen === "ask") return 0; // replay
      return Math.min(i + 1, FRAMES.length - 1);
    });
  }, []);
  const next = () => setIdx((i) => Math.min(i + 1, FRAMES.length - 1));
  const prev = () => setIdx((i) => Math.max(i - 1, 0));

  // autoplay
  React.useEffect(() => {
    if (!playing) return;
    if (idx >= FRAMES.length - 1) { setPlaying(false); return; }
    const dur = (f.dur || 2600) / (t.speed || 1);
    const id = setTimeout(() => setIdx((i) => Math.min(i + 1, FRAMES.length - 1)), dur);
    return () => clearTimeout(id);
  }, [playing, idx, t.speed]);

  // keys
  React.useEffect(() => {
    const h = (e) => {
      if (e.target.closest && e.target.closest("input,textarea")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); setPlaying(false); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); setPlaying(false); prev(); }
      else if (e.key === " ") { e.preventDefault(); setPlaying((p) => !p); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const setMode2 = (m) => { setMode(m); setPlaying(m === "reel"); };

  // device scaling
  const fitRef = React.useRef(null), [scale, setScale] = React.useState(1);
  React.useLayoutEffect(() => {
    const fit = () => {
      const el = fitRef.current; if (!el) return;
      const aw = el.clientWidth - 8, ah = el.clientHeight - 8;
      setScale(Math.min(aw / 390, ah / 844, mode === "reel" ? 1.05 : 1.18));
    };
    fit(); window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [mode]);

  const darkScreen = false;
  const curPhase = f.ph;

  return (
    <div className={"app stage-" + t.stage} style={{ "--ac": t.accent }}>
      <header className="topbar">
        <div className="brand"><span className="brand-mark">relevnt</span><span className="brand-tag">networking co-pilot · live demo</span></div>
        <div className="modeseg">
          <button className={mode === "phone" ? "on" : ""} onClick={() => setMode2("phone")}>Interactive</button>
          <button className={mode === "reel" ? "on" : ""} onClick={() => setMode2("reel")}>Reel</button>
        </div>
        <div className="topcap"><span className="tc-ph">{f.phLabel}</span></div>
      </header>

      <main className={"stagearea " + mode}>
        <div className="stage-phone" ref={fitRef}>
          <div className="phone-box">
            <div className="phone-scale" style={{ zoom: scale }}>
              <Frame dark={darkScreen}>
                <div className="screen-anim" key={idx}>
                  <PhoneScreen f={f} onAdvance={advance} />
                </div>
              </Frame>
            </div>
          </div>
        </div>
        {mode === "reel" && (
          <div className="stage-engine">
            <EngineView f={f} idx={idx} />
          </div>
        )}
      </main>

      <Transport phases={phases} curPhase={curPhase} idx={idx} total={FRAMES.length}
        onPhase={(s) => { setPlaying(false); setIdx(s); }}
        onPrev={() => { setPlaying(false); prev(); }} onNext={() => { setPlaying(false); next(); }}
        onPlay={() => setPlaying((p) => !p)} playing={playing} />

      <TweaksPanel>
        <TweakSection label="Look" />
        <TweakColor label="Accent" value={t.accent}
          options={["#6d5cff", "#2a6fdb", "#1f8a5b", "#e0612f"]} onChange={(v) => setTweak("accent", v)} />
        <TweakRadio label="Stage" value={t.stage} options={["studio", "slate", "light"]} onChange={(v) => setTweak("stage", v)} />
        <TweakSection label="Playback" />
        <TweakSlider label="Reel speed" value={t.speed} min={0.5} max={2} step={0.25} unit="×" onChange={(v) => setTweak("speed", v)} />
      </TweaksPanel>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
