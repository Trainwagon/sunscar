// hud.js — the overlay: the brass-and-sandstone dial that reads the sun, the heat gauge that pulses
// when the light is on you, the obelisk count and score, the hotbar, the prompts, and the four screens
// (title, paused, win, fail). Everything here is DOM; the game never draws its own text.
import { BLOCKS, COOL_MOSS, OBELISKS } from './config.js';

/** Seconds as m:ss. */
function clock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const TITLE_HTML = `
<div class="panel title">
  <div class="eyebrow">A voxel mesa under a lethal sun</div>
  <h1>SUNSCAR</h1>
  <p class="lede">Sunlight cooks you. Shade is the only safety — so mine the rock that shades you,
  build canopies and shadow bridges, and light the five obelisks. Every obelisk you light pushes the
  sun higher and the shadows shorter.</p>
  <div class="twist"><span class="label">The twist</span> Sun-Glass is beautiful, amber and useless as a roof: light goes straight through it.</div>
  <div class="controls">
    <div><span class="key">WASD</span> walk</div>
    <div><span class="key">Shift</span> sprint</div>
    <div><span class="key">Space</span> jump</div>
    <div><span class="key">Mouse</span> look</div>
    <div><span class="key">LMB</span> mine</div>
    <div><span class="key">RMB</span> place</div>
    <div><span class="key">1–4</span> blocks</div>
    <div><span class="key">E</span> light obelisk</div>
    <div><span class="key">Esc</span> pause</div>
  </div>
  <div class="cta">Click to step onto the mesa</div>
</div>`;

const PAUSED_HTML = `
<div class="panel small">
  <h2>PAUSED</h2>
  <p>The sun waits with you.</p>
  <div class="cta">Click to go back in</div>
</div>`;

export class Hud {
  constructor() {
    this.root = document.getElementById('hud');
    this.screenEl = document.getElementById('screen');
    this.crosshair = document.getElementById('crosshair');
    this.vignette = document.getElementById('vignette');
    this.heatFill = document.getElementById('heat-fill');
    this.heatValue = document.getElementById('heat-value');
    this.heatStatus = document.getElementById('heat-status');
    this.heatPanel = document.getElementById('heat-panel');
    this.litEl = document.getElementById('lit');
    this.scoreEl = document.getElementById('score');
    this.timeEl = document.getElementById('time');
    this.hotbarEl = document.getElementById('hotbar');
    this.promptEl = document.getElementById('prompt');
    this.toastEl = document.getElementById('toast');
    this.dial = document.getElementById('dial');
    this.dialCtx = this.dial.getContext('2d');
    this.dialLabel = document.getElementById('dial-label');
    this.screenMode = null;
    this.last = {};
    this.slots = [];
    for (let i = 0; i < 4; i += 1) {
      const el = document.createElement('div');
      el.className = 'slot';
      el.innerHTML = '<span class="num"></span><span class="count"></span><span class="name"></span>';
      this.hotbarEl.appendChild(el);
      this.slots.push({ el, num: el.children[0], count: el.children[1], name: el.children[2] });
    }
    this.toastTimer = 0;
    this.pulse = 0;
  }

  /** The play HUD and the crosshair live only while a run is being played. */
  setVisible(playing) {
    this.root.hidden = !playing;
    this.crosshair.hidden = !playing;
    if (!playing) this.vignette.style.opacity = '0';
  }

  /** Show one screen (title, paused, won, fail) or none. */
  setScreen(mode, data = {}) {
    this.screenMode = mode;
    if (mode === null) {
      this.screenEl.hidden = true;
      this.screenEl.innerHTML = '';
      return;
    }
    this.screenEl.hidden = false;
    if (mode === 'title') {
      this.screenEl.innerHTML = TITLE_HTML;
    } else if (mode === 'paused') {
      this.screenEl.innerHTML = PAUSED_HTML;
    } else if (mode === 'won') {
      this.screenEl.innerHTML = `
        <div class="panel small win">
          <div class="eyebrow">All five obelisks hold the sky</div>
          <h2>THE MESA IS YOURS</h2>
          <div class="tally">
            <div><span class="label">Score</span><span class="value">${data.score ?? 0}</span></div>
            <div><span class="label">Time</span><span class="value">${clock(data.time ?? 0)}</span></div>
            <div><span class="label">Cool-Moss</span><span class="value">${data.moss ?? 0}</span></div>
            <div><span class="label">Obelisks</span><span class="value">${data.lit ?? 0}/${OBELISKS}</span></div>
          </div>
          <p>The sun stands high, but it no longer has you.</p>
          <button class="restart" type="button">Run the mesa again<span class="hint">R</span></button>
        </div>`;
    } else if (mode === 'fail') {
      const sunstroke = data.reason === 'sunstroke';
      this.screenEl.innerHTML = `
        <div class="panel small fail">
          <div class="eyebrow">${sunstroke ? 'Your skin gave out' : 'The floor was not there'}</div>
          <h2>${sunstroke ? 'SUNSTROKE' : 'SWALLOWED BY THE CANYON'}</h2>
          <div class="tally">
            <div><span class="label">Score</span><span class="value">${data.score ?? 0}</span></div>
            <div><span class="label">Obelisks</span><span class="value">${data.lit ?? 0}/${OBELISKS}</span></div>
            <div><span class="label">Time</span><span class="value">${clock(data.time ?? 0)}</span></div>
          </div>
          <p>${sunstroke ? 'Shade, basalt, moss — the mesa offered all three.' : 'Watch the lip of a chasm; it is a long way down.'}</p>
          <button class="restart" type="button">Run the mesa again<span class="hint">R</span></button>
        </div>`;
    }
  }

