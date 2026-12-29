// Efeitos do VIRA!: cartas voando, viradas, carimbos, confete e sons sintetizados.
const FX = (() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const layer = document.createElement('div');
  layer.className = 'fx-layer';
  document.body.appendChild(layer);

  const center = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const cardSize = () => {
    const probe = document.querySelector('#deck') || document.querySelector('.card');
    const r = probe ? probe.getBoundingClientRect() : { width: 70, height: 100 };
    return { w: r.width, h: r.height };
  };

  // Faz uma carta voar de `from` até `to` (retângulos), opcionalmente virando.
  // face: elemento da frente (ou null para só o verso). flip: começa de costas e vira no caminho.
  function fly({ from, to, face = null, flip = false, dur = 460, delay = 0, endRot = 0, scaleTo = 1, glow = null, arc = -60 }) {
    if (reduced) dur = Math.min(dur, 200);
    const { w, h } = cardSize();
    const a = center(from), b = center(to);
    const el = document.createElement('div');
    el.className = 'fly';
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    el.style.left = (a.x - w / 2) + 'px';
    el.style.top = (a.y - h / 2) + 'px';
    if (glow) el.style.setProperty('--glow', glow);
    const inner = document.createElement('div');
    inner.className = 'fly-inner';
    const back = document.createElement('div');
    back.className = 'card back fly-back';
    back.innerHTML = '<span class="back-logo">VIRA!</span>';
    inner.appendChild(back);
    if (face) {
      face.classList.add('fly-front');
      inner.appendChild(face);
    }
    el.appendChild(inner);
    layer.appendChild(el);

    const dx = b.x - a.x, dy = b.y - a.y;
    const startRot = (Math.random() - 0.5) * 20;
    const showFront = face && !flip;
    inner.style.transform = showFront ? 'rotateY(0deg)' : 'rotateY(180deg)';
    const midScale = 1.12;
    const moving = el.animate([
      { transform: `translate(0,0) rotate(${startRot}deg) scale(.9)`, opacity: 0.0 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 + arc}px) rotate(${(startRot + endRot) / 2 + 8}deg) scale(${midScale})`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${endRot}deg) scale(${scaleTo})`, opacity: 1 },
    ], { duration: dur, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
    if (face && flip) {
      inner.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }],
        { duration: dur * 0.7, delay: delay + dur * 0.2, easing: 'ease-in-out', fill: 'both' });
    }
    return moving.finished.then(() => el.remove(), () => el.remove());
  }

  // Texto/selo que aparece sobre um elemento (ex.: "+4", "⊘", "Passou")
  function stamp(rect, text, cls = '') {
    const s = document.createElement('div');
    s.className = 'stamp ' + cls;
    s.textContent = text;
    const c = center(rect);
    s.style.left = c.x + 'px';
    s.style.top = c.y + 'px';
    layer.appendChild(s);
    setTimeout(() => s.remove(), 1300);
  }

  function shake(el) {
    if (!el || reduced) return;
    el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' },
      { transform: 'translateX(-4px)' }, { transform: 'translateX(0)' }], { duration: 380 });
  }

  // onda de cor saindo da pilha quando a cor muda
  function ripple(rect, color) {
    const r = document.createElement('div');
    r.className = 'ripple';
    const c = center(rect);
    r.style.left = c.x + 'px';
    r.style.top = c.y + 'px';
    r.style.setProperty('--rc', color);
    layer.appendChild(r);
    setTimeout(() => r.remove(), 900);
  }

  // ---------- confete ----------
  function confetti(ms = 3200) {
    if (reduced) return;
    const cv = document.createElement('canvas');
    cv.className = 'confetti';
    const dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    layer.appendChild(cv);
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    const colors = ['#e53935', '#1e6fd9', '#2e9e48', '#f2b705', '#ffffff', '#ffcf4a'];
    const parts = Array.from({ length: 180 }, (_, i) => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 80,
      y: innerHeight * 0.45,
      vx: (Math.random() - 0.5) * 16,
      vy: -Math.random() * 16 - 6,
      w: 6 + Math.random() * 6, h: 8 + Math.random() * 10,
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
      c: colors[i % colors.length],
    }));
    const t0 = performance.now();
    (function frame(t) {
      const k = (t - t0) / ms;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of parts) {
        p.vy += 0.38; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - k * k);
        ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
        ctx.restore();
      }
      if (k < 1) requestAnimationFrame(frame); else cv.remove();
    })(t0);
  }

  // ---------- sons (sintetizados, sem arquivos) ----------
  let ac = null;
  let muted = localStorage.getItem('vira-mute') === '1';
  function audio() {
    if (muted) return null;
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  ['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => audio(), { once: true }));

  function noise(dur, freq, gain = 0.25, q = 1.2, when = 0) {
    const a = audio(); if (!a) return;
    const len = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const src = a.createBufferSource(); src.buffer = buf;
    const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = a.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(a.destination);
    src.start(a.currentTime + when);
  }
  function tone(freq, dur, type = 'sine', gain = 0.15, when = 0, slideTo = null) {
    const a = audio(); if (!a) return;
    const o = a.createOscillator(); o.type = type;
    const g = a.createGain();
    const t = a.currentTime + when;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }
  const sounds = {
    card: () => noise(0.07, 2400, 0.35, 0.8),
    draw: () => noise(0.09, 1300, 0.25, 1),
    deal: () => noise(0.05, 3000, 0.18, 0.7),
    shuffle: () => { for (let i = 0; i < 8; i++) noise(0.05, 2000 + i * 120, 0.15, 0.7, i * 0.045); },
    turn: () => { tone(880, 0.18, 'sine', 0.12); tone(1320, 0.25, 'sine', 0.09, 0.09); },
    vira: () => { tone(523, 0.3, 'triangle', 0.14); tone(659, 0.3, 'triangle', 0.12, 0.06); tone(784, 0.45, 'triangle', 0.12, 0.12); },
    bad: () => { tone(220, 0.25, 'sawtooth', 0.07, 0, 140); },
    skip: () => { tone(600, 0.12, 'square', 0.06, 0, 300); },
    reverse: () => { tone(400, 0.18, 'triangle', 0.1, 0, 800); tone(800, 0.18, 'triangle', 0.1, 0.16, 400); },
    swap: () => { noise(0.35, 900, 0.2, 0.5); tone(300, 0.35, 'sine', 0.06, 0, 900); },
    wild: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'sine', 0.08, i * 0.05)); },
    win: () => { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.35, 'triangle', 0.12, i * 0.11)); },
    lose: () => { [392, 330, 262].forEach((f, i) => tone(f, 0.35, 'triangle', 0.09, i * 0.15)); },
  };
  let lastPlay = {};
  function sound(name) {
    const now = performance.now();
    if (lastPlay[name] && now - lastPlay[name] < 40) return; // evita estourar com muitas cartas
    lastPlay[name] = now;
    try { sounds[name] && sounds[name](); } catch {}
  }
  function setMuted(m) { muted = m; localStorage.setItem('vira-mute', m ? '1' : '0'); }

  return { fly, stamp, shake, ripple, confetti, sound, wait, setMuted, isMuted: () => muted, reduced };
})();
