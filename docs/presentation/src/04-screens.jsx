// mise-screens.jsx — the phone screens (screen ①), mirroring web/app.html.
// Each reads a frame `f` and calls `onAdvance` when its primary action is tapped.
// Styling lives in Mise.html (.ph-* / .card / .cta …); accent via var(--ac).

/* shared bits */
function Cta({ label, onClick, tap, ghost }) {
  if (!label) return null;
  return <button className={"cta" + (tap ? " tap" : "") + (ghost ? " ghost" : "")} onClick={onClick}>{label}</button>;
}
function PhHead({ kick, title, meta, back, dark }) {
  return (
    <div className={"ph-head" + (dark ? " dark" : "")}>
      <div className="ph-head-l">
        {back && <span className="ph-back">‹</span>}
        <div>
          <div className="ph-kick">{kick}</div>
          <div className="ph-title">{title}</div>
        </div>
      </div>
      {meta && <div className="ph-meta">{meta}</div>}
    </div>
  );
}
const html = (s) => ({ dangerouslySetInnerHTML: { __html: s } });

/* 0 · Profile (You · PUT /me) */
function ProfileScreen({ f, onAdvance }) {
  const rec = f.stage !== "idle";
  const ME = window.ME;
  return (
    <div className="ph-app onboard">
      <div className="ob-wrap">
        <div className="ob-logo">relevnt</div>
        <div className="ob-sub">{rec ? "Got it — here’s your profile" : "Tell relevnt about you"}</div>

        {!rec ? (
          <div className="ob-mic"><div className="ob-mic-dot" /></div>
        ) : (
          <div className="ob-wave">{Array.from({ length: 26 }).map((_, i) => <i key={i} style={{ "--d": i }} />)}</div>
        )}

        {rec ? (
          <div className="ob-card">
            <span className="ob-quote">“I’m Megan — I’m building relevnt, an AI co-pilot for networking. I’m here to find three design partners: teams losing deals to slow follow-up.”</span>
            <div className="ob-fields">
              <div className="ob-field"><span>role</span> {ME.role}</div>
              <div className="ob-field"><span>goal</span> 3 design partners · meet deciders</div>
            </div>
          </div>
        ) : (
          <div className="ob-hint">Hold the button and talk. Two sentences is plenty — your profile feeds every prep, live cue, and follow-up.</div>
        )}
      </div>
      <div className="ph-foot-area">
        <Cta label={f.cta} onClick={onAdvance} tap={rec} />
      </div>
    </div>
  );
}

