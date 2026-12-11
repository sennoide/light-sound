import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import * as Tone from "tone";

const NOTE_NAMES = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const C_LIGHT = 299792458;
const SHARP_SET = new Set(["C#","D#","F#","G#","A#"]);

const COLORS = [
  { name: "Red",    wavelength: 700, hex: "#E03030", bg: "rgba(224,48,48,0.12)", glow: "rgba(224,48,48,0.35)" },
  { name: "Orange", wavelength: 620, hex: "#E88020", bg: "rgba(232,128,32,0.12)", glow: "rgba(232,128,32,0.35)" },
  { name: "Yellow", wavelength: 580, hex: "#D4B800", bg: "rgba(212,184,0,0.12)", glow: "rgba(212,184,0,0.35)" },
  { name: "Green",  wavelength: 530, hex: "#28A048", bg: "rgba(40,160,72,0.12)", glow: "rgba(40,160,72,0.35)" },
  { name: "Blue",   wavelength: 470, hex: "#3068D0", bg: "rgba(48,104,208,0.12)", glow: "rgba(48,104,208,0.35)" },
  { name: "Indigo", wavelength: 420, hex: "#5030A0", bg: "rgba(80,48,160,0.12)", glow: "rgba(80,48,160,0.35)" },
  { name: "Violet", wavelength: 400, hex: "#8828A8", bg: "rgba(136,40,168,0.12)", glow: "rgba(136,40,168,0.35)" },
];

