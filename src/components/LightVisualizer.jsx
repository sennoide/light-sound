import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import * as Tone from "tone";
import * as THREE from "three";

const NOTE_NAMES = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const C_LIGHT = 299792458;
const FREQ_BINS = 12;
const TIME_SLICES = 90;
const GRID_W = 16;
const GRID_D = 24;
const MAX_H = 5;
const ATTACK_SPEED = 0.18;
const DECAY_SPEED = 0.045;

const COLORS = [
  { name: "Red",    wl: 700, hex: "#E03030", r: 0.88, g: 0.19, b: 0.19 },
  { name: "Orange", wl: 620, hex: "#E88020", r: 0.91, g: 0.50, b: 0.13 },
  { name: "Yellow", wl: 580, hex: "#D4B800", r: 0.83, g: 0.72, b: 0.0 },
  { name: "Green",  wl: 530, hex: "#28A048", r: 0.16, g: 0.63, b: 0.28 },
  { name: "Blue",   wl: 470, hex: "#3068D0", r: 0.19, g: 0.41, b: 0.82 },
  { name: "Indigo", wl: 420, hex: "#5030A0", r: 0.31, g: 0.19, b: 0.63 },
  { name: "Violet", wl: 400, hex: "#8828A8", r: 0.53, g: 0.16, b: 0.66 },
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
  const noteIndex = ((rounded % 12) + 12 + 9) % 12;
  const octave = 4 + Math.floor((rounded + 9) / 12);
  const cents = (semi - rounded) * 100;
  return { note: NOTE_NAMES[noteIndex], octave, cents, noteIndex, freqOfNote: 440 * Math.pow(2, rounded / 12) };
}
function foldIntoOctave(freq, fund) {
  let f = freq; const upper = fund * 2;
  while (f >= upper) f /= 2;
  while (f < fund) f *= 2;
  return f;
}
function computeScale(wl) {
  const fTHz = getFreqTHz(wl);
  const fund = octaveDown(fTHz, 40);
  const found = new Set(); const harmonics = []; let n = 1;
  while (found.size < 12 && n <= 200) {
    const f = fund * n; const info = closestNote(f);
    const isNew = !found.has(info.noteIndex);
    if (isNew) { found.add(info.noteIndex); harmonics.push({ n, freq: f, ...info }); }
    n++;
  }
  const scale = harmonics.map(h => {
    const folded = foldIntoOctave(h.freq, fund);
    const info = closestNote(folded);
    return { harmonic: h.n, foldedFreq: folded, ...info };
  });
  scale.sort((a, b) => a.foldedFreq - b.foldedFreq);
  return { fund, scale };
}

