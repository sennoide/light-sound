import { useState, useMemo } from "react";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const C_LIGHT = 299792458;

const COLORS = [
  { name: "Red",    wavelength: 700, hex: "#E03030", bg: "rgba(224,48,48,0.08)" },
  { name: "Orange", wavelength: 620, hex: "#E88020", bg: "rgba(232,128,32,0.08)" },
  { name: "Yellow", wavelength: 580, hex: "#D4B800", bg: "rgba(212,184,0,0.08)" },
  { name: "Green",  wavelength: 530, hex: "#28A048", bg: "rgba(40,160,72,0.08)" },
  { name: "Blue",   wavelength: 470, hex: "#3068D0", bg: "rgba(48,104,208,0.08)" },
  { name: "Indigo", wavelength: 420, hex: "#5030A0", bg: "rgba(80,48,160,0.08)" },
  { name: "Violet", wavelength: 400, hex: "#8828A8", bg: "rgba(136,40,168,0.08)" },
];

function getFreqTHz(wl) { return C_LIGHT / (wl * 1e-9) / 1e12; }
function octaveDown(fTHz, oct) { return (fTHz * 1e12) / Math.pow(2, oct); }

function closestNote(freqHz) {
  const semi = 12 * Math.log2(freqHz / 440);
  const rounded = Math.round(semi);
  const cents = (semi - rounded) * 100;
  const noteIndex = ((rounded % 12) + 12 + 9) % 12;
  const octave = 4 + Math.floor((rounded + 9) / 12);
  return { note: NOTE_NAMES[noteIndex], octave, cents, noteIndex, freqOfNote: 440 * Math.pow(2, rounded / 12) };
}

function fmt(n, d = 4) {
  if (n >= 1000) return n.toFixed(2);
  if (n >= 100) return n.toFixed(2);
  if (n >= 10) return n.toFixed(3);
  if (n >= 1) return n.toFixed(d);
  return n.toFixed(d + 1);
}
function centsStr(c) { return (c >= 0 ? "+" : "") + c.toFixed(1) + "¢"; }

function computeHarmonicSeries(fundamentalHz) {
  const found = new Set();
  const harmonics = [];
  let n = 1;
  while (found.size < 12 && n <= 200) {
    const f = fundamentalHz * n;
    const info = closestNote(f);
    const isNew = !found.has(info.noteIndex);
    if (isNew) found.add(info.noteIndex);
    harmonics.push({ n, freq: f, ...info, isNew, completesAt: found.size });
    n++;
  }
  return harmonics;
}

function foldIntoOctave(freq, fundamental) {
  let f = freq;
  const upper = fundamental * 2;
  while (f >= upper) f /= 2;
  while (f < fundamental) f *= 2;
  return f;
}

function computeColorScale(freqTHz) {
  const fund40 = octaveDown(freqTHz, 40);
  const series = computeHarmonicSeries(fund40);
  const newNotes = series.filter(h => h.isNew);
  const scale = newNotes.map(h => {
    const folded = foldIntoOctave(h.freq, fund40);
    const info = closestNote(folded);
    const interval = 1200 * Math.log2(folded / fund40);
    return { harmonic: h.n, originalFreq: h.freq, foldedFreq: folded, ratio: folded / fund40, interval, ...info };
  });
  scale.sort((a, b) => a.foldedFreq - b.foldedFreq);
  scale.forEach((s, i) => { s.degree = i + 1; });
  return { fund: fund40, scale, lastHarmonic: series[series.length - 1].n };
}