  /** One line of news, held for a moment and then gone. */
  toast(text) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    this.toastTimer = 2.4;
  }

  /** The numbers the run is measured by, and the gauge that says whether you are cooking. */
  update(state) {
    if (this.root.hidden) return;
    const heat = Math.round(state.heat);
    if (this.last.heat !== heat) {
      this.heatFill.style.width = `${heat}%`;
      this.heatValue.textContent = `${heat}%`;
      this.heatFill.style.background = heat > 70
        ? 'linear-gradient(90deg, #ff9a3d, #ff5c33)'
        : 'linear-gradient(90deg, #b8863f, #ffc266)';
      this.last.heat = heat;
    }
    this.heatPanel.classList.toggle('pulse', state.rate > 0 && heat > 60);
    if (this.last.status !== state.status) {
      this.heatStatus.textContent = state.status;
      this.heatStatus.className = state.rate > 0 ? 'state hot' : 'state cool';
      this.last.status = state.status;
    }
    if (this.last.lit !== state.lit) {
      this.litEl.textContent = String(state.lit);
      this.last.lit = state.lit;
    }
    if (this.last.score !== state.score) {
      this.scoreEl.textContent = String(state.score);
      this.last.score = state.score;
    }
    const time = clock(state.time);
    if (this.last.time !== time) {
      this.timeEl.textContent = time;
      this.last.time = time;
    }
    const counts = [0, 1, 2, 3].map((i) => state.inventory[state.slots[i]] ?? 0).join(',') + `#${state.slot}`;
    if (this.last.counts !== counts) {
      for (let i = 0; i < 4; i += 1) {
        const slot = this.slots[i];
        const id = state.slots[i];
        slot.num.textContent = String(i + 1);
        slot.count.textContent = String(state.inventory[id] ?? 0);
        slot.name.textContent = BLOCKS[id].name;
        slot.el.classList.toggle('sel', i === state.slot);
        slot.el.classList.toggle('moss', id === COOL_MOSS);
        slot.el.style.setProperty('--chip', BLOCKS[id].color.map((c) => Math.round(c * 255)).join(', '));
      }
      this.last.counts = counts;
    }
    if (this.last.prompt !== state.prompt) {
      this.promptEl.hidden = !state.prompt;
      this.promptEl.textContent = state.prompt ?? '';
      this.last.prompt = state.prompt;
    }
    // The edge of the screen: amber when the light is on you, teal when something cools you.
    if (state.rate > 0) {
      const strength = Math.min(1, Math.max(0, (heat - 25) / 70));
      this.vignette.style.background = `radial-gradient(ellipse at center, rgba(255,120,40,0) 42%, rgba(255,96,30,${0.55 * strength}) 100%)`;
      this.vignette.style.opacity = String(0.35 + strength * 0.65);
    } else if (state.moss > 0 || state.rate < -20) {
      this.vignette.style.background = 'radial-gradient(ellipse at center, rgba(60,240,210,0) 48%, rgba(46,226,200,0.32) 100%)';
      this.vignette.style.opacity = '0.8';
    } else {
      this.vignette.style.background = 'radial-gradient(ellipse at center, rgba(60,240,210,0) 55%, rgba(46,226,200,0.2) 100%)';
      this.vignette.style.opacity = '0.45';
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= state.dt ?? 0.016;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('on');
    }
  }

  /** The arc dial: where the sun is, and where it will be a moment from now. */
  drawDial(sun) {
    const ctx = this.dialCtx;
    const w = this.dial.width;
    const h = this.dial.height;
    const cx = w / 2;
    const cy = h - 20;
    const rx = w / 2 - 16;
    const ry = h - 46;
    ctx.clearRect(0, 0, w, h);
    // the horizon
    ctx.strokeStyle = 'rgba(224, 176, 112, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(10, cy + 0.5);
    ctx.lineTo(w - 10, cy + 0.5);
    ctx.stroke();
    // the arc of the day, brighter while the sun is on it
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2);
    ctx.strokeStyle = sun.night ? 'rgba(126, 156, 208, 0.45)' : 'rgba(236, 186, 116, 0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    // ticks where each obelisk pushes the sun
    ctx.fillStyle = 'rgba(224, 176, 112, 0.3)';
    for (let i = 0; i < 5; i += 1) {
      const a = Math.PI + ((i + 1) / 6) * Math.PI;
      const x = cx + Math.cos(a) * rx;
      const y = cy + Math.sin(a) * ry;
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    const dot = (u, color, radius, hollow) => {
      const a = Math.PI + Math.min(1, Math.max(0, u)) * Math.PI;
      const x = cx + Math.cos(a) * rx;
      const y = cy + Math.sin(a) * ry;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      if (hollow) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, radius * 2.1, 0, Math.PI * 2);
        ctx.fillStyle = color.replace('1)', '0.18)');
        ctx.fill();
      }
    };
    const progress = sun.night ? 1 : sun.progress;
    dot(progress, sun.night ? 'rgba(126,156,208,1)' : 'rgba(255,214,140,1)', 4.5, false);
    if (!sun.night) dot(progress + 0.07, 'rgba(95, 230, 205, 0.9)', 2.6, true);
    // labels
    this.dialLabel.textContent = sun.night ? 'NIGHT — no heat, slow cooling' : 'DAY — the light burns';
    this.dialLabel.className = sun.night ? 'label night' : 'label';
  }
}