export default function LightVisualizer() {
  const [selColor, setSelColor] = useState(0);
  const [audioStarted, setAudioStarted] = useState(false);
  const [activeKeys, setActiveKeys] = useState(new Set());
  const [waveform, setWaveform] = useState("triangle");
  const [viewLabel, setViewLabel] = useState("");

  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const threeRef = useRef({});
  const synthRef = useRef(null);
  const selColorRef = useRef(0);
  const noteTargets = useRef(new Float32Array(FREQ_BINS));
  const noteAmps = useRef(new Float32Array(FREQ_BINS));
  const ampHistory = useRef([]);
  const activeFreqsRef = useRef(new Map());
  const orbitRef = useRef({ theta: 0.55, phi: 0.38, radius: 30, dragging: false, px: 0, py: 0 });
  const animRef = useRef(null);
  const clockRef = useRef(0);

  const allScales = useMemo(() => COLORS.map(c => computeScale(c.wl)), []);
  const currentScale = allScales[selColor].scale;
  const currentFund = allScales[selColor].fund;
  const currentColor = COLORS[selColor];
  const fundNote = closestNote(currentFund);

  useEffect(() => { selColorRef.current = selColor; }, [selColor]);

  // Init amplitude history
  useEffect(() => {
    const h = [];
    for (let t = 0; t < TIME_SLICES; t++) h.push(new Float32Array(FREQ_BINS));
    ampHistory.current = h;
  }, []);

  // Three.js setup
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x0c0a12, 1);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0c0a12, 0.018);

    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);

    // Lights
    const ambient = new THREE.AmbientLight(0x404060, 0.5);
    scene.add(ambient);
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.7);
    dirLight.position.set(5, 12, 8);
    scene.add(dirLight);
    const pointLight = new THREE.PointLight(0xffffff, 0.4, 40);
    pointLight.position.set(0, 6, -GRID_D * 0.45);
    scene.add(pointLight);

    // Terrain geometry
    const cols = FREQ_BINS - 1;
    const rows = TIME_SLICES - 1;
    const geo = new THREE.PlaneGeometry(GRID_W, GRID_D, cols, rows);
    geo.rotateX(-Math.PI / 2);

    // Add vertex colors
    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshPhongMaterial({
      vertexColors: true,
      shininess: 60,
      specular: new THREE.Color(0x333344),
      side: THREE.DoubleSide,
      flatShading: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0, 0);
    scene.add(mesh);

    // Wireframe overlay
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      transparent: true,
      opacity: 0.035,
    });
    const wireMesh = new THREE.Mesh(geo, wireMat);
    mesh.add(wireMesh);

    // Ground grid
    const gridHelper = new THREE.GridHelper(40, 40, 0x1a1830, 0x14122a);
    gridHelper.position.y = -0.1;
    scene.add(gridHelper);

    // Edge glow line at the "now" edge
    const edgeGeo = new THREE.BufferGeometry();
    const edgeVerts = new Float32Array(FREQ_BINS * 3);
    edgeGeo.setAttribute("position", new THREE.BufferAttribute(edgeVerts, 3));
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
    const edgeLine = new THREE.Line(edgeGeo, edgeMat);
    scene.add(edgeLine);

    // Axis labels using sprites
    function makeLabel(text, pos, size = 0.5) {
      const cvs = document.createElement("canvas");
      cvs.width = 256; cvs.height = 64;
      const ctx = cvs.getContext("2d");
      ctx.font = "bold 28px monospace";
      ctx.fillStyle = "rgba(200,190,220,0.5)";
      ctx.textAlign = "center";
      ctx.fillText(text, 128, 40);
      const tex = new THREE.CanvasTexture(cvs);
      const spMat = new THREE.SpriteMaterial({ map: tex, transparent: true });
      const sp = new THREE.Sprite(spMat);
      sp.position.copy(pos);
      sp.scale.set(size * 4, size, 1);
      scene.add(sp);
      return sp;
    }

    makeLabel("← FREQUENCY →", new THREE.Vector3(0, -0.3, GRID_D / 2 + 1.8), 0.5);
    makeLabel("TIME →", new THREE.Vector3(-GRID_W / 2 - 2.2, -0.3, 0), 0.45);
    makeLabel("↑ AMP", new THREE.Vector3(-GRID_W / 2 - 2.2, 2, GRID_D / 2 + 0.5), 0.4);

    threeRef.current = { renderer, scene, camera, mesh, geo, colors, pointLight, edgeLine, edgeVerts, edgeMat };

    // Resize
    function resize() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    // Animation
    let lastTime = performance.now();

    function animate(now) {
      animRef.current = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      clockRef.current += dt;

      // Update smooth amplitudes
      for (let i = 0; i < FREQ_BINS; i++) {
        const target = noteTargets.current[i];
        const current = noteAmps.current[i];
        if (target > current) {
          noteAmps.current[i] += (target - current) * ATTACK_SPEED;
        } else {
          noteAmps.current[i] += (target - current) * DECAY_SPEED;
        }
        if (noteAmps.current[i] < 0.001) noteAmps.current[i] = 0;
      }

      // Scroll history
      const hist = ampHistory.current;
      for (let t = TIME_SLICES - 1; t > 0; t--) {
        hist[t].set(hist[t - 1]);
      }
      hist[0].set(noteAmps.current);

      // Update vertices
      const positions = geo.attributes.position.array;
      const colorsArr = geo.attributes.color.array;
      const ci = selColorRef.current;
      const cr = COLORS[ci].r, cg = COLORS[ci].g, cb = COLORS[ci].b;

      for (let t = 0; t <= rows; t++) {
        const timeFade = 1.0 - (t / rows) * 0.7;
        for (let f = 0; f <= cols; f++) {
          const vi = t * (cols + 1) + f;
          const amp = hist[t][f] || 0;

          // Y position (height)
          positions[vi * 3 + 1] = amp * MAX_H;

          // Color: base color * amplitude * time fade
          const intensity = amp * timeFade;
          const ambient = 0.03 * timeFade;
          colorsArr[vi * 3] = cr * intensity + ambient;
          colorsArr[vi * 3 + 1] = cg * intensity + ambient;
          colorsArr[vi * 3 + 2] = cb * intensity + ambient * 1.4;
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      geo.computeVertexNormals();

      // Update edge glow line
      const ev = edgeLine.geometry.attributes.position.array;
      for (let f = 0; f < FREQ_BINS; f++) {
        const vi = 0 * (cols + 1) + Math.min(f, cols);
        ev[f * 3] = positions[vi * 3];
        ev[f * 3 + 1] = positions[vi * 3 + 1] + 0.05;
        ev[f * 3 + 2] = positions[vi * 3 + 2];
      }
      edgeLine.geometry.attributes.position.needsUpdate = true;
      edgeMat.color.setRGB(cr, cg, cb);

      // Point light follows activity
      const maxAmpIdx = noteAmps.current.indexOf(Math.max(...noteAmps.current));
      const targetX = (maxAmpIdx / (FREQ_BINS - 1) - 0.5) * GRID_W;
      pointLight.position.x += (targetX - pointLight.position.x) * 0.1;
      pointLight.color.setRGB(cr * 0.6 + 0.4, cg * 0.6 + 0.4, cb * 0.6 + 0.4);

      // Camera orbit
      const orb = orbitRef.current;
      camera.position.set(
        orb.radius * Math.sin(orb.phi) * Math.sin(orb.theta),
        orb.radius * Math.cos(orb.phi),
        orb.radius * Math.sin(orb.phi) * Math.cos(orb.theta)
      );
      camera.lookAt(0, MAX_H * 0.2, -2);

      renderer.render(scene, camera);
    }
    animRef.current = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animRef.current);
      ro.disconnect();
      renderer.dispose();
      geo.dispose();
      mat.dispose();
      wireMat.dispose();
    };
  }, []);

  // Orbit mouse/touch controls
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onDown = (x, y) => { orbitRef.current.dragging = true; orbitRef.current.px = x; orbitRef.current.py = y; };
    const onMove = (x, y) => {
      if (!orbitRef.current.dragging) return;
      const orb = orbitRef.current;
      orb.theta -= (x - orb.px) * 0.006;
      orb.phi = Math.max(0.15, Math.min(Math.PI * 0.48, orb.phi - (y - orb.py) * 0.006));
      orb.px = x; orb.py = y;
    };
    const onUp = () => { orbitRef.current.dragging = false; };

    const md = (e) => onDown(e.clientX, e.clientY);
    const mm = (e) => onMove(e.clientX, e.clientY);
    const mu = () => onUp();
    const wh = (e) => { e.preventDefault(); orbitRef.current.radius = Math.max(12, Math.min(55, orbitRef.current.radius + e.deltaY * 0.03)); };
    const ts = (e) => { if (e.touches.length === 1) { e.preventDefault(); onDown(e.touches[0].clientX, e.touches[0].clientY); } };
    const tm = (e) => { if (e.touches.length === 1) { e.preventDefault(); onMove(e.touches[0].clientX, e.touches[0].clientY); } };
    const te = () => onUp();

    canvas.addEventListener("mousedown", md);
    window.addEventListener("mousemove", mm);
    window.addEventListener("mouseup", mu);
    canvas.addEventListener("wheel", wh, { passive: false });
    canvas.addEventListener("touchstart", ts, { passive: false });
    canvas.addEventListener("touchmove", tm, { passive: false });
    canvas.addEventListener("touchend", te);

    return () => {
      canvas.removeEventListener("mousedown", md);
      window.removeEventListener("mousemove", mm);
      window.removeEventListener("mouseup", mu);
      canvas.removeEventListener("wheel", wh);
      canvas.removeEventListener("touchstart", ts);
      canvas.removeEventListener("touchmove", tm);
      canvas.removeEventListener("touchend", te);
    };
  }, []);

  // Preset views
  const setView = useCallback((name) => {
    const orb = orbitRef.current;
    setViewLabel(name);
    if (name === "Spectrogram") { orb.theta = 0; orb.phi = 0.16; orb.radius = 28; }
    else if (name === "Waterfall") { orb.theta = 0.55; orb.phi = 0.38; orb.radius = 30; }
    else if (name === "Side") { orb.theta = Math.PI / 2; orb.phi = 0.35; orb.radius = 30; }
    else if (name === "Front") { orb.theta = 0; orb.phi = 0.3; orb.radius = 18; }
    setTimeout(() => setViewLabel(""), 1500);
  }, []);

  // Synth
  useEffect(() => {
    if (synthRef.current) synthRef.current.dispose();
    synthRef.current = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 12,
      options: { oscillator: { type: waveform }, envelope: { attack: 0.015, decay: 0.25, sustain: 0.35, release: 0.9 } },
    }).toDestination();
    synthRef.current.volume.value = -8;
    return () => { synthRef.current?.dispose(); synthRef.current = null; };
  }, [waveform]);

  // Reset on color change
  useEffect(() => {
    activeFreqsRef.current.forEach((freq) => { try { synthRef.current?.triggerRelease(freq); } catch(e) {} });
    activeFreqsRef.current.clear();
    noteTargets.current.fill(0);
    setActiveKeys(new Set());
  }, [selColor]);

  const startAudio = useCallback(async () => {
    if (!audioStarted) { await Tone.start(); setAudioStarted(true); }
  }, [audioStarted]);

  const playNote = useCallback(async (idx) => {
    await startAudio();
    if (activeFreqsRef.current.has(idx)) return;
    const freq = allScales[selColorRef.current].scale[idx].foldedFreq;
    activeFreqsRef.current.set(idx, freq);
    noteTargets.current[idx] = 1.0;
    setActiveKeys(prev => new Set([...prev, idx]));
    try { synthRef.current?.triggerAttack(freq, Tone.now()); } catch(e) {}
  }, [startAudio, allScales]);

  const stopNote = useCallback((idx) => {
    const freq = activeFreqsRef.current.get(idx);
    if (freq !== undefined) {
      activeFreqsRef.current.delete(idx);
      noteTargets.current[idx] = 0;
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
  const VIEWS = ["Waterfall", "Spectrogram", "Side", "Front"];

  return (
    <div style={{
      fontFamily: "'Cormorant Garamond', Georgia, serif",
      height: "100vh", width: "100%",
      background: "#0c0a12", color: "#e8e4f0",
      display: "flex", flexDirection: "column", overflow: "hidden",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@300;400;600;700&family=JetBrains+Mono:wght@300;400;500&display=swap');
        * { box-sizing: border-box; user-select: none; margin: 0; padding: 0; }
        .cbtn {
          border: 1px solid rgba(200,190,220,0.1); border-radius: 6px; padding: 6px 12px;
          cursor: pointer; transition: all 0.25s; display: flex; align-items: center;
          gap: 7px; background: transparent; font-family: 'Cormorant Garamond', serif;
          font-size: 14px; font-weight: 600; color: rgba(200,190,220,0.55);
        }
        .cbtn.sel { border-color: var(--ch); background: var(--cb); color: var(--ch); box-shadow: 0 0 14px var(--cb); }
        .cbtn:hover:not(.sel) { background: rgba(200,190,220,0.04); }
        .sbtn {
          border: 1px solid rgba(200,190,220,0.08); border-radius: 5px; padding: 4px 10px;
          cursor: pointer; background: transparent; font-family: 'JetBrains Mono', monospace;
          font-size: 10.5px; color: rgba(200,190,220,0.4); transition: all 0.2s;
        }
        .sbtn.sel { border-color: rgba(200,190,220,0.25); background: rgba(200,190,220,0.07); color: #e8e4f0; }
        .sbtn:hover:not(.sel) { background: rgba(200,190,220,0.03); color: rgba(200,190,220,0.6); }
        .keybtn {
          display: flex; flex-direction: column; align-items: center; gap: 1px;
          padding: 5px 4px; border-radius: 4px; min-width: 40px;
          background: rgba(200,190,220,0.02); border: 1px solid rgba(200,190,220,0.05);
          cursor: pointer; transition: all 0.08s;
          font-family: 'JetBrains Mono', monospace;
        }
        .keybtn.active { border-color: var(--ch); background: var(--cb); }
      `}</style>

      {/* Top controls */}
      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 10, flexShrink: 0, zIndex: 10 }}>
        {/* Title bar */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div>
            <span style={{ fontSize: 10, letterSpacing: "0.25em", textTransform: "uppercase", color: "rgba(200,190,220,0.25)", fontWeight: 600 }}>Chromatic Transposition</span>
            <h1 style={{ fontSize: 22, fontWeight: 300, margin: 0, color: "rgba(232,228,240,0.9)", lineHeight: 1.2 }}>
              Light Spectrum <span style={{ fontWeight: 600 }}>Visualizer</span>
            </h1>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 10, color: "rgba(200,190,220,0.3)", letterSpacing: "0.08em", fontFamily: "'JetBrains Mono', monospace" }}>
              Root: <span style={{ color: currentColor.hex }}>{fundNote.note}{fundNote.octave}</span> · {currentFund.toFixed(2)} Hz
            </span>
          </div>
        </div>

        {/* Color + Wave + View controls */}
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          {/* Colors */}
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {COLORS.map((c, i) => (
              <button key={c.name} className={`cbtn ${selColor === i ? "sel" : ""}`}
                style={{ "--ch": c.hex, "--cb": `rgba(${c.r*255},${c.g*255},${c.b*255},0.12)` }}
                onClick={() => setSelColor(i)}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: c.hex }} />{c.name}
              </button>
            ))}
          </div>

          <div style={{ width: 1, height: 24, background: "rgba(200,190,220,0.08)" }} />

          {/* Waveforms */}
          <div style={{ display: "flex", gap: 3 }}>
            {WAVES.map(w => (
              <button key={w} className={`sbtn ${waveform === w ? "sel" : ""}`} onClick={() => setWaveform(w)}>{w}</button>
            ))}
          </div>

          <div style={{ width: 1, height: 24, background: "rgba(200,190,220,0.08)" }} />

          {/* Views */}
          <div style={{ display: "flex", gap: 3 }}>
            {VIEWS.map(v => (
              <button key={v} className={`sbtn ${viewLabel === v ? "sel" : ""}`} onClick={() => setView(v)}>{v}</button>
            ))}
          </div>
        </div>
      </div>

      {/* 3D Canvas */}
      <div ref={containerRef} style={{ flex: 1, position: "relative", minHeight: 0 }}>
        <canvas ref={canvasRef} style={{ width: "100%", height: "100%", display: "block", cursor: "grab" }} />

        {/* Floating view label */}
        {viewLabel && (
          <div style={{
            position: "absolute", top: 16, left: "50%", transform: "translateX(-50%)",
            fontSize: 13, fontFamily: "'JetBrains Mono', monospace", color: currentColor.hex,
            background: "rgba(12,10,18,0.7)", padding: "4px 14px", borderRadius: 6,
            border: `1px solid ${currentColor.hex}44`, pointerEvents: "none",
          }}>{viewLabel}</div>
        )}

        {/* Audio start prompt */}
        {!audioStarted && (
          <div style={{
            position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)",
            textAlign: "center", pointerEvents: "none",
          }}>
            <div style={{ fontSize: 16, color: "rgba(200,190,220,0.3)", fontStyle: "italic", marginBottom: 6 }}>Press a key to begin</div>
            <div style={{ fontSize: 12, fontFamily: "'JetBrains Mono', monospace", color: "rgba(200,190,220,0.2)" }}>
              A W S E D F T G Y H U J
            </div>
          </div>
        )}

        {/* Orbit hint */}
        <div style={{
          position: "absolute", bottom: 60, right: 16,
          fontSize: 10, fontFamily: "'JetBrains Mono', monospace", color: "rgba(200,190,220,0.2)",
          lineHeight: 1.6, textAlign: "right",
        }}>
          drag to orbit<br />scroll to zoom
        </div>
      </div>

      {/* Bottom keyboard strip */}
      <div style={{
        padding: "10px 16px 14px", flexShrink: 0, display: "flex", justifyContent: "center",
        gap: 3, flexWrap: "wrap", background: "rgba(12,10,18,0.5)",
        borderTop: "1px solid rgba(200,190,220,0.05)",
      }}>
        {currentScale.map((s, i) => (
          <div key={i} className={`keybtn ${activeKeys.has(i) ? "active" : ""}`}
            style={{ "--ch": currentColor.hex + "55", "--cb": `rgba(${currentColor.r*255},${currentColor.g*255},${currentColor.b*255},0.15)` }}
            onMouseDown={() => playNote(i)} onMouseUp={() => stopNote(i)} onMouseLeave={() => stopNote(i)}
            onTouchStart={(e) => { e.preventDefault(); playNote(i); }} onTouchEnd={(e) => { e.preventDefault(); stopNote(i); }}>
            <span style={{ fontSize: 10, fontWeight: 500, color: activeKeys.has(i) ? currentColor.hex : "rgba(200,190,220,0.4)" }}>{KEY_BINDS[i].label}</span>
            <span style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 12, fontWeight: 700, color: activeKeys.has(i) ? currentColor.hex : "rgba(200,190,220,0.3)" }}>{s.note}</span>
            <span style={{ fontSize: 8, color: "rgba(200,190,220,0.2)" }}>{s.foldedFreq.toFixed(1)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