export default function LightSoundTables() {
  const [activeTab, setActiveTab] = useState(4);
  const [selectedColor, setSelectedColor] = useState(0);

  const colorsData = COLORS.map((c) => ({ ...c, freqTHz: getFreqTHz(c.wavelength) }));

  const octaveRange = [];
  for (let o = 44; o >= 36; o--) octaveRange.push(o);

  const harmonicData = useMemo(() =>
    colorsData.map((c) => { const fund = octaveDown(c.freqTHz, 44); return { fund, series: computeHarmonicSeries(fund) }; }), []);

  const scaleData = useMemo(() => colorsData.map((c) => computeColorScale(c.freqTHz)), []);

  const tabs = [
    { label: "Visible Spectrum", id: 0 },
    { label: "Octave Transpositions", id: 1 },
    { label: "12-TET Comparison", id: 2 },
    { label: "Harmonic Series", id: 3 },
    { label: "Chromatic Scale", id: 4 },
  ];

  const sc = colorsData[selectedColor];
  const hd = harmonicData[selectedColor];
  const sd = scaleData[selectedColor];

  const colorSelector = (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 28, justifyContent: "center" }}>
      {colorsData.map((c, i) => (
        <button key={c.name} className={`color-sel-btn ${selectedColor === i ? "sel" : ""}`}
          style={{ "--c-hex": c.hex, "--c-bg": c.bg }}
          onClick={() => setSelectedColor(i)}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: c.hex, flexShrink: 0, boxShadow: selectedColor === i ? `0 0 8px ${c.hex}` : "none" }} />
          {c.name}
        </button>
      ))}
    </div>
  );

  return (
    <div style={{
      fontFamily: "'Cormorant Garamond', 'Garamond', 'Georgia', serif",
      minHeight: "100vh",
      background: "linear-gradient(175deg, #0c0a12 0%, #141020 40%, #0e0c18 100%)",
      color: "#e8e4f0", padding: "40px 20px",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,600;0,700;1,300;1,400&family=JetBrains+Mono:wght@300;400;500&display=swap');
        * { box-sizing: border-box; }
        .tab-btn {
          background: transparent; border: 1px solid rgba(200,190,220,0.15);
          color: rgba(200,190,220,0.6); padding: 10px 18px;
          font-family: 'Cormorant Garamond', serif; font-size: 14.5px; font-weight: 600;
          letter-spacing: 0.05em; cursor: pointer; transition: all 0.35s ease;
        }
        .tab-btn:first-child { border-radius: 8px 0 0 8px; }
        .tab-btn:last-child { border-radius: 0 8px 8px 0; }
        .tab-btn.active { background: rgba(200,190,220,0.1); color: #e8e4f0; border-color: rgba(200,190,220,0.35); }
        .tab-btn:hover:not(.active) { background: rgba(200,190,220,0.05); color: rgba(200,190,220,0.85); }
        .data-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14px; }
        .data-table thead th {
          font-family: 'Cormorant Garamond', serif; font-weight: 600; font-size: 12.5px;
          letter-spacing: 0.12em; text-transform: uppercase; color: rgba(200,190,220,0.55);
          padding: 14px 16px; border-bottom: 1px solid rgba(200,190,220,0.12);
          text-align: left; position: sticky; top: 0; background: #12101c; z-index: 2;
        }
        .data-table thead th:not(:first-child) { text-align: right; }
        .data-table tbody td {
          padding: 11px 16px; border-bottom: 1px solid rgba(200,190,220,0.05);
          font-family: 'JetBrains Mono', monospace; font-weight: 300; font-size: 13px;
          color: rgba(220,216,230,0.9); text-align: right;
        }
        .data-table tbody td:first-child {
          text-align: left; font-family: 'Cormorant Garamond', serif;
          font-weight: 600; font-size: 15px; letter-spacing: 0.03em;
        }
        .data-table tbody tr { transition: background 0.2s ease; }
        .data-table tbody tr:hover { background: rgba(200,190,220,0.04); }
        .color-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 10px; vertical-align: middle; }
        .note-badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-family: 'Cormorant Garamond', serif; font-weight: 700; font-size: 13px; }
        .cents-pos { color: #70c090; background: rgba(112,192,144,0.08); }
        .cents-neg { color: #d08870; background: rgba(208,136,112,0.08); }
        .cents-zero { color: rgba(200,190,220,0.5); }
        .section-card { background: rgba(18,16,28,0.7); border: 1px solid rgba(200,190,220,0.08); border-radius: 14px; padding: 28px; backdrop-filter: blur(20px); }
        .scroll-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
        .scroll-wrap::-webkit-scrollbar { height: 6px; }
        .scroll-wrap::-webkit-scrollbar-track { background: rgba(200,190,220,0.03); border-radius: 3px; }
        .scroll-wrap::-webkit-scrollbar-thumb { background: rgba(200,190,220,0.12); border-radius: 3px; }
        .color-sel-btn {
          border: 1px solid rgba(200,190,220,0.1); border-radius: 8px; padding: 10px 16px;
          cursor: pointer; transition: all 0.3s ease; display: flex; align-items: center;
          gap: 10px; background: transparent; font-family: 'Cormorant Garamond', serif;
          font-size: 15px; font-weight: 600; color: rgba(200,190,220,0.6);
        }
        .color-sel-btn.sel { border-color: var(--c-hex); background: var(--c-bg); color: var(--c-hex); box-shadow: 0 0 20px var(--c-bg); }
        .color-sel-btn:hover:not(.sel) { background: rgba(200,190,220,0.04); }
        .new-row { background: rgba(200,190,220,0.04); }
        .chromatic-grid { display: grid; grid-template-columns: repeat(12, 1fr); gap: 4px; margin-top: 8px; }
        .chromatic-cell {
          text-align: center; padding: 6px 2px; border-radius: 5px; font-size: 11px;
          font-family: 'JetBrains Mono', monospace; font-weight: 400;
          border: 1px solid rgba(200,190,220,0.06); transition: all 0.3s ease;
        }
        .chromatic-cell.filled { border-color: var(--c-hex); background: var(--c-bg); }
        .chromatic-cell.filled .cn { color: var(--c-hex); font-weight: 600; font-family: 'Cormorant Garamond', serif; font-size: 13px; }
        .chromatic-cell.empty { opacity: 0.25; }
        .chromatic-cell .cn { color: rgba(200,190,220,0.3); font-family: 'Cormorant Garamond', serif; font-size: 13px; }
        .chromatic-cell .ch { font-size: 9.5px; color: rgba(200,190,220,0.4); margin-top: 2px; }
        .milestone-marker { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 6px; vertical-align: middle; }
        .scale-strip { display: flex; gap: 3px; margin-top: 14px; }
        .scale-strip-note {
          flex: 1; text-align: center; padding: 10px 4px 8px; border-radius: 6px;
          border: 1px solid rgba(200,190,220,0.06); transition: all 0.3s ease;
        }
        .scale-strip-note.root { border-color: var(--c-hex); background: var(--c-bg); }
        .bar-track { height: 4px; border-radius: 2px; background: rgba(200,190,220,0.06); margin: 6px auto 0; width: 80%; overflow: hidden; }
        .bar-fill { height: 100%; border-radius: 2px; transition: width 0.5s ease; }
      `}</style>

      <div style={{ textAlign: "center", marginBottom: 48, maxWidth: 800, margin: "0 auto 48px" }}>
        <div style={{ fontSize: 11, letterSpacing: "0.3em", textTransform: "uppercase", color: "rgba(200,190,220,0.35)", marginBottom: 16, fontWeight: 600 }}>Chromatic Transposition</div>
        <h1 style={{
          fontSize: "clamp(28px, 5vw, 44px)", fontWeight: 300, lineHeight: 1.15, margin: 0,
          background: "linear-gradient(135deg, #e8e4f0, #a898c8)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
        }}>Light Frequencies to Sound</h1>
        <p style={{ fontSize: 16, color: "rgba(200,190,220,0.45)", marginTop: 14, fontStyle: "italic", fontWeight: 300, lineHeight: 1.6, maxWidth: 620, margin: "14px auto 0" }}>
          Mapping the visible spectrum into the audible range through octave transposition, 12-TET comparison, harmonic series analysis, and harmonic-derived chromatic scales.
        </p>
      </div>

      <div style={{ display: "flex", justifyContent: "center", marginBottom: 36, flexWrap: "wrap", gap: 0 }}>
        {tabs.map((t) => (
          <button key={t.id} className={`tab-btn ${activeTab === t.id ? "active" : ""}`}
            onClick={() => setActiveTab(t.id)}>{t.label}</button>
        ))}
      </div>

      <div style={{ maxWidth: 1100, margin: "0 auto" }}>

        {/* TAB 0 */}
        {activeTab === 0 && (
          <div>
            <div className="section-card">
              <h2 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 6px", color: "rgba(232,228,240,0.9)" }}>Peak Frequencies of the Visible Spectrum</h2>
              <p style={{ fontSize: 14, color: "rgba(200,190,220,0.4)", margin: "0 0 24px", fontStyle: "italic" }}>Representative wavelengths and their corresponding electromagnetic frequencies</p>
              <div className="scroll-wrap">
                <table className="data-table"><thead><tr><th>Color</th><th>Wavelength (nm)</th><th>Frequency (THz)</th><th>Frequency (Hz)</th></tr></thead><tbody>
                  {colorsData.map((c) => (
                    <tr key={c.name}><td><span className="color-dot" style={{ background: c.hex, boxShadow: `0 0 6px ${c.hex}` }} />{c.name}</td>
                    <td>{c.wavelength}</td><td>{c.freqTHz.toFixed(3)}</td><td>{(c.freqTHz * 1e12).toExponential(6)}</td></tr>
                  ))}
                </tbody></table>
              </div>
            </div>
            <div style={{ padding: "16px 24px", borderRadius: 10, marginTop: 24, background: "rgba(200,190,220,0.03)", border: "1px solid rgba(200,190,220,0.06)", fontSize: 13, color: "rgba(200,190,220,0.4)", fontStyle: "italic", lineHeight: 1.7 }}>
              <strong style={{ color: "rgba(200,190,220,0.55)", fontStyle: "normal" }}>Note:</strong> Wavelengths are representative peaks. Frequency computed as <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>f = c / λ</span> where <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>c = 299,792,458 m/s</span>.
            </div>
          </div>
        )}

        {/* TAB 1 */}
        {activeTab === 1 && (
          <div>
            <div className="section-card">
              <h2 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 6px", color: "rgba(232,228,240,0.9)" }}>Octave Transposition: −44 to −36</h2>
              <p style={{ fontSize: 14, color: "rgba(200,190,220,0.4)", margin: "0 0 24px", fontStyle: "italic" }}>Each light frequency halved N times — bringing electromagnetic waves into the audible domain</p>
              <div className="scroll-wrap">
                <table className="data-table"><thead><tr><th>Octave</th>
                  {colorsData.map((c) => <th key={c.name}><span style={{ color: c.hex }}>{c.name}</span></th>)}
                </tr></thead><tbody>
                  {octaveRange.map((oct) => (
                    <tr key={oct}><td style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}>−{oct}</td>
                    {colorsData.map((c) => { const f = octaveDown(c.freqTHz, oct); const aud = f >= 20 && f <= 20000;
                      return <td key={c.name} style={{ color: aud ? "rgba(220,216,230,0.95)" : "rgba(200,190,220,0.35)" }}>{fmt(f)} Hz</td>;
                    })}</tr>
                  ))}
                </tbody></table>
              </div>
            </div>
            <div style={{ padding: "16px 24px", borderRadius: 10, marginTop: 24, background: "rgba(200,190,220,0.03)", border: "1px solid rgba(200,190,220,0.06)", fontSize: 13, color: "rgba(200,190,220,0.4)", fontStyle: "italic", lineHeight: 1.7 }}>
              <strong style={{ color: "rgba(200,190,220,0.55)", fontStyle: "normal" }}>Note:</strong> Dimmed values fall outside the audible range (20 Hz – 20 kHz). Division factor: <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>f / 2^n</span>.
            </div>
          </div>
        )}

        {/* TAB 2 */}
        {activeTab === 2 && (
          <div>
            <div className="section-card" style={{ marginBottom: 24 }}>
              <h2 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 6px", color: "rgba(232,228,240,0.9)" }}>12-TET Comparison & Cents Deviation</h2>
              <p style={{ fontSize: 14, color: "rgba(200,190,220,0.4)", margin: "0 0 24px", fontStyle: "italic" }}>Each transposed frequency mapped to its closest note in 12-TET (A4 = 440 Hz)</p>
              <div className="scroll-wrap">
                <table className="data-table" style={{ minWidth: 900 }}><thead><tr><th>Oct.</th>
                  {colorsData.map((c) => <th key={c.name}><span style={{ color: c.hex }}>{c.name}</span></th>)}
                </tr></thead><tbody>
                  {octaveRange.map((oct) => (
                    <tr key={oct}><td style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}>−{oct}</td>
                    {colorsData.map((c) => { const f = octaveDown(c.freqTHz, oct); const n = closestNote(f);
                      const cClass = Math.abs(n.cents) < 1 ? "cents-zero" : n.cents >= 0 ? "cents-pos" : "cents-neg";
                      return <td key={c.name} style={{ textAlign: "center" }}>
                        <span className="note-badge" style={{ background: c.bg, color: c.hex, border: `1px solid ${c.hex}33` }}>{n.note}{n.octave}</span><br />
                        <span className={`cents-val ${cClass}`} style={{ fontSize: 11.5, padding: "2px 6px", borderRadius: 3 }}>{centsStr(n.cents)}</span><br />
                        <span style={{ fontSize: 10.5, color: "rgba(200,190,220,0.3)", fontFamily: "'JetBrains Mono', monospace" }}>{fmt(f, 3)} Hz</span>
                      </td>; })}</tr>
                  ))}
                </tbody></table>
              </div>
            </div>
            <div className="section-card">
              <h3 style={{ fontSize: 17, fontWeight: 600, margin: "0 0 18px", color: "rgba(232,228,240,0.85)" }}>At a Glance: −40 Octave Mapping</h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 12 }}>
                {colorsData.map((c) => { const f = octaveDown(c.freqTHz, 40); const n = closestNote(f);
                  return <div key={c.name} style={{ background: c.bg, border: `1px solid ${c.hex}22`, borderRadius: 10, padding: "16px 14px", textAlign: "center" }}>
                    <div style={{ width: 14, height: 14, borderRadius: "50%", background: c.hex, margin: "0 auto 10px", boxShadow: `0 0 12px ${c.hex}88` }} />
                    <div style={{ fontSize: 13, fontWeight: 600, color: "rgba(200,190,220,0.5)", marginBottom: 6, letterSpacing: "0.06em" }}>{c.name}</div>
                    <div style={{ fontSize: 22, fontWeight: 700, color: c.hex }}>{n.note}{n.octave}</div>
                    <div style={{ fontSize: 12, color: "rgba(200,190,220,0.45)", fontFamily: "'JetBrains Mono', monospace", marginTop: 4 }}>{fmt(f, 2)} Hz</div>
                    <div style={{ fontSize: 11.5, marginTop: 4, color: Math.abs(n.cents) < 1 ? "rgba(200,190,220,0.4)" : n.cents >= 0 ? "#70c090" : "#d08870" }}>{centsStr(n.cents)}</div>
                  </div>; })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3 */}
        {activeTab === 3 && (
          <div>
            {colorSelector}
            <div className="section-card" style={{ marginBottom: 20 }}>
              <h2 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 4px", color: "rgba(232,228,240,0.9)" }}>
                Harmonic Series from <span style={{ color: sc.hex }}>{sc.name}</span> at Octave −44</h2>
              <p style={{ fontSize: 14, color: "rgba(200,190,220,0.4)", margin: "0 0 6px", fontStyle: "italic" }}>
                Fundamental: <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: "rgba(220,216,230,0.7)" }}>{fmt(hd.fund, 4)} Hz</span>
                {" "}— completed chromatic scale at harmonic <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: sc.hex }}>{hd.series[hd.series.length - 1].n}</span></p>
              <div style={{ marginTop: 18, marginBottom: 6 }}>
                <div style={{ fontSize: 11, letterSpacing: "0.15em", textTransform: "uppercase", color: "rgba(200,190,220,0.35)", marginBottom: 8, fontWeight: 600 }}>Chromatic Coverage</div>
                <div className="chromatic-grid" style={{ "--c-hex": sc.hex, "--c-bg": sc.bg }}>
                  {NOTE_NAMES.map((name, idx) => { const match = hd.series.find(h => h.isNew && h.noteIndex === idx);
                    return <div key={name} className={`chromatic-cell ${match ? "filled" : "empty"}`}><div className="cn">{name}</div>{match && <div className="ch">H{match.n}</div>}</div>; })}
                </div>
              </div>
            </div>
            <div className="section-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 18, flexWrap: "wrap", gap: 8 }}>
                <h3 style={{ fontSize: 17, fontWeight: 600, margin: 0, color: "rgba(232,228,240,0.85)" }}>Full Harmonic Series</h3>
                <span style={{ fontSize: 12, color: "rgba(200,190,220,0.35)", fontStyle: "italic" }}>Highlighted rows = new chromatic note</span>
              </div>
              <div className="scroll-wrap" style={{ maxHeight: 600, overflowY: "auto" }}>
                <table className="data-table"><thead><tr>
                  <th>Harmonic</th><th>Frequency (Hz)</th><th style={{ textAlign: "center" }}>Nearest Note</th>
                  <th>Note Freq (Hz)</th><th>Cents Dev.</th><th style={{ textAlign: "center" }}>Chromatic #</th>
                </tr></thead><tbody>
                  {hd.series.map((h) => { const cClass = Math.abs(h.cents) < 1 ? "cents-zero" : h.cents >= 0 ? "cents-pos" : "cents-neg";
                    return <tr key={h.n} className={h.isNew ? "new-row" : ""}>
                      <td>{h.isNew && <span className="milestone-marker" style={{ background: sc.hex, boxShadow: `0 0 6px ${sc.hex}` }} />}
                        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 14 }}>{h.n}</span></td>
                      <td>{fmt(h.freq, 3)}</td>
                      <td style={{ textAlign: "center" }}><span className="note-badge" style={{
                        background: h.isNew ? sc.bg : "rgba(200,190,220,0.04)", color: h.isNew ? sc.hex : "rgba(200,190,220,0.6)",
                        border: `1px solid ${h.isNew ? sc.hex + "44" : "rgba(200,190,220,0.08)"}` }}>{h.note}{h.octave}</span></td>
                      <td>{fmt(h.freqOfNote, 3)}</td>
                      <td><span className={`cents-val ${cClass}`} style={{ fontSize: 12, padding: "2px 6px", borderRadius: 3 }}>{centsStr(h.cents)}</span></td>
                      <td style={{ textAlign: "center", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: h.completesAt === 12 && h.isNew ? sc.hex : "rgba(200,190,220,0.35)" }}>
                        {h.isNew ? `${h.completesAt}/12` : ""}</td>
                    </tr>; })}
                </tbody></table>
              </div>
            </div>
            <div className="section-card" style={{ marginTop: 24 }}>
              <h3 style={{ fontSize: 17, fontWeight: 600, margin: "0 0 18px", color: "rgba(232,228,240,0.85)" }}>Chromatic Completion Summary (All Colors)</h3>
              <p style={{ fontSize: 13, color: "rgba(200,190,220,0.4)", margin: "-10px 0 20px", fontStyle: "italic" }}>Which harmonic completes the full 12-note chromatic scale for each color</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 12 }}>
                {colorsData.map((c, i) => { const d = harmonicData[i]; const last = d.series[d.series.length - 1]; const fundNote = closestNote(d.fund);
                  return <div key={c.name} style={{
                    background: c.bg, border: `1px solid ${c.hex}22`, borderRadius: 10, padding: "16px 14px", textAlign: "center",
                    cursor: "pointer", transition: "all 0.3s ease", boxShadow: selectedColor === i ? `0 0 24px ${c.hex}22` : "none",
                    transform: selectedColor === i ? "scale(1.03)" : "scale(1)",
                  }} onClick={() => setSelectedColor(i)}>
                    <div style={{ width: 14, height: 14, borderRadius: "50%", background: c.hex, margin: "0 auto 10px", boxShadow: `0 0 12px ${c.hex}88` }} />
                    <div style={{ fontSize: 13, fontWeight: 600, color: "rgba(200,190,220,0.5)", marginBottom: 4, letterSpacing: "0.06em" }}>{c.name}</div>
                    <div style={{ fontSize: 12, fontFamily: "'JetBrains Mono', monospace", color: "rgba(200,190,220,0.4)", marginBottom: 8 }}>{fundNote.note}{fundNote.octave} · {fmt(d.fund, 2)} Hz</div>
                    <div style={{ fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: "rgba(200,190,220,0.3)", marginBottom: 4 }}>Completes at</div>
                    <div style={{ fontSize: 26, fontWeight: 700, color: c.hex }}>H{last.n}</div>
                    <div style={{ fontSize: 11, color: "rgba(200,190,220,0.35)", fontFamily: "'JetBrains Mono', monospace", marginTop: 2 }}>{fmt(last.freq, 2)} Hz</div>
                  </div>; })}
              </div>
            </div>
            <div style={{ padding: "16px 24px", borderRadius: 10, marginTop: 24, background: "rgba(200,190,220,0.03)", border: "1px solid rgba(200,190,220,0.06)", fontSize: 13, color: "rgba(200,190,220,0.4)", fontStyle: "italic", lineHeight: 1.7 }}>
              <strong style={{ color: "rgba(200,190,220,0.55)", fontStyle: "normal" }}>About the harmonic series:</strong>{" "}
              Starting from each color's fundamental at octave −44, successive integer multiples (<span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>n × f₁</span>) generate the natural overtone series. The series continues until all 12 pitch classes appear. Highlighted rows mark first occurrences.
            </div>
          </div>
        )}

        {/* TAB 4: Chromatic Scale */}
        {activeTab === 4 && (
          <div>
            {colorSelector}

            <div className="section-card" style={{ marginBottom: 20 }}>
              <h2 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 4px", color: "rgba(232,228,240,0.9)" }}>
                Harmonic Chromatic Scale — <span style={{ color: sc.hex }}>{sc.name}</span></h2>
              <p style={{ fontSize: 14, color: "rgba(200,190,220,0.4)", margin: "0 0 4px", fontStyle: "italic" }}>
                12 pitches derived from the harmonic series at octave −40, folded into a single octave</p>
              <p style={{ fontSize: 13, color: "rgba(200,190,220,0.35)", margin: 0, fontFamily: "'JetBrains Mono', monospace" }}>
                Octave range: {closestNote(sd.fund).note}{closestNote(sd.fund).octave} = {fmt(sd.fund, 4)} Hz &nbsp;→&nbsp; {fmt(sd.fund * 2, 4)} Hz</p>

              <div className="scale-strip" style={{ "--c-hex": sc.hex, "--c-bg": sc.bg }}>
                {sd.scale.map((s, i) => (
                  <div key={i} className={`scale-strip-note ${i === 0 ? "root" : ""}`}>
                    <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 13, fontWeight: 700, color: i === 0 ? sc.hex : "rgba(200,190,220,0.65)" }}>{s.note}</div>
                    <div style={{ fontSize: 9.5, fontFamily: "'JetBrains Mono', monospace", color: "rgba(200,190,220,0.3)", marginTop: 2 }}>H{s.harmonic}</div>
                    <div className="bar-track"><div className="bar-fill" style={{ width: `${(s.interval / 1200) * 100}%`, background: `linear-gradient(90deg, ${sc.hex}66, ${sc.hex})` }} /></div>
                  </div>
                ))}
              </div>
            </div>

            <div className="section-card" style={{ marginBottom: 20 }}>
              <h3 style={{ fontSize: 17, fontWeight: 600, margin: "0 0 18px", color: "rgba(232,228,240,0.85)" }}>Scale Frequencies (Single Octave)</h3>
              <div className="scroll-wrap">
                <table className="data-table"><thead><tr>
                  <th>Degree</th><th style={{ textAlign: "center" }}>Note</th><th>Source Harmonic</th>
                  <th>Folded Freq (Hz)</th><th>Ratio to Root</th><th>Interval (¢)</th>
                  <th>12-TET Freq (Hz)</th><th>Cents Dev.</th>
                </tr></thead><tbody>
                  {sd.scale.map((s) => { const cClass = Math.abs(s.cents) < 1 ? "cents-zero" : s.cents >= 0 ? "cents-pos" : "cents-neg"; const isRoot = s.degree === 1;
                    return <tr key={s.degree} style={isRoot ? { background: sc.bg } : {}}>
                      <td>{isRoot && <span className="milestone-marker" style={{ background: sc.hex, boxShadow: `0 0 6px ${sc.hex}` }} />}
                        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 14 }}>{s.degree}</span></td>
                      <td style={{ textAlign: "center" }}><span className="note-badge" style={{
                        background: isRoot ? sc.bg : "rgba(200,190,220,0.04)", color: isRoot ? sc.hex : "rgba(200,190,220,0.7)",
                        border: `1px solid ${isRoot ? sc.hex + "44" : "rgba(200,190,220,0.08)"}`, fontSize: 14 }}>{s.note}{s.octave}</span></td>
                      <td style={{ fontFamily: "'JetBrains Mono', monospace" }}>H{s.harmonic}</td>
                      <td>{fmt(s.foldedFreq, 4)}</td>
                      <td>{s.ratio.toFixed(5)}</td>
                      <td>{s.interval.toFixed(1)}</td>
                      <td>{fmt(s.freqOfNote, 4)}</td>
                      <td><span className={`cents-val ${cClass}`} style={{ fontSize: 12, padding: "2px 6px", borderRadius: 3 }}>{centsStr(s.cents)}</span></td>
                    </tr>; })}
                </tbody></table>
              </div>
            </div>

            <div className="section-card" style={{ marginBottom: 20 }}>
              <h3 style={{ fontSize: 17, fontWeight: 600, margin: "0 0 6px", color: "rgba(232,228,240,0.85)" }}>All Seven Scales Compared</h3>
              <p style={{ fontSize: 13, color: "rgba(200,190,220,0.4)", margin: "0 0 18px", fontStyle: "italic" }}>
                Each color's 12-tone chromatic scale at octave −40 — frequencies folded into a single octave</p>
              <div className="scroll-wrap">
                <table className="data-table" style={{ minWidth: 950 }}><thead><tr><th>Deg.</th>
                  {colorsData.map((c) => <th key={c.name}><span style={{ color: c.hex }}>{c.name}</span></th>)}
                </tr></thead><tbody>
                  {Array.from({ length: 12 }, (_, i) => (
                    <tr key={i} style={i === 0 ? { background: "rgba(200,190,220,0.03)" } : {}}>
                      <td style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}>{i + 1}</td>
                      {colorsData.map((c, ci) => { const s = scaleData[ci].scale[i];
                        return <td key={c.name} style={{ textAlign: "center", lineHeight: 1.6 }}>
                          <span style={{ fontFamily: "'Cormorant Garamond', serif", fontWeight: 700, fontSize: 13, color: i === 0 ? c.hex : "rgba(200,190,220,0.65)" }}>{s.note}{s.octave}</span><br />
                          <span style={{ fontSize: 11.5, color: "rgba(200,190,220,0.5)" }}>{fmt(s.foldedFreq, 3)}</span><br />
                          <span style={{ fontSize: 10, padding: "1px 4px", borderRadius: 2,
                            color: Math.abs(s.cents) < 1 ? "rgba(200,190,220,0.3)" : s.cents >= 0 ? "#70c090" : "#d08870",
                            background: Math.abs(s.cents) < 1 ? "transparent" : s.cents >= 0 ? "rgba(112,192,144,0.06)" : "rgba(208,136,112,0.06)" }}>{centsStr(s.cents)}</span>
                        </td>; })}
                    </tr>
                  ))}
                </tbody></table>
              </div>
            </div>

            <div style={{ padding: "16px 24px", borderRadius: 10, background: "rgba(200,190,220,0.03)", border: "1px solid rgba(200,190,220,0.06)", fontSize: 13, color: "rgba(200,190,220,0.4)", fontStyle: "italic", lineHeight: 1.7 }}>
              <strong style={{ color: "rgba(200,190,220,0.55)", fontStyle: "normal" }}>About this scale:</strong>{" "}
              Each color's harmonic series (from the −40 octave fundamental) is scanned until all 12 pitch classes appear. Each harmonic frequency is then octave-reduced — repeatedly halved or doubled — until it falls within the single octave from the fundamental to its octave above. The result is a just-intonation-like chromatic scale unique to each color, with ratios and intervals derived purely from the natural harmonic series. The "Cents Dev." column shows how each pitch deviates from the nearest 12-TET note.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