const KEY_BINDS = [
  { key: "a", label: "A" }, { key: "w", label: "W" }, { key: "s", label: "S" },
  { key: "e", label: "E" }, { key: "d", label: "D" }, { key: "f", label: "F" },
  { key: "t", label: "T" }, { key: "g", label: "G" }, { key: "y", label: "Y" },
  { key: "h", label: "H" }, { key: "u", label: "U" }, { key: "j", label: "J" },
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

function computeHarmonicSeries(fundamentalHz) {
  const found = new Set();
  const harmonics = [];
  let n = 1;
  while (found.size < 12 && n <= 200) {
    const f = fundamentalHz * n;
    const info = closestNote(f);
    const isNew = !found.has(info.noteIndex);
    if (isNew) found.add(info.noteIndex);
    harmonics.push({ n, freq: f, ...info, isNew });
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
  const fund = octaveDown(freqTHz, 40);
  const series = computeHarmonicSeries(fund);
  const newNotes = series.filter(h => h.isNew);
  const scale = newNotes.map(h => {
    const folded = foldIntoOctave(h.freq, fund);
    const info = closestNote(folded);
    const interval = 1200 * Math.log2(folded / fund);
    return { harmonic: h.n, foldedFreq: folded, interval, ...info };
  });
  scale.sort((a, b) => a.foldedFreq - b.foldedFreq);
  scale.forEach((s, i) => { s.degree = i; });
  return { fund, scale };
}

function fmt(n) {
  if (n >= 100) return n.toFixed(2);
  if (n >= 10) return n.toFixed(3);
  return n.toFixed(4);
}
function centsStr(c) { return (c >= 0 ? "+" : "") + c.toFixed(1) + "¢"; }

// Build piano key layout from scale notes
function buildLayout(scaleNotes) {
  const keys = scaleNotes.map((n, i) => ({
    ...n, idx: i, isBlack: SHARP_SET.has(n.note), bind: KEY_BINDS[i],
  }));
  const whites = keys.filter(k => !k.isBlack);
  const wW = 100 / whites.length;
  let wi = 0;
  keys.forEach(k => {
    if (!k.isBlack) { k.left = wi * wW; k.width = wW; k.wPos = wi; wi++; }
  });
  keys.forEach((k, i) => {
    if (k.isBlack) {
      const prev = keys.slice(0, i).reverse().find(x => !x.isBlack);
      if (prev) {
        k.left = prev.left + prev.width * 0.62;
        k.width = wW * 0.58;
      } else {
        k.left = -wW * 0.15;
        k.width = wW * 0.58;
      }
    }
  });
  return keys;
}

export default function LightSynth() {
  const [selColor, setSelColor] = useState(0);
  const [activeKeys, setActiveKeys] = useState(new Set());
  const [audioStarted, setAudioStarted] = useState(false);
  const [waveform, setWaveform] = useState("triangle");
  const synthRef = useRef(null);
  const activeFreqsRef = useRef(new Map());

  const allScales = useMemo(() => COLORS.map(c => computeColorScale(getFreqTHz(c.wavelength))), []);
  const currentScale = allScales[selColor].scale;
  const currentFund = allScales[selColor].fund;
  const currentColor = COLORS[selColor];
  const layout = useMemo(() => buildLayout(currentScale), [currentScale]);
  const fundNote = closestNote(currentFund);

  // Create / update synth
  useEffect(() => {
    if (synthRef.current) { synthRef.current.dispose(); }
    synthRef.current = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 12,
      options: {
        oscillator: { type: waveform },
        envelope: { attack: 0.015, decay: 0.25, sustain: 0.35, release: 0.9 },
      },
    }).toDestination();
    synthRef.current.volume.value = -8;
    return () => { synthRef.current?.dispose(); synthRef.current = null; };
  }, [waveform]);

  // Release all when color changes
  useEffect(() => {
    activeFreqsRef.current.forEach((freq) => {
      try { synthRef.current?.triggerRelease(freq); } catch(e) {}
    });
    activeFreqsRef.current.clear();
    setActiveKeys(new Set());
  }, [selColor]);

  const startAudio = useCallback(async () => {
    if (!audioStarted) { await Tone.start(); setAudioStarted(true); }
  }, [audioStarted]);

  const playNote = useCallback(async (idx) => {
    await startAudio();
    if (activeFreqsRef.current.has(idx)) return;
    const freq = currentScale[idx].foldedFreq;
    activeFreqsRef.current.set(idx, freq);
    setActiveKeys(prev => new Set([...prev, idx]));
    try { synthRef.current?.triggerAttack(freq, Tone.now()); } catch(e) {}
  }, [currentScale, startAudio]);

  const stopNote = useCallback((idx) => {
    const freq = activeFreqsRef.current.get(idx);
    if (freq !== undefined) {
      activeFreqsRef.current.delete(idx);
      setActiveKeys(prev => { const n = new Set(prev); n.delete(idx); return n; });
      try { synthRef.current?.triggerRelease(freq, Tone.now()); } catch(e) {}
    }
  }, []);

  // Keyboard events
  useEffect(() => {
    const down = (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey) return;
      const ki = KEY_BINDS.findIndex(k => k.key === e.key.toLowerCase());
      if (ki >= 0) { e.preventDefault(); playNote(ki); }
    };
    const up = (e) => {
      const ki = KEY_BINDS.findIndex(k => k.key === e.key.toLowerCase());
      if (ki >= 0) { e.preventDefault(); stopNote(ki); }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [playNote, stopNote]);

  const WAVES = ["sine", "triangle", "sawtooth", "square"];

  return (
    <div style={{
      fontFamily: "'Cormorant Garamond', Georgia, serif",
      minHeight: "100vh",
      background: "linear-gradient(175deg, #0c0a12 0%, #141020 40%, #0e0c18 100%)",
      color: "#e8e4f0", padding: "36px 20px", display: "flex", flexDirection: "column", alignItems: "center",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,600;0,700;1,400&family=JetBrains+Mono:wght@300;400;500&display=swap');
        * { box-sizing: border-box; user-select: none; }
        .color-btn {
          border: 1px solid rgba(200,190,220,0.1); border-radius: 8px; padding: 8px 14px;
          cursor: pointer; transition: all 0.3s ease; display: flex; align-items: center;
          gap: 8px; background: transparent; font-family: 'Cormorant Garamond', serif;
          font-size: 15px; font-weight: 600; color: rgba(200,190,220,0.6);
        }
        .color-btn.sel { border-color: var(--ch); background: var(--cb); color: var(--ch); box-shadow: 0 0 18px var(--cb); }
        .color-btn:hover:not(.sel) { background: rgba(200,190,220,0.04); }
        .wave-btn {
          border: 1px solid rgba(200,190,220,0.1); border-radius: 6px; padding: 6px 14px;
          cursor: pointer; background: transparent; font-family: 'JetBrains Mono', monospace;
          font-size: 11.5px; font-weight: 400; color: rgba(200,190,220,0.5); transition: all 0.25s ease;
          letter-spacing: 0.05em;
        }
        .wave-btn.sel { border-color: rgba(200,190,220,0.3); background: rgba(200,190,220,0.08); color: #e8e4f0; }
        .wave-btn:hover:not(.sel) { background: rgba(200,190,220,0.04); }
        .piano-key-white {
          position: absolute; bottom: 0; height: 100%; border-radius: 0 0 8px 8px;
          background: linear-gradient(180deg, #d8d4de 0%, #f0ecf4 10%, #f8f6fa 100%);
          border: 1px solid rgba(0,0,0,0.12); cursor: pointer;
          transition: background 0.08s ease, box-shadow 0.08s ease, transform 0.06s ease;
          display: flex; flex-direction: column; justify-content: flex-end; align-items: center;
          padding-bottom: 10px; z-index: 1;
        }
        .piano-key-white:hover { background: linear-gradient(180deg, #e0dceb 0%, #f4f0fa 100%); }
        .piano-key-white.active {
          transform: scale(0.98);
          z-index: 2;
        }
        .piano-key-black {
          position: absolute; top: 0; height: 62%; border-radius: 0 0 5px 5px;
          background: linear-gradient(180deg, #1a1824 0%, #2a2838 60%, #222030 100%);
          border: 1px solid rgba(0,0,0,0.3); cursor: pointer;
          transition: background 0.08s ease, box-shadow 0.08s ease, transform 0.06s ease;
          display: flex; flex-direction: column; justify-content: flex-end; align-items: center;
          padding-bottom: 8px; z-index: 3;
        }
        .piano-key-black:hover { background: linear-gradient(180deg, #252336 0%, #353248 60%, #2d2a40 100%); }
        .piano-key-black.active {
          transform: scale(0.96);
          z-index: 4;
        }
        .key-label {
          font-family: 'Cormorant Garamond', serif; font-weight: 700; font-size: 14px;
          line-height: 1; pointer-events: none;
        }
        .key-bind {
          font-family: 'JetBrains Mono', monospace; font-size: 10px; font-weight: 400;
          opacity: 0.45; margin-top: 3px; pointer-events: none;
        }
        .key-freq {
          font-family: 'JetBrains Mono', monospace; font-size: 8.5px; font-weight: 300;
          opacity: 0.3; margin-top: 2px; pointer-events: none;
        }
        .section-card {
          background: rgba(18,16,28,0.7); border: 1px solid rgba(200,190,220,0.08);
          border-radius: 14px; padding: 24px; backdrop-filter: blur(20px);
        }
        .info-row {
          display: flex; gap: 24px; flex-wrap: wrap; justify-content: center;
          font-family: 'JetBrains Mono', monospace; font-size: 12px; color: rgba(200,190,220,0.4);
        }
        .info-row span { white-space: nowrap; }
        .info-val { color: rgba(220,216,230,0.8); }
      `}</style>

      {/* Header */}
      <div style={{ textAlign: "center", marginBottom: 32, maxWidth: 700 }}>
        <div style={{ fontSize: 11, letterSpacing: "0.3em", textTransform: "uppercase", color: "rgba(200,190,220,0.3)", marginBottom: 12, fontWeight: 600 }}>
          Chromatic Transposition
        </div>
        <h1 style={{
          fontSize: "clamp(26px, 5vw, 40px)", fontWeight: 300, lineHeight: 1.15, margin: 0,
          background: "linear-gradient(135deg, #e8e4f0, #a898c8)",
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
        }}>Light Spectrum Synthesizer</h1>
        <p style={{ fontSize: 15, color: "rgba(200,190,220,0.4)", marginTop: 10, fontStyle: "italic", fontWeight: 300, lineHeight: 1.5 }}>
          Play the harmonic-derived chromatic scale of each color — tuned to the frequencies of light.
        </p>
      </div>

      <div style={{ width: "100%", maxWidth: 780, display: "flex", flexDirection: "column", gap: 20 }}>

        {/* Color selector */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
          {COLORS.map((c, i) => (
            <button key={c.name} className={`color-btn ${selColor === i ? "sel" : ""}`}
              style={{ "--ch": c.hex, "--cb": c.bg }}
              onClick={() => setSelColor(i)}>
              <span style={{ width: 9, height: 9, borderRadius: "50%", background: c.hex, boxShadow: selColor === i ? `0 0 8px ${c.hex}` : "none" }} />
              {c.name}
            </button>
          ))}
        </div>

        {/* Waveform + Info */}
        <div className="section-card" style={{ display: "flex", flexDirection: "column", gap: 16, alignItems: "center" }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: "rgba(200,190,220,0.3)", letterSpacing: "0.1em", textTransform: "uppercase", alignSelf: "center", marginRight: 6 }}>Wave</span>
            {WAVES.map(w => (
              <button key={w} className={`wave-btn ${waveform === w ? "sel" : ""}`} onClick={() => setWaveform(w)}>{w}</button>
            ))}
          </div>
          <div className="info-row">
            <span>Root: <span className="info-val" style={{ color: currentColor.hex }}>{fundNote.note}{fundNote.octave}</span></span>
            <span>Fundamental: <span className="info-val">{fmt(currentFund)} Hz</span></span>
            <span>Color: <span className="info-val" style={{ color: currentColor.hex }}>{currentColor.name}</span> ({currentColor.wavelength} nm)</span>
          </div>
        </div>

        {/* Piano keyboard */}
        <div className="section-card" style={{ padding: "24px 20px 20px" }}>
          {!audioStarted && (
            <div style={{
              textAlign: "center", marginBottom: 14, fontSize: 13, color: "rgba(200,190,220,0.35)",
              fontStyle: "italic", fontFamily: "'JetBrains Mono', monospace",
            }}>
              Press a key or click to start audio
            </div>
          )}

          <div style={{ position: "relative", width: "100%", height: 220, marginBottom: 16 }}>
            {/* White keys first */}
            {layout.filter(k => !k.isBlack).map(k => {
              const isActive = activeKeys.has(k.idx);
              return (
                <div key={k.idx}
                  className={`piano-key-white ${isActive ? "active" : ""}`}
                  style={{
                    left: `${k.left}%`, width: `${k.width - 0.5}%`,
                    background: isActive
                      ? `linear-gradient(180deg, ${currentColor.hex}44 0%, ${currentColor.hex}22 40%, ${currentColor.bg} 100%)`
                      : undefined,
                    boxShadow: isActive ? `0 0 24px ${currentColor.glow}, inset 0 -4px 12px ${currentColor.hex}22` : "0 2px 4px rgba(0,0,0,0.1)",
                  }}
                  onMouseDown={() => playNote(k.idx)}
                  onMouseUp={() => stopNote(k.idx)}
                  onMouseLeave={() => stopNote(k.idx)}
                  onTouchStart={(e) => { e.preventDefault(); playNote(k.idx); }}
                  onTouchEnd={(e) => { e.preventDefault(); stopNote(k.idx); }}
                >
                  <span className="key-label" style={{ color: isActive ? currentColor.hex : "#3a3848" }}>{k.note}</span>
                  <span className="key-bind" style={{ color: isActive ? currentColor.hex : "#8a8898" }}>{k.bind.label}</span>
                  <span className="key-freq">{k.foldedFreq.toFixed(1)}</span>
                </div>
              );
            })}
            {/* Black keys on top */}
            {layout.filter(k => k.isBlack).map(k => {
              const isActive = activeKeys.has(k.idx);
              return (
                <div key={k.idx}
                  className={`piano-key-black ${isActive ? "active" : ""}`}
                  style={{
                    left: `${k.left}%`, width: `${k.width}%`,
                    background: isActive
                      ? `linear-gradient(180deg, ${currentColor.hex}88 0%, ${currentColor.hex}44 60%, ${currentColor.hex}22 100%)`
                      : undefined,
                    boxShadow: isActive ? `0 0 20px ${currentColor.glow}, 0 2px 8px rgba(0,0,0,0.4)` : "0 3px 6px rgba(0,0,0,0.3)",
                  }}
                  onMouseDown={() => playNote(k.idx)}
                  onMouseUp={() => stopNote(k.idx)}
                  onMouseLeave={() => stopNote(k.idx)}
                  onTouchStart={(e) => { e.preventDefault(); playNote(k.idx); }}
                  onTouchEnd={(e) => { e.preventDefault(); stopNote(k.idx); }}
                >
                  <span className="key-label" style={{ color: isActive ? currentColor.hex : "#706e80", fontSize: 12 }}>{k.note}</span>
                  <span className="key-bind" style={{ color: isActive ? currentColor.hex : "#5a5868", fontSize: 9 }}>{k.bind.label}</span>
                </div>
              );
            })}
          </div>

          {/* Key mapping reference */}
          <div style={{ display: "flex", justifyContent: "center", gap: 4, flexWrap: "wrap" }}>
            {layout.sort((a, b) => a.idx - b.idx).map(k => (
              <div key={k.idx} style={{
                display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
                padding: "4px 6px", borderRadius: 4,
                background: activeKeys.has(k.idx) ? currentColor.bg : "rgba(200,190,220,0.03)",
                border: `1px solid ${activeKeys.has(k.idx) ? currentColor.hex + "44" : "rgba(200,190,220,0.06)"}`,
                transition: "all 0.1s ease", minWidth: 46,
              }}>
                <span style={{
                  fontFamily: "'JetBrains Mono', monospace", fontSize: 10, fontWeight: 500,
                  color: activeKeys.has(k.idx) ? currentColor.hex : "rgba(200,190,220,0.5)",
                }}>{k.bind.label}</span>
                <span style={{
                  fontFamily: "'Cormorant Garamond', serif", fontSize: 12, fontWeight: 700,
                  color: activeKeys.has(k.idx) ? currentColor.hex : "rgba(200,190,220,0.35)",
                }}>{k.note}{k.octave}</span>
                <span style={{
                  fontFamily: "'JetBrains Mono', monospace", fontSize: 8.5,
                  color: "rgba(200,190,220,0.25)",
                }}>{k.foldedFreq.toFixed(1)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Scale details table */}
        <div className="section-card">
          <h3 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 14px", color: "rgba(232,228,240,0.85)" }}>
            <span style={{ color: currentColor.hex }}>{currentColor.name}</span> Harmonic Scale at Octave −40
          </h3>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr>
                  {["Key", "Note", "Harmonic", "Frequency (Hz)", "Interval (¢)", "12-TET Freq", "Cents Dev."].map(h => (
                    <th key={h} style={{
                      fontFamily: "'Cormorant Garamond', serif", fontWeight: 600, fontSize: 11,
                      letterSpacing: "0.1em", textTransform: "uppercase", color: "rgba(200,190,220,0.45)",
                      padding: "10px 10px", borderBottom: "1px solid rgba(200,190,220,0.1)",
                      textAlign: h === "Key" || h === "Note" ? "left" : "right",
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {currentScale.map((s, i) => {
                  const isRoot = i === 0;
                  const cClass = Math.abs(s.cents) < 1 ? "rgba(200,190,220,0.4)" : s.cents >= 0 ? "#70c090" : "#d08870";
                  return (
                    <tr key={i} style={{ background: isRoot ? currentColor.bg : "transparent" }}>
                      <td style={{ padding: "8px 10px", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: "rgba(200,190,220,0.5)", borderBottom: "1px solid rgba(200,190,220,0.04)" }}>
                        {KEY_BINDS[i].label}
                      </td>
                      <td style={{ padding: "8px 10px", fontFamily: "'Cormorant Garamond', serif", fontWeight: 700, fontSize: 14, color: isRoot ? currentColor.hex : "rgba(220,216,230,0.8)", borderBottom: "1px solid rgba(200,190,220,0.04)" }}>
                        {s.note}{s.octave}
                      </td>
                      <td style={{ padding: "8px 10px", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: "rgba(200,190,220,0.5)", textAlign: "right", borderBottom: "1px solid rgba(200,190,220,0.04)" }}>
                        H{s.harmonic}
                      </td>
                      <td style={{ padding: "8px 10px", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: "rgba(220,216,230,0.8)", textAlign: "right", borderBottom: "1px solid rgba(200,190,220,0.04)" }}>
                        {fmt(s.foldedFreq)}
                      </td>
                      <td style={{ padding: "8px 10px", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: "rgba(200,190,220,0.5)", textAlign: "right", borderBottom: "1px solid rgba(200,190,220,0.04)" }}>
                        {s.interval.toFixed(1)}
                      </td>
                      <td style={{ padding: "8px 10px", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: "rgba(200,190,220,0.5)", textAlign: "right", borderBottom: "1px solid rgba(200,190,220,0.04)" }}>
                        {fmt(s.freqOfNote)}
                      </td>
                      <td style={{ padding: "8px 10px", textAlign: "right", borderBottom: "1px solid rgba(200,190,220,0.04)" }}>
                        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11.5, padding: "2px 6px", borderRadius: 3, color: cClass, background: Math.abs(s.cents) < 1 ? "transparent" : s.cents >= 0 ? "rgba(112,192,144,0.06)" : "rgba(208,136,112,0.06)" }}>
                          {centsStr(s.cents)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer note */}
        <div style={{
          padding: "14px 20px", borderRadius: 10, background: "rgba(200,190,220,0.03)",
          border: "1px solid rgba(200,190,220,0.06)", fontSize: 12.5, color: "rgba(200,190,220,0.35)",
          fontStyle: "italic", lineHeight: 1.7, textAlign: "center",
        }}>
          Each key plays the exact frequency derived from the harmonic series of the selected color's light frequency, transposed −40 octaves and folded into a single audible octave. These are <em>not</em> standard 12-TET pitches — you are hearing the natural harmonics of light.
        </div>
      </div>
    </div>
  );
}
