//! Generates the standalone `preview.html` that ships in every export bundle.
//!
//! The page is a small, dependency-free plugin-style mock of the exported
//! pedal: the faceplate, label overlay and scene background are stacked at the
//! 1024 × 750 logical canvas size, knobs and sliders play their 101-frame
//! filmstrips on drag, toggles / LEDs / footswitches swap their off/on sprites
//! on click, and an inspector rail lists every control and its value. All
//! images are referenced relative to the export folder, so the page works
//! straight from `file://` (no server, no fetch, no build step).

use std::fs::File;
use std::io::BufReader;
use std::path::Path;

use serde_json::Value;

const TEMPLATE: &str = r##"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>__PF_TITLE__</title>
<style>
  :root {
    --app-bg: #090b10;
    --panel: #11141c;
    --card: #181c27;
    --card-hover: #1f2534;
    --border: #262d3b;
    --text: #e8edf7;
    --muted: #8d98ad;
    --accent: #5b93ff;
    --accent-soft: rgba(110, 165, 255, 0.95);
    color-scheme: dark;
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body {
    background: radial-gradient(1200px 800px at 50% 18%, #141a26 0%, #090b10 62%);
    color: var(--text);
    font-family: "IBM Plex Sans", "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
    font-size: 13px;
    overflow: hidden;
  }
  button { font-family: inherit; }
  .app { height: 100%; display: flex; flex-direction: column; min-height: 0; }

  .topbar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 16px;
    background: rgba(14, 17, 24, 0.94);
    border-bottom: 1px solid var(--border);
  }
  .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .brand-mark {
    width: 30px; height: 30px; flex: 0 0 auto;
    border-radius: 8px;
    background: linear-gradient(135deg, #5b93ff, #8b5cf6);
    display: grid; place-items: center;
    font-weight: 800; font-size: 11px; letter-spacing: 0.05em; color: #fff;
  }
  .brand-text { min-width: 0; }
  .brand-name {
    font-weight: 650; font-size: 14px; line-height: 1.2;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 42vw;
  }
  .brand-sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .top-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
  .btn {
    display: inline-flex; align-items: center; gap: 6px;
    font-size: 12px; font-weight: 550; color: var(--text);
    background: var(--card); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 11px; cursor: pointer;
    transition: background 0.12s, border-color 0.12s, color 0.12s;
  }
  .btn:hover { background: var(--card-hover); border-color: #364155; }
  .btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .btn.active { background: #e8eeff; color: #0d1526; border-color: #e8eeff; }
  .check-chip {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 6px 10px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--card);
    cursor: pointer; font-size: 12px; user-select: none;
  }
  .check-chip:hover { background: var(--card-hover); }
  .check-chip input { accent-color: var(--accent); margin: 0; }

  .workspace { flex: 1; display: flex; min-height: 0; position: relative; }
  .stage-area {
    flex: 1; min-width: 0;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 10px; padding: 16px 20px 12px; position: relative;
  }
  .stage-shell {
    position: relative; flex: 0 0 auto;
    border-radius: 12px; overflow: hidden;
    background: #0f1117;
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.06);
  }
  .stage {
    position: absolute; left: 0; top: 0;
    transform-origin: top left;
    user-select: none; -webkit-user-select: none;
    touch-action: none;
    background: radial-gradient(700px 500px at 50% 45%, #232838 0%, #12151d 72%);
    overflow: hidden;
  }
  .layer {
    position: absolute; inset: 0;
    width: 100%; height: 100%;
    pointer-events: none;
    display: block;
  }
  #bg-img { object-fit: fill; }
  .part { position: absolute; pointer-events: none; }
  .part.sprite { background-repeat: no-repeat; background-position: 0 0; }
  .part.state { overflow: visible; }
  .part.state img {
    position: absolute; inset: 0;
    width: 100%; height: 100%;
    display: block; pointer-events: none;
    opacity: 0;
  }
  .part.state.is-on img.on { opacity: 1; }
  .part.state:not(.is-on) img.off { opacity: 1; }

  #hit-layer { pointer-events: none; }
  .hotspot {
    position: absolute;
    pointer-events: auto;
    background: transparent;
    border-radius: 10px;
    outline: 2px solid transparent;
    outline-offset: 2px;
    cursor: grab;
    touch-action: none;
    transition: outline-color 0.12s, background 0.12s;
  }
  .hotspot.knob { border-radius: 50%; }
  .hotspot.slider { border-radius: 12px; cursor: ns-resize; }
  .hotspot.toggle, .hotspot.led, .hotspot.footswitch { border-radius: 8px; cursor: pointer; }
  body.keyboard-nav .hotspot:focus-visible { outline-color: #9cc4ff; background: rgba(110, 165, 255, 0.08); }
  body.hover-outline .hotspot:hover:not(.selected) { outline-color: var(--accent-soft); background: rgba(110, 165, 255, 0.06); }
  body.hover-outline .hotspot.selected,
  body.outline-all .hotspot.selected { outline-color: #7fb1ff; background: rgba(110, 165, 255, 0.1); }
  .hotspot.dragging { cursor: grabbing; }
  body.hover-outline .hotspot.dragging.selected,
  body.outline-all .hotspot.dragging.selected { outline-color: #a9c9ff; }
  body.outline-all .hotspot { outline: 1.5px solid rgba(130, 180, 255, 0.55); }
  body.outline-all.hover-outline .hotspot:hover:not(.selected) { outline-color: var(--accent-soft); }

  .tooltip {
    position: absolute; z-index: 10;
    transform: translate(-50%, -100%);
    padding: 4px 8px; border-radius: 7px;
    background: rgba(10, 13, 20, 0.94);
    border: 1px solid rgba(130, 170, 255, 0.35);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.4);
    color: #eaf1ff; font-size: 11.5px; white-space: nowrap;
    pointer-events: none;
  }
  .tooltip.below { transform: translate(-50%, 0); }
  .tooltip .tip-name { color: #c9d6ee; margin-right: 6px; }
  .tooltip .tip-value { color: #fff; font-variant-numeric: tabular-nums; font-weight: 600; }

  .stage-caption { font-size: 11.5px; color: var(--muted); text-align: center; line-height: 1.4; }
  .stage-caption kbd {
    font-family: inherit; font-size: 10.5px;
    background: var(--card); border: 1px solid var(--border);
    border-radius: 4px; padding: 1px 4px;
  }

  .inspector {
    flex: 0 0 auto; width: 300px;
    display: flex; flex-direction: column; min-height: 0;
    background: rgba(17, 20, 28, 0.96);
    border-left: 1px solid var(--border);
  }
  .workspace.inspector-hidden .inspector { display: none; }
  .insp-head {
    flex: 0 0 auto; display: flex; align-items: flex-start; justify-content: space-between;
    gap: 10px; padding: 14px 14px 10px; border-bottom: 1px solid var(--border);
  }
  .eyebrow {
    font-size: 10px; text-transform: uppercase; letter-spacing: 0.1em;
    color: var(--muted); font-weight: 650;
  }
  .insp-title { font-size: 14px; font-weight: 650; margin-top: 3px; line-height: 1.25; }
  .icon-btn {
    flex: 0 0 auto; width: 26px; height: 26px; padding: 0;
    display: grid; place-items: center;
    font-size: 15px; line-height: 1; color: var(--muted);
    background: transparent; border: 1px solid transparent; border-radius: 7px; cursor: pointer;
  }
  .icon-btn:hover { background: var(--card-hover); color: var(--text); border-color: var(--border); }
  .insp-body { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 14px; }
  .insp-empty { color: var(--muted); font-size: 12px; line-height: 1.5; }
  .insp-card {
    background: var(--card); border: 1px solid var(--border);
    border-radius: 10px; padding: 10px 11px; margin-bottom: 14px;
  }
  .insp-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 9px; }
  .kind-badge {
    font-size: 9.5px; font-weight: 700; letter-spacing: 0.09em; text-transform: uppercase;
    color: #b8cdf5; background: rgba(91, 147, 255, 0.16);
    border: 1px solid rgba(91, 147, 255, 0.28);
    border-radius: 5px; padding: 2px 6px;
  }
  .mini-btn {
    font-size: 11px; font-weight: 550; color: var(--text);
    background: #202635; border: 1px solid var(--border);
    border-radius: 6px; padding: 3px 8px; cursor: pointer;
  }
  .mini-btn:hover { background: #273043; }
  .field-label { font-size: 11px; color: var(--muted); }
  .range-row { display: flex; align-items: center; gap: 9px; margin-top: 5px; }
  input[type="range"] {
    -webkit-appearance: none; appearance: none;
    flex: 1; height: 4px; border-radius: 4px;
    background: #303a4f; outline: none; margin: 0;
  }
  input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none; appearance: none;
    width: 13px; height: 13px; border-radius: 50%;
    background: #dfe8ff; border: 2px solid #4d83e8; cursor: pointer;
  }
  input[type="range"]::-moz-range-thumb {
    width: 11px; height: 11px; border-radius: 50%;
    background: #dfe8ff; border: 2px solid #4d83e8; cursor: pointer;
  }
  .readout {
    min-width: 46px; text-align: right; font-size: 12px;
    font-variant-numeric: tabular-nums; color: #fff; font-weight: 600;
  }
  .switch-row { display: flex; align-items: center; gap: 10px; margin-top: 5px; }
  .switch { position: relative; display: inline-flex; width: 36px; height: 20px; flex: 0 0 auto; }
  .switch input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
  .switch-track {
    position: absolute; inset: 0; border-radius: 20px;
    background: #2a3142; border: 1px solid var(--border);
    transition: background 0.14s;
  }
  .switch-track::after {
    content: ""; position: absolute; top: 2px; left: 2px;
    width: 14px; height: 14px; border-radius: 50%;
    background: #aeb8cc; transition: transform 0.14s, background 0.14s;
  }
  .switch input:checked + .switch-track { background: #3f6fd1; border-color: #5b8ee8; }
  .switch input:checked + .switch-track::after { transform: translateX(16px); background: #fff; }
  .switch input:focus-visible + .switch-track { outline: 2px solid var(--accent); outline-offset: 2px; }
  .insp-default { margin-top: 9px; font-size: 11px; color: var(--muted); }
  .section-label {
    display: flex; align-items: center; justify-content: space-between;
    font-size: 10.5px; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase;
    color: var(--muted); margin: 14px 2px 7px;
  }
  .comp-list { display: flex; flex-direction: column; gap: 4px; }
  .comp-row {
    display: grid; grid-template-columns: 20px 1fr auto; align-items: center; gap: 7px;
    padding: 7px 8px; border-radius: 8px; border: 1px solid transparent;
    background: transparent; cursor: pointer; text-align: left; width: 100%;
    color: var(--text); font-size: 12px;
  }
  .comp-row:hover { background: var(--card); border-color: var(--border); }
  .comp-row.selected { background: rgba(91, 147, 255, 0.12); border-color: rgba(91, 147, 255, 0.35); }
  .comp-row:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .comp-dot { width: 8px; height: 8px; border-radius: 50%; justify-self: center; background: #7f8ca6; }
  .comp-dot.knob { background: #5b93ff; }
  .comp-dot.slider { background: #28c2a0; border-radius: 2px; }
  .comp-dot.toggle { background: #f5a623; }
  .comp-dot.led { background: #ff5d5d; }
  .comp-dot.footswitch { background: #b889ff; }
  .comp-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .comp-value { font-variant-numeric: tabular-nums; color: #cdd8ec; font-size: 11.5px; }
  .insp-foot {
    flex: 0 0 auto; border-top: 1px solid var(--border);
    padding: 10px 14px 12px; font-size: 10.5px; color: var(--muted); line-height: 1.55;
  }
  .insp-foot strong { color: #c3cfe4; font-weight: 600; }
  .insp-foot .no-audio { margin-top: 4px; color: #77839a; }

  @media (max-width: 860px) {
    .inspector {
      position: absolute; right: 0; top: 0; bottom: 0; z-index: 20;
      box-shadow: -18px 0 50px rgba(0, 0, 0, 0.45);
    }
    .brand-name { max-width: 34vw; }
    .brand-sub { display: none; }
  }
</style>
</head>
<body>
<div class="app">
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">PF</div>
      <div class="brand-text">
        <div class="brand-name" id="brand-name">Pedal</div>
        <div class="brand-sub">Plugin UI preview</div>
      </div>
    </div>
    <div class="top-actions">
      <label class="check-chip" title="Outline the control under the pointer">
        <input type="checkbox" id="hover-outline">
        <span>Hover outline</span>
      </label>
      <label class="check-chip" title="Outline every component">
        <input type="checkbox" id="outline-all">
        <span>Outline all</span>
      </label>
      <button type="button" class="btn" id="reset-all" title="Restore every control to its exported default">Reset all</button>
      <button type="button" class="btn active" id="inspector-toggle" aria-pressed="true" title="Show or hide the inspector">Inspector</button>
    </div>
  </header>
  <div class="workspace" id="workspace">
    <section class="stage-area" id="stage-area">
      <div class="stage-shell" id="stage-shell">
        <div class="stage" id="stage">
          <img class="layer" id="bg-img" alt="" draggable="false" hidden>
          <img class="layer" id="faceplate" alt="" draggable="false">
          <img class="layer" id="labels-img" alt="" draggable="false" hidden>
          <div class="layer" id="parts-layer"></div>
          <div class="layer" id="hit-layer"></div>
          <div class="tooltip" id="tooltip" hidden></div>
        </div>
      </div>
      <div class="stage-caption">
        Drag knobs and sliders vertically &nbsp;·&nbsp; <kbd>Shift</kbd> fine &nbsp;·&nbsp; scroll to adjust &nbsp;·&nbsp; double-click to reset &nbsp;·&nbsp; click switches, LEDs and footswitches
      </div>
    </section>
    <aside class="inspector" id="inspector" aria-label="Inspector">
      <div class="insp-head">
        <div>
          <div class="eyebrow">Inspector</div>
          <div class="insp-title" id="insp-title">No selection</div>
        </div>
        <button type="button" class="icon-btn" id="inspector-close" title="Hide inspector" aria-label="Hide inspector">×</button>
      </div>
      <div class="insp-body">
        <div class="insp-empty" id="insp-empty">Click a control on the pedal to pin it here. Turn on Hover outline to outline controls under the pointer.</div>
        <div class="insp-card" id="insp-card" hidden>
          <div class="insp-card-head">
            <span class="kind-badge" id="insp-kind">Knob</span>
            <button type="button" class="mini-btn" id="insp-reset" title="Restore this control's default">Reset</button>
          </div>
          <div id="insp-numeric">
            <span class="field-label">Value</span>
            <div class="range-row">
              <input type="range" id="insp-range" min="0" max="1" step="0.001" aria-label="Control value">
              <span class="readout" id="insp-readout">50%</span>
            </div>
          </div>
          <div id="insp-boolean" hidden>
            <span class="field-label">State</span>
            <div class="switch-row">
              <label class="switch">
                <input type="checkbox" id="insp-switch" aria-label="Control state">
                <span class="switch-track"></span>
              </label>
              <span class="readout" id="insp-state">Off</span>
            </div>
          </div>
          <div class="insp-default" id="insp-default"></div>
        </div>
        <div class="section-label"><span>Components</span><span id="comp-count"></span></div>
        <div class="comp-list" id="comp-list"></div>
      </div>
      <div class="insp-foot" id="insp-foot"></div>
    </aside>
  </div>
</div>
<script id="pf-layout" type="application/json">__PF_LAYOUT_JSON__</script>
<script>
(() => {
  "use strict";

  const layout = JSON.parse(document.getElementById("pf-layout").textContent || "{}");
  const canvas = layout.canvas || {};
  const W = Number(canvas.width) || 1024;
  const H = Number(canvas.height) || 750;
  const NUMERIC = { knob: true, slider: true };
  const BOOLEAN = { toggle: true, led: true, footswitch: true };
  const KIND_LABEL = { knob: "Knob", slider: "Slider", toggle: "Toggle", led: "LED", footswitch: "Footswitch" };
  const TYPE_LABEL = { knob: "knob", slider: "slider", toggle: "toggle", led: "led", footswitch: "footswitch" };

  const stage = document.getElementById("stage");
  const stageArea = document.getElementById("stage-area");
  const stageShell = document.getElementById("stage-shell");
  const partsLayer = document.getElementById("parts-layer");
  const hitLayer = document.getElementById("hit-layer");
  const tooltip = document.getElementById("tooltip");
  const workspace = document.getElementById("workspace");
  const inspectorToggle = document.getElementById("inspector-toggle");

  stage.style.width = W + "px";
  stage.style.height = H + "px";

  const rawParts = Array.isArray(layout.parts) ? layout.parts : [];
  const parts = [];
  rawParts.forEach((raw, index) => {
    const type = String(raw && raw.type ? raw.type : "");
    if (!(NUMERIC[type] || BOOLEAN[type])) return;
    const key = String(raw.id != null ? raw.id : "part-" + index);
    parts.push(Object.assign({}, raw, { type, key }));
  });

  const byKey = new Map();
  const state = new Map();
  const defaults = new Map();
  const dom = new Map();
  let selectedKey = null;
  let currentScale = 1;
  let dragging = null;

  const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

  function defaultState(part) {
    if (NUMERIC[part.type]) return { value: clamp01(Number(part.defaultValue)) };
    return { on: Boolean(part.defaultOn) };
  }
  function formatValue(part, st) {
    if (NUMERIC[part.type]) return Math.round(st.value * 100) + "%";
    return st.on ? "On" : "Off";
  }
  function hitRect(part) {
    const hit = part.hit;
    if (hit && [hit.x, hit.y, hit.w, hit.h].every((n) => typeof n === "number" && Number.isFinite(n))) {
      return { x: hit.x, y: hit.y, w: hit.w, h: hit.h };
    }
    const frame = Number(part.frame) || 64;
    const x = Number(part.x) || W / 2;
    const y = Number(part.y) || H / 2;
    return { x: x - frame / 2, y: y - frame / 2, w: frame, h: frame };
  }
  function cssPx(n) { return Number(n).toFixed(2) + "px"; }
  function assetUrl(path) { return typeof path === "string" ? path : ""; }

  // ----- static layers ------------------------------------------------------
  const assets = layout.assets || {};
  if (assets.background) {
    const bg = document.getElementById("bg-img");
    bg.src = assetUrl(assets.background);
    bg.hidden = false;
    stage.style.background = "none";
  }
  const faceplate = document.getElementById("faceplate");
  if (assets.faceplate) {
    faceplate.src = assetUrl(assets.faceplate);
    faceplate.alt = (layout.name || "Pedal") + " faceplate";
  }
  if (assets.labels) {
    const labels = document.getElementById("labels-img");
    labels.src = assetUrl(assets.labels);
    labels.hidden = false;
  }

  // ----- build parts --------------------------------------------------------
  const ordered = parts.slice().sort((a, b) => {
    const ay = Number(a.y) || 0, by = Number(b.y) || 0;
    if (ay !== by) return ay - by;
    return (Number(a.x) || 0) - (Number(b.x) || 0);
  });

  for (const part of ordered) {
    byKey.set(part.key, part);
    state.set(part.key, defaultState(part));
    defaults.set(part.key, defaultState(part));

    const frame = Number(part.frame) || 64;
    const cx = Number(part.x) || 0;
    const cy = Number(part.y) || 0;
    const els = {};

    if (NUMERIC[part.type]) {
      const sprite = document.createElement("div");
      sprite.className = "part sprite";
      sprite.style.left = cssPx(cx - frame / 2);
      sprite.style.top = cssPx(cy - frame / 2);
      sprite.style.width = cssPx(frame);
      sprite.style.height = cssPx(frame);
      sprite.style.backgroundImage = 'url("' + assetUrl(part.filmstrip) + '")';
      const frames = Math.max(2, Number(part.frames) || 101);
      sprite.style.backgroundSize = "100% " + (frames * 100) + "%";
      partsLayer.appendChild(sprite);
      els.sprite = sprite;
    } else {
      const sprite = document.createElement("div");
      sprite.className = "part state " + part.type;
      sprite.style.left = cssPx(cx - frame / 2);
      sprite.style.top = cssPx(cy - frame / 2);
      sprite.style.width = cssPx(frame);
      sprite.style.height = cssPx(frame);
      const off = document.createElement("img");
      off.className = "off"; off.alt = ""; off.draggable = false;
      off.src = assetUrl(part.off);
      const on = document.createElement("img");
      on.className = "on"; on.alt = ""; on.draggable = false;
      on.src = assetUrl(part.on);
      sprite.appendChild(off);
      sprite.appendChild(on);
      partsLayer.appendChild(sprite);
      els.sprite = sprite;
    }

    const box = hitRect(part);
    const hotspot = document.createElement("div");
    hotspot.className = "hotspot " + part.type;
    hotspot.style.left = cssPx(box.x);
    hotspot.style.top = cssPx(box.y);
    hotspot.style.width = cssPx(box.w);
    hotspot.style.height = cssPx(box.h);
    hotspot.dataset.key = part.key;
    hotspot.tabIndex = 0;
    hotspot.setAttribute("aria-label", part.name || KIND_LABEL[part.type] || part.type);
    if (NUMERIC[part.type]) {
      hotspot.setAttribute("role", "slider");
      hotspot.setAttribute("aria-valuemin", "0");
      hotspot.setAttribute("aria-valuemax", "100");
    } else {
      hotspot.setAttribute("role", "switch");
    }
    if (NUMERIC[part.type]) {
      hotspot.addEventListener("pointerdown", (e) => beginDrag(e, part, hotspot));
      hotspot.addEventListener("dblclick", (e) => { e.preventDefault(); resetPart(part); });
      hotspot.addEventListener("wheel", (e) => {
        e.preventDefault();
        const st = state.get(part.key);
        const step = (e.shiftKey ? 0.005 : 0.02) * (e.deltaY < 0 ? 1 : -1);
        setValue(part, st.value + step);
        showTip(part);
      }, { passive: false });
      hotspot.addEventListener("keydown", (e) => keyControl(e, part));
    } else {
      hotspot.addEventListener("pointerdown", () => select(part));
      hotspot.addEventListener("click", () => togglePart(part));
      hotspot.addEventListener("keydown", (e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          togglePart(part);
        }
      });
    }
    hotspot.addEventListener("pointerenter", () => { if (!dragging) showTip(part); });
    hotspot.addEventListener("pointerleave", () => {
      if (dragging && dragging.part.key === part.key) return;
      hideTip();
    });
    hotspot.addEventListener("focus", () => showTip(part));
    hotspot.addEventListener("blur", () => { if (!dragging) hideTip(); });

    hitLayer.appendChild(hotspot);
    els.hotspot = hotspot;
    dom.set(part.key, els);
  }

  // ----- state changes ------------------------------------------------------
  function setValue(part, value) {
    const st = state.get(part.key);
    const next = clamp01(value);
    if (st.value === next) return;
    st.value = next;
    syncPart(part.key);
  }
  function toggleValue(part, on) {
    const st = state.get(part.key);
    const next = Boolean(on);
    if (st.on === next) return;
    st.on = next;
    syncPart(part.key);
  }
  function togglePart(part) {
    toggleValue(part, !state.get(part.key).on);
    showTip(part);
    if (selectedKey === part.key) syncInspector();
  }
  function resetPart(part) {
    const def = defaults.get(part.key);
    if (NUMERIC[part.type]) setValue(part, def.value);
    else toggleValue(part, def.on);
    showTip(part);
  }
  function resetAll() {
    for (const part of parts) {
      const def = defaults.get(part.key);
      if (NUMERIC[part.type]) {
        state.set(part.key, { value: def.value });
      } else {
        state.set(part.key, { on: def.on });
      }
      syncPart(part.key);
    }
    syncInspector();
    hideTip();
  }

  function syncPart(key) {
    const part = byKey.get(key);
    const els = dom.get(key);
    const st = state.get(key);
    if (!part || !els || !st) return;
    if (NUMERIC[part.type]) {
      const frames = Math.max(2, Number(part.frames) || 101);
      const index = Math.round(st.value * (frames - 1));
      els.sprite.style.backgroundPositionY = (index / (frames - 1)) * 100 + "%";
      els.hotspot.setAttribute("aria-valuenow", String(Math.round(st.value * 100)));
      els.hotspot.setAttribute("aria-valuetext", formatValue(part, st));
    } else {
      els.sprite.classList.toggle("is-on", st.on);
      els.hotspot.setAttribute("aria-checked", st.on ? "true" : "false");
    }
    const rowValue = document.querySelector('[data-row-value="' + cssEscape(key) + '"]');
    if (rowValue) rowValue.textContent = formatValue(part, st);
    if (selectedKey === key) syncInspectorValues();
    if (!tooltip.hidden && tooltip.dataset.key === key) renderTip(part);
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === "function") return window.CSS.escape(value);
    return String(value).replace(/"/g, '\\"');
  }

  // ----- drag / keyboard ----------------------------------------------------
  function beginDrag(event, part, hotspot) {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    hotspot.focus({ preventScroll: true });
    select(part);
    const st = state.get(part.key);
    const startY = event.clientY;
    const startVal = st.value;
    const box = hitRect(part);
    const travel = part.type === "slider"
      ? Math.max(70, box.h * currentScale * 0.9)
      : 170;
    dragging = { part, hotspot, startY, startVal, travel };
    hotspot.classList.add("dragging");
    showTip(part);
    try { hotspot.setPointerCapture(event.pointerId); } catch (_) { /* no capture */ }

    const onMove = (ev) => {
      if (!dragging) return;
      const fine = ev.shiftKey ? 0.22 : 1;
      const delta = ((startY - ev.clientY) / tradeGuard(travel)) * fine;
      setValue(part, startVal + delta);
      showTip(part);
    };
    const onUp = (ev) => {
      hotspot.classList.remove("dragging");
      try { hotspot.releasePointerCapture(ev.pointerId); } catch (_) { /* already released */ }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      dragging = null;
      hideTip();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }
  function tradeGuard(v) { return v > 1 ? v : 1; }

  function keyControl(event, part) {
    const st = state.get(part.key);
    let next = null;
    const normal = event.shiftKey ? 0.002 : 0.01;
    const coarse = 0.1;
    switch (event.key) {
      case "ArrowUp": case "ArrowRight": next = st.value + normal; break;
      case "ArrowDown": case "ArrowLeft": next = st.value - normal; break;
      case "PageUp": next = st.value + coarse; break;
      case "PageDown": next = st.value - coarse; break;
      case "Home": next = 0; break;
      case "End": next = 1; break;
      default: return;
    }
    event.preventDefault();
    setValue(part, next);
    showTip(part);
  }

  // ----- tooltip ------------------------------------------------------------
  function renderTip(part) {
    const st = state.get(part.key);
    const box = hitRect(part);
    tooltip.textContent = "";
    const name = document.createElement("span");
    name.className = "tip-name";
    name.textContent = part.name || KIND_LABEL[part.type] || part.type;
    const value = document.createElement("span");
    value.className = "tip-value";
    value.textContent = formatValue(part, st);
    tooltip.appendChild(name);
    tooltip.appendChild(value);
    const cx = box.x + box.w / 2;
    const above = box.y - 8;
    if (above >= 26) {
      tooltip.classList.remove("below");
      tooltip.style.top = cssPx(above);
    } else {
      tooltip.classList.add("below");
      tooltip.style.top = cssPx(box.y + box.h + 10);
    }
    tooltip.style.left = cssPx(cx);
    tooltip.dataset.key = part.key;
    tooltip.hidden = false;
  }
  function showTip(part) {
    if (!dragging || dragging.part.key === part.key) renderTip(part);
  }
  function hideTip() {
    tooltip.hidden = true;
    delete tooltip.dataset.key;
  }

  // ----- inspector ----------------------------------------------------------
  const inspTitle = document.getElementById("insp-title");
  const inspEmpty = document.getElementById("insp-empty");
  const inspCard = document.getElementById("insp-card");
  const inspKind = document.getElementById("insp-kind");
  const inspNumeric = document.getElementById("insp-numeric");
  const inspBoolean = document.getElementById("insp-boolean");
  const inspRange = document.getElementById("insp-range");
  const inspReadout = document.getElementById("insp-readout");
  const inspSwitch = document.getElementById("insp-switch");
  const inspState = document.getElementById("insp-state");
  const inspDefault = document.getElementById("insp-default");
  const inspReset = document.getElementById("insp-reset");
  const compList = document.getElementById("comp-list");
  const compCount = document.getElementById("comp-count");

  inspRange.addEventListener("input", () => {
    const part = selectedPart();
    if (!part || !NUMERIC[part.type]) return;
    setValue(part, Number(inspRange.value));
    showTip(part);
  });
  inspSwitch.addEventListener("change", () => {
    const part = selectedPart();
    if (!part || !BOOLEAN[part.type]) return;
    toggleValue(part, inspSwitch.checked);
    showTip(part);
  });
  inspReset.addEventListener("click", () => {
    const part = selectedPart();
    if (part) resetPart(part);
  });

  function selectedPart() {
    return selectedKey == null ? null : byKey.get(selectedKey) || null;
  }
  function select(part) {
    selectedKey = part ? part.key : null;
    for (const [key, els] of dom) {
      els.hotspot.classList.toggle("selected", key === selectedKey);
    }
    for (const row of compList.querySelectorAll(".comp-row")) {
      row.classList.toggle("selected", row.dataset.key === selectedKey);
      row.setAttribute("aria-pressed", row.dataset.key === selectedKey ? "true" : "false");
    }
    syncInspector();
  }
  function syncInspector() {
    const part = selectedPart();
    if (!part) {
      inspTitle.textContent = "No selection";
      inspCard.hidden = true;
      inspEmpty.hidden = false;
      return;
    }
    inspEmpty.hidden = true;
    inspCard.hidden = false;
    inspTitle.textContent = part.name || KIND_LABEL[part.type] || part.type;
    inspKind.textContent = KIND_LABEL[part.type] || part.type;
    const numeric = Boolean(NUMERIC[part.type]);
    inspNumeric.hidden = !numeric;
    inspBoolean.hidden = numeric;
    syncInspectorValues();
    const def = defaults.get(part.key);
    const defText = numeric ? Math.round(def.value * 100) + "%" : (def.on ? "On" : "Off");
    let extra = "Default: " + defText;
    if (part.component) extra += " · Model: " + part.component;
    inspDefault.textContent = extra;
  }
  function syncInspectorValues() {
    const part = selectedPart();
    if (!part) return;
    const st = state.get(part.key);
    if (NUMERIC[part.type]) {
      inspRange.value = String(st.value);
      inspReadout.textContent = formatValue(part, st);
      inspRange.setAttribute("aria-valuetext", formatValue(part, st));
    } else {
      inspSwitch.checked = st.on;
      inspState.textContent = formatValue(part, st);
    }
  }

  function buildList() {
    compList.textContent = "";
    compCount.textContent = String(parts.length);
    if (parts.length === 0) {
      const empty = document.createElement("div");
      empty.className = "insp-empty";
      empty.textContent = "This pedal has no interactive controls.";
      compList.appendChild(empty);
      return;
    }
    for (const part of parts) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "comp-row";
      row.dataset.key = part.key;
      row.setAttribute("aria-pressed", "false");

      const dot = document.createElement("span");
      dot.className = "comp-dot " + part.type;
      const name = document.createElement("span");
      name.className = "comp-name";
      name.textContent = part.name || KIND_LABEL[part.type] || part.type;
      const value = document.createElement("span");
      value.className = "comp-value";
      value.dataset.rowValue = part.key;
      value.textContent = formatValue(part, state.get(part.key));

      row.appendChild(dot);
      row.appendChild(name);
      row.appendChild(value);
      row.addEventListener("click", () => select(part));
      compList.appendChild(row);
    }
  }

  // ----- header / footer / toggles -----------------------------------------
  document.getElementById("brand-name").textContent = layout.name || "Untitled pedal";

  const foot = document.getElementById("insp-foot");
  const metaLines = [];
  const metaTop = [];
  if (layout.renderer) metaTop.push(layout.renderer);
  if (layout.projection) metaTop.push(layout.projection);
  if (layout.quality) metaTop.push(layout.quality + " quality");
  if (metaTop.length > 0) metaLines.push(metaTop.join(" · "));
  const enc = layout.enclosure || {};
  const dims = [];
  if (typeof enc.width === "number" && typeof enc.depth === "number" && typeof enc.height === "number") {
    dims.push(enc.width + " × " + enc.depth + " × " + enc.height + " mm");
  }
  dims.push(W + " × " + H + " logical canvas");
  metaLines.push(dims.join(" · "));
  const meta = document.createElement("div");
  meta.textContent = metaLines.join("\n");
  meta.style.whiteSpace = "pre-line";
  const noAudio = document.createElement("div");
  noAudio.className = "no-audio";
  noAudio.textContent = "UI preview only — no audio or DSP.";
  foot.appendChild(meta);
  foot.appendChild(noAudio);

  document.getElementById("hover-outline").addEventListener("change", (e) => {
    document.body.classList.toggle("hover-outline", e.target.checked);
  });
  document.getElementById("outline-all").addEventListener("change", (e) => {
    document.body.classList.toggle("outline-all", e.target.checked);
  });
  document.getElementById("reset-all").addEventListener("click", resetAll);

  function toggleInspector(show) {
    const next = typeof show === "boolean" ? show : workspace.classList.contains("inspector-hidden");
    workspace.classList.toggle("inspector-hidden", !next);
    inspectorToggle.classList.toggle("active", next);
    inspectorToggle.setAttribute("aria-pressed", next ? "true" : "false");
    requestAnimationFrame(fitStage);
  }
  inspectorToggle.addEventListener("click", () => toggleInspector());
  document.getElementById("inspector-close").addEventListener("click", () => toggleInspector(false));

  // Only show keyboard focus rings when navigating with Tab, never after pointer clicks/drags.
  window.addEventListener("pointerdown", () => document.body.classList.remove("keyboard-nav"), true);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Tab") document.body.classList.add("keyboard-nav");
  }, true);

  // Clear the selection when clicking empty stage space.
  stage.addEventListener("pointerdown", (e) => {
    if (e.target === stage) select(null);
  });

  // ----- layout scaling -----------------------------------------------------
  function fitStage() {
    const availW = Math.max(160, stageArea.clientWidth - 40);
    const availH = Math.max(120, stageArea.clientHeight - 58);
    const scale = Math.max(0.05, Math.min(availW / W, availH / H));
    currentScale = scale;
    stage.style.transform = "scale(" + scale + ")";
    stageShell.style.width = cssPx(W * scale);
    stageShell.style.height = cssPx(H * scale);
  }
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(fitStage).observe(stageArea);
  }
  window.addEventListener("resize", fitStage);

  buildList();
  for (const part of parts) syncPart(part.key);
  if (window.innerWidth < 760) toggleInspector(false);
  fitStage();
})();
</script>
</body>
</html>
"##;

/// Adds a generous logical-pixel `hit` rect to every interactive layout part.
///
/// Knobs use their projected diameter, sliders their projected cap width and
/// full travel window, and toggle / LED / footswitch sprites derive their box
/// from the opaque pixels of the off sprite, so the hover/click target follows
/// the actual hardware silhouette instead of its oversized sprite window.
pub fn attach_hit_boxes(layout: &mut Value, out_dir: &Path) {
    let Some(parts) = layout.get_mut("parts").and_then(Value::as_array_mut) else {
        return;
    };
    for part in parts {
        if let Some(rect) = part_hit_rect(part, out_dir) {
            if let Some(object) = part.as_object_mut() {
                object.insert(
                    "hit".into(),
                    serde_json::json!({
                        "x": round2(rect.0),
                        "y": round2(rect.1),
                        "w": round2(rect.2),
                        "h": round2(rect.3),
                    }),
                );
            }
        }
    }
}

/// Renders the complete standalone preview document with the layout embedded.
pub fn render_preview_html(layout: &Value) -> Result<String, String> {
    let name = layout
        .get("name")
        .and_then(Value::as_str)
        .filter(|n| !n.trim().is_empty())
        .unwrap_or("Pedal");
    let title = format!("{} — Plugin preview", name);
    let json = serde_json::to_string(layout).map_err(|e| e.to_string())?;
    // Keep the embedded JSON safe inside a script element and valid JSON.
    let safe_json = json
        .replace('&', "\\u0026")
        .replace('<', "\\u003c")
        .replace('>', "\\u003e")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");
    Ok(TEMPLATE
        .replace("__PF_TITLE__", &html_escape(&title))
        .replace("__PF_LAYOUT_JSON__", &safe_json))
}

/// Writes `preview.html` into the export folder and returns the HTML text.
pub fn write_preview_html(layout: &Value, out_dir: &Path) -> Result<String, String> {
    let html = render_preview_html(layout)?;
    let path = out_dir.join("preview.html");
    std::fs::write(&path, html.as_bytes())
        .map_err(|e| format!("Could not write {}: {e}", path.display()))?;
    Ok(html)
}

fn html_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 8);
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

fn part_hit_rect(part: &Value, out_dir: &Path) -> Option<(f64, f64, f64, f64)> {
    let kind = part.get("type").and_then(Value::as_str)?;
    let x = part.get("x").and_then(Value::as_f64)?;
    let y = part.get("y").and_then(Value::as_f64)?;
    let frame = part
        .get("frame")
        .and_then(Value::as_f64)
        .filter(|f| f.is_finite() && *f > 0.0)
        .unwrap_or(64.0);
    match kind {
        "knob" => {
            let diameter = part
                .get("diameterUi")
                .and_then(Value::as_f64)
                .filter(|d| d.is_finite() && *d > 0.0)
                .unwrap_or(frame * 0.7);
            let max_side = (frame * 0.96).max(12.0);
            let side = (diameter * 1.04).max(20.0).min(max_side);
            Some((x - side / 2.0, y - side / 2.0, side, side))
        }
        "slider" => {
            let width = part
                .get("width")
                .and_then(Value::as_f64)
                .filter(|w| w.is_finite() && *w > 0.0)
                .unwrap_or(frame * 0.25);
            let max_width = frame.max(20.0);
            let w = (width * 1.6).max(26.0).min(max_width);
            let h = (frame * 0.94).min(frame);
            Some((x - w / 2.0, y - h / 2.0, w, h))
        }
        "toggle" | "led" | "footswitch" => {
            let fallback_side = (frame * 0.72).max(16.0);
            let fallback = (
                x - fallback_side / 2.0,
                y - fallback_side / 2.0,
                fallback_side,
                fallback_side,
            );
            let Some(off) = part.get("off").and_then(Value::as_str) else {
                return Some(fallback);
            };
            let Some(bbox) = alpha_bbox(&out_dir.join(off)) else {
                return Some(fallback);
            };
            let ImageBox { width, height, min_x, min_y, max_x, max_y } = bbox;
            if width == 0 || height == 0 || bbox.empty() {
                return Some(fallback);
            }
            let scale = frame / width as f64;
            let left = x - frame / 2.0;
            let top = y - frame / 2.0;
            let mut bx = left + min_x as f64 * scale;
            let mut by = top + min_y as f64 * scale;
            let mut bw = (max_x - min_x + 1) as f64 * scale;
            let mut bh = (max_y - min_y + 1) as f64 * scale;

            let pad = (bw.max(bh) * 0.08).clamp(3.0, 10.0);
            bx -= pad;
            by -= pad;
            bw += pad * 2.0;
            bh += pad * 2.0;

            let min_side = 22.0;
            if bw < min_side {
                let center = bx + bw / 2.0;
                bx = center - min_side / 2.0;
                bw = min_side;
            }
            if bh < min_side {
                let center = by + bh / 2.0;
                by = center - min_side / 2.0;
                bh = min_side;
            }

            // Stay inside the sprite frame.
            let frame_left = left;
            let frame_top = top;
            let frame_right = left + frame;
            let frame_bottom = top + frame;
            bx = bx.max(frame_left);
            by = by.max(frame_top);
            bw = bw.min(frame_right - bx);
            bh = bh.min(frame_bottom - by);
            if bw <= 0.0 || bh <= 0.0 {
                return Some(fallback);
            }
            Some((bx, by, bw, bh))
        }
        _ => None,
    }
}

struct ImageBox {
    width: u32,
    height: u32,
    min_x: u32,
    min_y: u32,
    max_x: u32,
    max_y: u32,
}

impl ImageBox {
    fn empty(&self) -> bool {
        self.min_x > self.max_x || self.min_y > self.max_y
    }
}

/// Bounding box of pixels with meaningful alpha in a PNG. Returns `None` when
/// the image cannot be decoded or has no visible pixels.
fn alpha_bbox(path: &Path) -> Option<ImageBox> {
    let file = File::open(path).ok()?;
    let mut decoder = png::Decoder::new(BufReader::new(file));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0u8; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).ok()?;
    let (width, height) = (info.width, info.height);
    if width == 0 || height == 0 {
        return None;
    }
    let data = &buf[..info.buffer_size()];
    let mut min_x = width;
    let mut min_y = height;
    let mut max_x = 0u32;
    let mut max_y = 0u32;
    let mut found = false;
    let threshold = 12u8;

    let mut mark = |x: u32, y: u32, alpha: u8| {
        if alpha > threshold {
            found = true;
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    };

    match info.color_type {
        png::ColorType::Rgba => {
            if data.len() < (width as usize) * (height as usize) * 4 {
                return None;
            }
            for y in 0..height {
                for x in 0..width {
                    let i = ((y as usize) * (width as usize) + x as usize) * 4;
                    mark(x, y, data[i + 3]);
                }
            }
        }
        png::ColorType::GrayscaleAlpha => {
            if data.len() < (width as usize) * (height as usize) * 2 {
                return None;
            }
            for y in 0..height {
                for x in 0..width {
                    let i = ((y as usize) * (width as usize) + x as usize) * 2;
                    mark(x, y, data[i + 1]);
                }
            }
        }
        png::ColorType::Rgb | png::ColorType::Grayscale => {
            // No alpha channel: the whole image is visible.
            return Some(ImageBox { width, height, min_x: 0, min_y: 0, max_x: width - 1, max_y: height - 1 });
        }
        _ => return None,
    }

    if !found {
        return None;
    }
    Some(ImageBox { width, height, min_x, min_y, max_x, max_y })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;
    use std::path::PathBuf;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pf-preview-html-{}-{}", tag, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_png(path: &Path, width: u32, height: u32, opaque: (u32, u32, u32, u32)) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        let mut data = vec![0u8; (width * height * 4) as usize];
        let (x0, y0, x1, y1) = opaque;
        for y in y0..=y1.min(height - 1) {
            for x in x0..=x1.min(width - 1) {
                let i = ((y * width + x) * 4) as usize;
                data[i] = 255;
                data[i + 1] = 200;
                data[i + 2] = 100;
                data[i + 3] = 255;
            }
        }
        let file = File::create(path).unwrap();
        let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().unwrap();
        writer.write_image_data(&data).unwrap();
    }

    fn sample_layout() -> Value {
        json!({
            "version": 3,
            "name": "Velvet Drive",
            "renderer": "Cycles (Blender 4.5, GPU path tracing)",
            "projection": "orthographic",
            "quality": "standard",
            "canvas": { "width": 1024, "height": 750, "scale": 2.0 },
            "enclosure": { "width": 60.5, "depth": 112.0, "height": 31.0 },
            "assets": {
                "faceplate": "faceplate.png",
                "hero": "pedal-hero.png",
                "background": "background.png",
                "labels": "labels.png"
            },
            "parts": [
                {
                    "id": "drive", "type": "knob", "name": "Drive",
                    "x": 300.0, "y": 200.0, "diameterUi": 160.0, "frame": 180,
                    "filmstrip": "sprites/drive.png", "frames": 101,
                    "defaultValue": 0.58, "component": ""
                },
                {
                    "id": "level", "type": "slider", "name": "Level",
                    "x": 700.0, "y": 420.0, "width": 40.0, "frame": 160,
                    "filmstrip": "sprites/level.png", "frames": 101,
                    "defaultValue": 0.5, "component": "slidepot-60mm-alps"
                },
                {
                    "id": "status-led", "type": "led", "name": "Status LED",
                    "x": 520.0, "y": 300.0, "frame": 160,
                    "off": "sprites/status-led-off.png", "on": "sprites/status-led-on.png",
                    "defaultOn": true
                },
                {
                    "id": "switch", "type": "toggle", "name": "Switch <b>",
                    "x": 520.0, "y": 150.0, "frame": 160,
                    "off": "sprites/switch-off.png", "on": "sprites/switch-on.png",
                    "defaultOn": false
                },
                {
                    "id": "jack-in", "type": "jack", "name": "Input", "x": 512.0, "y": 50.0,
                    "side": "top", "wall": "top"
                }
            ]
        })
    }

    #[test]
    fn hit_boxes_follow_geometry_and_sprite_alpha() {
        let dir = temp_dir("hits");
        // 100x100 sprite with an opaque 20x10 rectangle at (40, 30).
        write_png(&dir.join("sprites/status-led-off.png"), 100, 100, (40, 30, 59, 39));
        let mut layout = sample_layout();
        attach_hit_boxes(&mut layout, &dir);
        let parts = layout["parts"].as_array().unwrap();

        let knob = &parts[0]["hit"];
        let knob_w = knob["w"].as_f64().unwrap();
        assert!((knob_w - 160.0 * 1.04).abs() < 0.05, "knob hit {knob_w}");
        assert!((knob["x"].as_f64().unwrap() + knob_w / 2.0 - 300.0).abs() < 0.05);

        let slider = &parts[1]["hit"];
        assert!(slider["w"].as_f64().unwrap() >= 64.0);
        assert!((slider["h"].as_f64().unwrap() - 160.0 * 0.94).abs() < 0.05);

        // LED: frame 160 over a 100px image => 1.6 logical px per pixel.
        // Opaque rect 20x10 at (40,30) => 32x16 logical, padded then min 22.
        let led = &parts[2]["hit"];
        let led_w = led["w"].as_f64().unwrap();
        let led_h = led["h"].as_f64().unwrap();
        assert!(led_w >= 22.0 && led_w < 160.0, "led hit {led}");
        assert!(led_h >= 22.0 && led_h < 160.0, "led hit {led}");
        let led_cx = led["x"].as_f64().unwrap() + led_w / 2.0;
        assert!((led_cx - 520.0).abs() < 0.5, "led center {led_cx}");
        // Missing off sprite falls back to a compact frame box.
        let toggle = &parts[3]["hit"];
        let toggle_w = toggle["w"].as_f64().unwrap();
        assert!(toggle_w >= 16.0 && toggle_w < 160.0, "toggle hit {toggle}");
        // Jacks are not interactive.
        assert!(parts[4].get("hit").is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn preview_html_embeds_layout_and_assets_safely() {
        let mut layout = sample_layout();
        layout["name"] = json!("Danger <script>alert(1)</script> & \"Pedal\"");
        layout["parts"][3]["name"] = json!("Toggle </script><img src=x onerror=alert(1)>");
        let html = render_preview_html(&layout).unwrap();

        assert!(html.starts_with("<!doctype html>"));
        assert!(html.contains(r#"id="stage""#));
        assert!(html.contains("sprites/drive.png"));
        assert!(html.contains("sprites/status-led-on.png"));
        // Title is HTML-escaped and the embedded JSON cannot break out of its script tag.
        assert!(html.contains("<title>Danger &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Pedal&quot; — Plugin preview</title>"));
        assert!(!html.contains("</script><img"));
        assert!(html.contains("\\u003c/script\\u003e\\u003cimg"));
        assert!(!html.contains("Danger <script>"));
        // Template placeholders are all replaced.
        assert!(!html.contains("__PF_TITLE__"));
        assert!(!html.contains("__PF_LAYOUT_JSON__"));
        // The page has the interactive controls and inspector, not a static screenshot.
        assert!(html.contains("filmstrip"));
        assert!(html.contains("Hover outline"));
        assert!(html.contains("id=\"hover-outline\""));
        assert!(html.contains("body.hover-outline .hotspot:hover"));
        assert!(html.contains("body.keyboard-nav .hotspot:focus-visible"));
        assert!(html.contains("Outline all"));
        assert!(html.contains("Reset all"));
        assert!(html.contains("data-row-value"));
    }

    #[test]
    fn write_preview_html_creates_the_file_in_the_export_folder() {
        let dir = temp_dir("write");
        let layout = sample_layout();
        let html = write_preview_html(&layout, &dir).unwrap();
        let written = fs::read_to_string(dir.join("preview.html")).unwrap();
        assert_eq!(written, html);
        assert!(html.contains("\"name\":\"Velvet Drive\""));
        let _ = fs::remove_dir_all(&dir);
    }
}