/* 1 · Prep — form / searching / disambiguation / briefing */
function PrepScreen({ f, onAdvance }) {
  const P = window.PREP;

  if (f.stage === "form") {
    return (
      <div className="ph-app">
        <PhHead kick="Prep" title="Who are you meeting?" />
        <div className="ph-body">
          <div className="field">
            <label>Name</label>
            <div className="field-in">{P.query}<span className="caretbar" /></div>
          </div>
          <div className="field">
            <label>LinkedIn or company</label>
            <div className="field-in">{P.company}</div>
          </div>
          <div className="field">
            <label>Your intent</label>
            <div className="field-in tall">{P.intent}</div>
          </div>
          <div className="chips">
            {["Networking", "Sales", "Recruiting", "Fundraising"].map((c, i) => (
              <span key={c} className={"chip" + (i === 1 ? " on" : "")}>{c}</span>
            ))}
          </div>
        </div>
        <div className="ph-foot-area"><Cta label={f.cta} onClick={onAdvance} tap /></div>
      </div>
    );
  }

  if (f.stage === "searching") {
    const steps = ["Searching Exa for the person", "Pulling cited highlights", "Scoring best match"];
    return (
      <div className="ph-app">
        <PhHead kick="‹ prep" title={P.query} back />
        <div className="ph-body center">
          <div className="prep-load">
            <div className="exa-orb"><i /><i /><i /></div>
            <div className="prep-load-t">Researching {P.query}…</div>
            <div className="prep-load-s">Exa · neural search on name + company + intent</div>
          </div>
          <div className="steps">
            {steps.map((s, i) => (
              <div key={i} className={"step" + (i === 0 ? " on" : "")}><span className="step-dot" />{s}</div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (f.stage === "disambig") {
    return (
      <div className="ph-app">
        <PhHead kick="‹ prep · 3 matches" title="Which one?" back />
        <div className="ph-body">
          <div className="seg-lbl">Exa found 3 people named “{P.query}”</div>
          {P.candidates.map((c) => (
            <div key={c.id} className={"person cand" + (c.match ? " best" : "")} onClick={c.match ? onAdvance : undefined}>
              <div className="av">{c.initials}</div>
              <div className="pn">
                <b>{c.name}</b><span>{c.sub}</span>
                {c.match && <span className="why">{c.why}</span>}
              </div>
              {c.match ? <span className="best-badge">best match</span> : <span className="cand-peek">↗</span>}
            </div>
          ))}
        </div>
        <div className="ph-foot-area">
          <Cta label={f.cta} onClick={onAdvance} tap />
          <div className="foot">you confirm the identity · relevnt never auto-guesses</div>
        </div>
      </div>
    );
  }

  /* briefing */
  return (
    <div className="ph-app">
      <PhHead kick="‹ prep · meeting in" title={P.query} back meta="⏱ 2m" />
      <div className="ph-body">
        <div className="card">
          {P.dossier.map((d, i) => (
            <div key={i} className="kv"><span className="k2">{d.k}</span><span className="v2" {...html(d.v)} /></div>
          ))}
        </div>
        <div className="card angle">
          <div className="card-h"><span>your angle</span><span className="tag blue">Briefer · Opus</span></div>
          <div className="msg">{P.angle}</div>
        </div>
        <div className="card">
          <div className="card-h"><span>checklist · your goals</span><span className="muted">{window.CHECKLIST.length}</span></div>
          {window.CHECKLIST.map((c, i) => <div key={i} className="chk"><span className="bx" />{c}</div>)}
        </div>
        <div className="src">{P.source} <span>↗</span></div>
      </div>
      <div className="ph-foot-area"><Cta label={f.cta} onClick={onAdvance} tap /></div>
    </div>
  );
}

/* 2 · Live — the copilot (direction · suggested · nudge · checklist auto-check) */
function LiveScreen({ f, onAdvance }) {
  const lines = window.TRANSCRIPT.slice(0, f.transcript || 0);
  const trRef = React.useRef(null);
  React.useEffect(() => {
    const el = trRef.current; if (el) el.scrollTop = el.scrollHeight;
  }, [f.transcript]);
  const covered = (f.chk || []).filter(Boolean).length;
  return (
    <div className="ph-app">
      <div className="live-head">
        <div className="rec-pill"><i />REC</div>
        <div className="live-name">{window.PREP.query}</div>
        <div className="live-dur">02:1{Math.min(lines.length, 9)}</div>
      </div>
      <div className="ph-body live-body">
        {f.confirm && <div className="confirm">Confirm: <b>{f.confirm}</b> &nbsp;✓</div>}

        {f.dir && (
          <div className="direction" key={f.dir.now}>
            <div className="dir-k">now talking about</div>
            <div className="dir-now">{f.dir.now}</div>
            {f.dir.from && <div className="dir-from">shifted from {f.dir.from}</div>}
          </div>
        )}

        {f.sug && (
          <div className="card sugg">
            <div className="card-h"><span>suggested</span><span className="muted">copilot</span></div>
            {f.sug.slice(0, 2).map((s, i) => <div key={i} className="sug-line">{s}</div>)}
          </div>
        )}

        {f.nudge && <div className="nudge in" key={f.nudge}><span className="nudge-ic">⏱</span><span>{f.nudge}</span></div>}

        <div className="card">
          <div className="card-h"><span>checklist</span><span className="muted">{covered}/{window.CHECKLIST.length}</span></div>
          {window.CHECKLIST.map((c, i) => {
            const ev = (f.chk || [])[i];
            return (
              <div key={i} className={"chk" + (ev ? " on" : "")}>
                <span className="bx">{ev ? "✓" : ""}</span>
                <span className="chk-txt">{c}{typeof ev === "string" ? <span className="chk-ev">{ev}</span> : null}</span>
              </div>
            );
          })}
        </div>

        <div className="card transcript" ref={trRef}>
          <div className="card-h tr-h"><span>transcript</span><span className="muted live-dot">live</span></div>
          {lines.length === 0
            ? <div className="tline dim">listening…</div>
            : lines.map((l, i) => (
                <div key={i} className={"tline" + (i === lines.length - 1 ? " in" : "")}>
                  <span className={"sp " + (l.who === "Megan" ? "me" : "")}>{l.who}:</span> {l.t}
                </div>
              ))}
        </div>
      </div>
      <div className="ph-foot-area">
        {f.cta ? <Cta label={f.cta} onClick={onAdvance} ghost /> : <div className="pip"><i />listening — in-app, nothing pushed</div>}
      </div>
    </div>
  );
}

/* 3 · Saving (stop → batch) */
function SavingScreen({ f, onAdvance }) {
  return (
    <div className="ph-app">
      <div className="ph-body center sent">
        <div className="ob-mic small"><div className="ob-mic-dot" /></div>
        <div className="sent-t">Saving…</div>
        <div className="sent-s">Uploading audio · transcribing · diarizing</div>
        <div className="card brain">
          <div className="card-h"><span>this conversation</span><span className="tag green">3 / 4 goals</span></div>
          <div className="brain-row"><span className="bk">to</span><b>the knowledgebase</b></div>
          <div className="brain-row"><span className="bk">next</span>analyze: summary · topics · people · verdict</div>
        </div>
      </div>
      <div className="pip"><i />WAV → S3 → Transcribe</div>
    </div>
  );
}

/* 4 · Wall — conversation card + Shared Truth verdict */
function WallScreen({ f, onAdvance }) {
  const V = window.VERDICT;
  const verdict = f.stage === "verdict";
  return (
    <div className="ph-app">
      <PhHead kick="Wall · shared truth" title="Tradewind" meta="just now" />
      <div className="ph-body">
        <div className="card convo">
          <div className="convo-sum">Marcus Lee · Tradewind RevOps. Follow-up is broken; open to a pilot — but spend over budget routes to their COO.</div>
          <div className="pchips">
            <span className="pchip">Marcus Lee</span><span className="pchip">COO</span>
          </div>
          <div className="tchips">
            <span className="tchip">follow-up</span><span className="tchip">RevOps</span><span className="tchip">pilot</span>
          </div>
        </div>

        {verdict && (
          <div className="verdict in">
            <div className="verdict-h"><span className="gavel">⚖</span> THE PEOPLE v. “NEXT QUARTER”</div>
            <div className="verdict-case">{V.openCase}</div>
            <div className="verdict-ev">
              {V.evidence.map((e, i) => <div key={i} className="ev-line">{e}</div>)}
            </div>
            <div className="verdict-row">
              <span className="verdict-call">{V.verdict}</span>
              <span className="verdict-conf">confidence {V.confidence.toFixed(2)}</span>
            </div>
            <div className="verdict-gotcha">“{V.gotcha}”</div>
          </div>
        )}
      </div>
      {f.cta && <div className="ph-foot-area"><Cta label={f.cta} onClick={onAdvance} tap /></div>}
    </div>
  );
}

/* 5 · Follow-up — editable draft, copy / open in email (nothing sends) */
function FollowupScreen({ f, onAdvance }) {
  const D = window.FOLLOWUP;
  return (
    <div className="ph-app">
      <PhHead kick="‹ follow-up · draft" title="Marcus Lee" back />
      <div className="ph-body">
        <div className="mailfield"><span className="ml-k">To</span><span className="ml-v">{D.to}</span></div>
        <div className="mailfield"><span className="ml-k">Subject</span><span className="ml-v">{D.subject}</span></div>
        <div className="card mailbody">
          <div className="msg" style={{ whiteSpace: "pre-line" }} {...html(D.body)} />
        </div>
        <div className="card cites">
          <div className="card-h"><span>grounded in the call</span><span className="tag green">cited</span></div>
          {D.cites.map((c, i) => <div key={i} className="cite-line">↳ {c}</div>)}
        </div>
        <div className="foot">drafted by Opus · <b>nothing sends</b> — you copy it or open your mail app</div>
      </div>
      <div className="ph-foot-area">
        <div className="approve-row">
          <button className="cta ghost sm" onClick={onAdvance}>Copy</button>
          <Cta label="Open in email" onClick={onAdvance} />
        </div>
        <Cta label={f.cta} onClick={onAdvance} ghost />
      </div>
    </div>
  );
}

/* 6 · Ask the wall — grounded RAG with source chips */
function AskScreen({ f, onAdvance }) {
  const A = window.ASK;
  return (
    <div className="ph-app">
      <PhHead kick="Wall · ask" title="Ask the knowledgebase" />
      <div className="ph-body">
        <div className="ask-q"><span className="ask-you">you</span>{A.q}</div>
        <div className="ask-a">
          <div className="ask-a-txt" {...html(A.answer)} />
          <div className="ask-src">
            {A.sources.map((s, i) => <span key={i} className="srcchip">↗ {s}</span>)}
          </div>
        </div>
        <div className="ask-footer">{A.footer}</div>
      </div>
      <div className="ph-foot-area"><Cta label={f.cta} onClick={onAdvance} ghost /></div>
    </div>
  );
}

/* router */
function PhoneScreen({ f, onAdvance }) {
  switch (f.screen) {
    case "profile": return <ProfileScreen f={f} onAdvance={onAdvance} />;
    case "prep": return <PrepScreen f={f} onAdvance={onAdvance} />;
    case "live": return <LiveScreen f={f} onAdvance={onAdvance} />;
    case "saving": return <SavingScreen f={f} onAdvance={onAdvance} />;
    case "wall": return <WallScreen f={f} onAdvance={onAdvance} />;
    case "followup": return <FollowupScreen f={f} onAdvance={onAdvance} />;
    case "ask": return <AskScreen f={f} onAdvance={onAdvance} />;
    default: return null;
  }
}

Object.assign(window, { PhoneScreen });
