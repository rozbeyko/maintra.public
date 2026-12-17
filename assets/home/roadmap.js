// The roadmap's drive (roadmap.html). Scrolling moves a camera up the road: it pulls back while
// travelling between two milestones and closes in on each, the card beside it telling what it
// is. The milestones and their places on the road come from #rm-data (tools/genroadmap.mjs).
//
// Two views of the same drive. Where WebGL is there, roadmap3d.js: real mountains, the road
// cut into them, the camera flying along it. Where it is not, the map's own SVG, the camera
// being its viewBox. With reduced motion neither moves: the SVG stays a still picture of the
// whole road, its pins leading to the list below; without JavaScript it is that picture with no
// pins. The words are always in the list.
//
// This file is the drive itself (the scroll, the card, the stages, the overview) and the SVG
// view; a view only has to place its camera for a state and lead its pins to go().

const $ = (s, el = document) => el.querySelector(s);
const drive = $('.rm-drive');
const data = JSON.parse($('#rm-data')?.textContent || 'null');
const svg = $('.rm-svg');
const road = $('#rm-road');
const W = 2400;
const H = 3200;
const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));

if (drive && data && svg && road) main();

async function main() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stops = data.stops;
  let n = 0;
  for (const s of stops) {
    const edge = s.stage === 'start' || s.stage === 'end';
    s.n = edge ? 0 : ++n;
    s.label = s.stage === 'start' ? '2.0' : s.stage === 'end' ? '▲' : String(n).padStart(2, '0');
  }
  let go = () => {};
  const ctx = { stage: $('.rm-stage'), data, stops, onPin: (i) => go(i) };

  // still: the whole road, pins to the list
  if (reduce) {
    const v = svgView(ctx);
    v.still();
    go = (i) => {
      const s = stops[i];
      document.getElementById(s.stage === 'start' || s.stage === 'end' ? 'rm-list' : `m-${s.id}`)?.scrollIntoView({ block: 'center' });
    };
    return;
  }

  document.documentElement.classList.add('rm-live');
  let view = null;
  if (webgl()) {
    // the SVG map stays out of sight while the mountains load
    document.documentElement.classList.add('rm-3d');
    try {
      const { road3d } = await import('./roadmap3d.js?v=d94415f2');
      view = road3d(ctx);
    } catch (e) {
      console.warn('roadmap: no 3D, the map instead', e);
      document.documentElement.classList.remove('rm-3d');
      view = null;
    }
  }
  view ??= svgView(ctx);
  go = drivePage(ctx, view);
}

function webgl() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch (e) {
    return false;
  }
}

// ------------------------------------------------------------------ the drive
// The scroll position as a state for the view: the whole map, the way in from it to where the
// reader is, or a point on the road (f, a share of its length) with how far the camera has
// pulled back to travel (lift, 0 at a milestone, 1 halfway to the next).
function drivePage({ stage, data, stops }, view) {
  const N = stops.length;
  const card = $('.rm-card');
  const chip = $('.rm-chip', card);
  const count = $('.rm-count', card);
  const title = $('.rm-title', card);
  const body = $('.rm-body', card);
  const link = $('.rm-link', card);
  const prev = $('.rm-prev', card);
  const next = $('.rm-next', card);
  const over = $('.rm-over');
  const hint = $('.rm-hint');
  const rail = [...document.querySelectorAll('.rm-rail li')];
  const total = stops.filter((s) => s.n).length;
  const stageIx = Object.fromEntries(data.stages.map((s, i) => [s.id, i]));

  const PER = 0.7; // screens of scrolling from one milestone to the next
  const measure = () => {
    drive.style.height = `${Math.round(innerHeight * (N * PER + 1))}px`;
    view.resize();
  };
  measure();

  // 0 → the whole map, 1 → the start, k + 1 → stop k
  const progress = () => {
    const r = drive.getBoundingClientRect();
    return clamp01(-r.top / (r.height - innerHeight)) * N;
  };
  let overview = false;
  function state(u) {
    if (overview) return { kind: 'over', active: -1 };
    if (u < 1) {
      const g = ease(clamp01(u));
      return { kind: 'intro', g, f: stops[0].f * g, active: g > 0.6 ? 0 : -1 };
    }
    const i = Math.min(Math.floor(u) - 1, N - 2);
    // a short pause at each milestone, a steady drive between them
    const g = ease(clamp01((clamp01(u - 1 - i) - 0.1) / 0.8));
    return { kind: 'road', i, g, lift: Math.sin(Math.PI * g), f: stops[i].f + (stops[i + 1].f - stops[i].f) * g, active: g < 0.5 ? i : i + 1 };
  }

  // ------------------------------------------------------------ the card
  let shown = -2;
  let swapT = 0;
  function show(i) {
    if (i === shown) return;
    const first = shown === -2;
    shown = i;
    view.active(i);
    card.classList.toggle('away', i < 0);
    prev.disabled = i <= 0;
    next.disabled = i >= N - 1;
    const st = i >= 0 ? stops[i].stage : 'start';
    const si = stageIx[st] ?? (st === 'end' ? rail.length : -1);
    rail.forEach((li, k) => {
      li.classList.toggle('on', k === si);
      li.classList.toggle('done', k < si);
    });
    if (i < 0) return;
    const fill = () => {
      const s = stops[i];
      card.dataset.stage = s.stage;
      chip.textContent = s.chip;
      count.textContent = s.n ? `${String(s.n).padStart(2, '0')} ${data.ui.of} ${total}` : '';
      title.textContent = s.title;
      body.textContent = s.body;
      link.hidden = !s.href;
      if (s.href) {
        link.href = s.href;
        link.textContent = s.link;
      }
      card.classList.remove('swap');
    };
    clearTimeout(swapT);
    if (first) fill();
    else {
      card.classList.add('swap');
      swapT = setTimeout(fill, 170);
    }
  }

  // ------------------------------------------------------------ the tour
  // While the whole map is in view (before the drive, or by the button), the milestones are
  // shown one by one where they stand: a plate tied to the point, with what it is, and a way to
  // drive there. A tap on a point shows its plate at once; scrolling into the drive ends it.
  const call = document.createElement('div');
  call.className = 'rm-call';
  call.setAttribute('aria-hidden', 'true');
  call.innerHTML = '<i class="rm-stem"></i><div class="rm-plate"><p class="rm-meta"><span class="rm-chip"></span><span class="rm-count"></span></p><h3 class="rm-ctitle"></h3><p class="rm-cbody"></p><button class="rm-go" type="button"></button></div>';
  stage.appendChild(call);
  const plate = $('.rm-plate', call);
  const stem = $('.rm-stem', call);
  const goBtn = $('.rm-go', call);
  goBtn.textContent = data.ui.drive;
  goBtn.tabIndex = -1;
  const EVERY = 3800;
  let touring = false;
  let tourI = 0;
  let tourT = 0;
  let tourRaf = 0;
  function tourTo(i) {
    tourI = i;
    const s = stops[i];
    call.classList.add('swap');
    setTimeout(() => {
      call.dataset.stage = s.stage;
      $('.rm-chip', call).textContent = s.chip;
      $('.rm-count', call).textContent = s.n ? `${String(s.n).padStart(2, '0')} ${data.ui.of} ${total}` : '';
      $('.rm-ctitle', call).textContent = s.title;
      $('.rm-cbody', call).textContent = s.body;
      call.classList.remove('swap');
    }, touring ? 180 : 0);
    view.active(i);
  }
  const tick = () => {
    clearTimeout(tourT);
    tourT = setTimeout(() => {
      tourTo((tourI + 1) % N);
      tick();
    }, EVERY);
  };
  // the plate above its point, or under it in the upper half; the stem from one to the other
  const placeCall = () => {
    tourRaf = touring ? requestAnimationFrame(placeCall) : 0;
    const p = view.screen(tourI);
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const pw = plate.offsetWidth;
    const ph = plate.offsetHeight;
    call.classList.toggle('off', !p.visible);
    if (!p.visible) return;
    const top0 = 64 + 64;
    // on a phone the plate would cover the points around its own: it keeps to the edge away
    // from its point instead, and the stem reaches across
    const narrow = sw < 760;
    const above = narrow ? p.y > sh * 0.5 : p.y - 40 - ph > top0;
    const y = narrow ? (above ? top0 : sh - ph - 12) : above ? p.y - 40 - ph : p.y + 40;
    const x = Math.max(12, Math.min(sw - pw - 12, p.x - pw / 2));
    plate.style.transform = `translate3d(${x.toFixed(1)}px, ${Math.min(y, sh - ph - 12).toFixed(1)}px, 0)`;
    const a = above ? y + ph : p.y + 18;
    const b = above ? p.y - 18 : y;
    stem.style.transform = `translate3d(${p.x.toFixed(1)}px, ${a.toFixed(1)}px, 0) scaleY(${Math.max(0, b - a).toFixed(1)})`;
  };
  function tour(on) {
    if (on === touring) return;
    touring = on;
    call.classList.toggle('in', on);
    goBtn.tabIndex = on ? 0 : -1;
    if (on) {
      tourTo(tourI);
      tick();
      if (!tourRaf) placeCall();
    } else {
      clearTimeout(tourT);
      view.active(shown);
    }
  }
  goBtn.addEventListener('click', () => go(tourI));

  let overAt = 0;
  const onScroll = () => {
    if (overview && Math.abs(scrollY - overAt) > 40) setOverview(false);
    const u = progress();
    const st = state(u);
    view.set(st);
    show(st.active);
    hint.classList.toggle('gone', u > 0.15);
    tour(overview || u < 0.1);
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => {
    measure();
    onScroll();
  });

  // to a stop: the scroll position where the camera rests on it
  function go(i) {
    if (overview) setOverview(false);
    const r = drive.getBoundingClientRect();
    scrollTo({ top: scrollY + r.top + ((i + 1) / N) * (r.height - innerHeight) + 1, behavior: 'smooth' });
  }
  prev.addEventListener('click', () => go(Math.max(0, shown - 1)));
  next.addEventListener('click', () => go(Math.min(N - 1, shown + 1)));

  function setOverview(on) {
    overview = on;
    overAt = scrollY;
    over.textContent = on ? over.dataset.back : over.dataset.over;
    over.setAttribute('aria-pressed', String(on));
    const st = state(progress());
    view.set(st);
    show(st.active);
    tour(on || progress() < 0.1);
  }
  over.addEventListener('click', () => setOverview(!overview));

  view.set(state(progress()), true);
  onScroll();
  // a point on the whole map shows its plate; on the road, it drives there
  return (i) => {
    if (touring) {
      tourTo(i);
      tick();
    } else go(i);
  };
}

// ------------------------------------------------------------------ the SVG view
// The camera is the map's viewBox, so the lines stay sharp at every zoom.
function svgView({ stage, stops, onPin }) {
  const NS = 'http://www.w3.org/2000/svg';
  const L = road.getTotalLength();
  const at = (len) => road.getPointAtLength(Math.max(0, Math.min(L, len)));
  const tangent = (len) => {
    const a = at(len - 4);
    const b = at(len + 4);
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  };
  const el = (name, attrs = {}, parent) => {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const OCT = 'M-6,-14.5H6L14.5,-6V6L6,14.5H-6L-14.5,6V-6Z';

  // the pins: an octagon with its number, and a sign with its name
  const pins = stops.map((s, i) => {
    s.len = s.f * L;
    const p = at(s.len);
    s.x = p.x;
    s.y = p.y;
    const g = el('g', { class: `rm-pin ${s.stage}`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})` }, $('#rm-pins'));
    const pz = el('g', { class: 'pz' }, g);
    el('path', { class: 'ring', d: OCT }, pz);
    el('path', { class: 'oct', d: OCT }, pz);
    el('text', { class: 'num' }, pz).textContent = s.label;
    // the sign stands on the side away from the middle of the map, so it rarely covers the road
    const sign = el('g', { class: 'sign' }, pz);
    const rect = el('rect', { y: -16, height: 32 }, sign);
    const text = el('text', {}, sign);
    text.textContent = s.title;
    s.sign = { rect, text, left: p.x > W * 0.56 };
    g.addEventListener('click', () => onPin(i));
    return g;
  });
  // signs sized to their words once the font is in: beside the pin, or on a phone, where
  // neither side has the room, under it
  let under = false;
  const sizeSigns = () => {
    for (const s of stops) {
      const w = s.sign.text.getComputedTextLength() + 24;
      const x = under ? -w / 2 : s.sign.left ? -24 - w : 24;
      const y = under ? 40 : 0;
      s.sign.rect.setAttribute('width', w.toFixed(1));
      s.sign.rect.setAttribute('x', x.toFixed(1));
      s.sign.rect.setAttribute('y', String(y - 16));
      s.sign.text.setAttribute('x', (x + 12).toFixed(1));
      s.sign.text.setAttribute('y', String(y));
    }
  };
  sizeSigns();
  document.fonts?.ready.then(sizeSigns);

  const mist = $('.rm-mist');
  const driven = $('#rm-driven');
  const car = $('#rm-car');
  driven.style.strokeDasharray = `${L} ${L}`;

  let sw = 0, sh = 0, sClose = 1, sFit = 1, fx = 0.5, fy = 0.5;
  const resize = () => {
    const r = stage.getBoundingClientRect();
    sw = r.width;
    sh = r.height;
    const phone = sw < 760;
    sClose = phone ? sw / 560 : Math.min(sw / 1050, sh / 640);
    sFit = Math.min(sw / W, sh / H) * 0.94;
    fx = phone ? 0.5 : 0.6;
    fy = phone ? 0.3 : 0.42;
    svg.style.setProperty('--k', String(1 / sClose));
    if (under !== phone) {
      under = phone;
      sizeSigns();
    }
  };

  // the camera a state asks for
  const want = (st) => {
    if (st.kind === 'over') return { cam: { x: W / 2, y: H / 2, s: sFit, fx: 0.5, fy: 0.5 }, len: null };
    if (st.kind === 'intro') {
      const s0 = stops[0];
      const g = st.g;
      return {
        cam: {
          x: W / 2 + (s0.x - W / 2) * g,
          y: H / 2 + (s0.y - H / 2) * g,
          s: Math.exp(Math.log(sFit) + (Math.log(sClose) - Math.log(sFit)) * g),
          fx: 0.5 + (fx - 0.5) * g,
          fy: 0.5 + (fy - 0.5) * g,
        },
        len: st.f * L,
      };
    }
    const p = at(st.f * L);
    return { cam: { x: p.x, y: p.y, s: sClose * (1 - 0.45 * st.lift), fx, fy }, len: st.f * L };
  };

  const apply = (c) => {
    const vw = sw / c.s;
    const vh = sh / c.s;
    vb = { x: c.x - c.fx * vw, y: c.y - c.fy * vh, w: vw, h: vh };
    svg.setAttribute('viewBox', `${vb.x.toFixed(2)} ${vb.y.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
    svg.classList.toggle('far', c.s < sClose * 0.5);
    // the fog lies over the top of the map (y under 1100), and only from close up
    mist.style.opacity = String(Math.max(0, Math.min(0.85, (1150 - c.y) / 700)) * Math.min(1, c.s / sClose));
  };

  let vb = { x: 0, y: 0, w: W, h: H };
  let target = null;
  let cur = null;
  let carLen = 0;
  let last = 0;
  let raf = 0;
  const tick = (now) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = target.cam;
    const a = 1 - Math.exp(-dt * 7);
    let moving = false;
    for (const k of ['x', 'y', 'fx', 'fy']) {
      cur[k] += (t[k] - cur[k]) * a;
      if (Math.abs(t[k] - cur[k]) > (k[0] === 'f' ? 0.0005 : 0.3)) moving = true;
    }
    const ls = Math.log(cur.s) + (Math.log(t.s) - Math.log(cur.s)) * a;
    if (Math.abs(ls - Math.log(t.s)) > 0.001) moving = true;
    cur.s = Math.exp(ls);
    apply(cur);
    if (target.len !== null) {
      carLen += (target.len - carLen) * a;
      if (Math.abs(target.len - carLen) > 0.5) moving = true;
      const p = at(carLen);
      const tg = tangent(carLen);
      car.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${((Math.atan2(tg.y, tg.x) * 180) / Math.PI + 90).toFixed(1)}) scale(${(1 / sClose).toFixed(3)})`);
      driven.style.strokeDashoffset = String(L - carLen);
    }
    if (moving) raf = requestAnimationFrame(tick);
  };

  return {
    resize,
    set(st, jump) {
      target = want(st);
      if (!cur || jump) {
        cur = { ...target.cam };
        apply(cur);
      }
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    },
    active(i) {
      pins.forEach((p, k) => p.classList.toggle('on', k === i));
    },
    screen(i) {
      const s = stops[i];
      return { x: ((s.x - vb.x) / vb.w) * sw, y: ((s.y - vb.y) / vb.h) * sh, visible: true };
    },
    still() {
      svg.classList.add('far');
      svg.style.setProperty('--k', String(W / svg.getBoundingClientRect().width / 1.6));
    },
  };
}
