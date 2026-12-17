// The roadmap's drive (roadmap.html). Scrolling moves a camera up the road: it pulls back while
// travelling between two milestones and closes in on each, the card beside it telling what it
// is. The camera is the map's viewBox, so the lines stay sharp at every zoom.
//
// With reduced motion the map stays a still picture of the whole road, its pins leading to the
// list below; without JavaScript it is that picture with no pins. The words are always in the
// list. The milestones and their places on the road come from #rm-data (tools/genroadmap.mjs).

const $ = (s, el = document) => el.querySelector(s);
const drive = $('.rm-drive');
const data = JSON.parse($('#rm-data')?.textContent || 'null');
const svg = $('.rm-svg');
const road = $('#rm-road');

if (drive && data && svg && road) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 2400;
  const H = 3200;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stops = data.stops;
  const N = stops.length;
  const L = road.getTotalLength();
  const at = (len) => road.getPointAtLength(Math.max(0, Math.min(L, len)));
  const tangent = (len) => {
    const a = at(len - 4);
    const b = at(len + 4);
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  };
  const el = (name, attrs = {}, parent) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const OCT = 'M-6,-14.5H6L14.5,-6V6L6,14.5H-6L-14.5,6V-6Z';

  // ------------------------------------------------------------ the pins
  // a pin leads to its milestone: on the road when it moves, in the list when it stands still
  let onPin = () => {};
  let n = 0;
  const pins = stops.map((s, i) => {
    s.len = s.f * L;
    const p = at(s.len);
    s.x = p.x;
    s.y = p.y;
    const g = el('g', { class: `rm-pin ${s.stage}`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})` }, $('#rm-pins'));
    const pz = el('g', { class: 'pz' }, g);
    el('path', { class: 'ring', d: OCT }, pz);
    el('path', { class: 'oct', d: OCT }, pz);
    const num = el('text', { class: 'num' }, pz);
    num.textContent = s.stage === 'start' ? '2.0' : s.stage === 'end' ? '▲' : String(++n).padStart(2, '0');
    s.n = s.stage === 'start' || s.stage === 'end' ? 0 : n;
    // the sign stands on the side away from the middle of the map, so it rarely covers the road
    const sign = el('g', { class: 'sign' }, pz);
    const rect = el('rect', { y: -16, height: 32 }, sign);
    const text = el('text', {}, sign);
    text.textContent = s.title;
    s.sign = { sign, rect, text, left: p.x > W * 0.56 };
    g.addEventListener('click', () => onPin(i));
    return g;
  });
  // signs sized to their words once the font is in
  // beside the pin, or on a phone, where neither side has the room, under it
  let under = false;
  const sizeSigns = () => {
    for (const s of stops) {
      const w = s.sign.text.getComputedTextLength() + 24;
      s.sign.rect.setAttribute('width', w.toFixed(1));
      const x = under ? -w / 2 : s.sign.left ? -24 - w : 24;
      const y = under ? 40 : 0;
      s.sign.rect.setAttribute('x', x.toFixed(1));
      s.sign.rect.setAttribute('y', String(y - 16));
      s.sign.text.setAttribute('x', (x + 12).toFixed(1));
      s.sign.text.setAttribute('y', String(y));
    }
  };
  sizeSigns();
  document.fonts?.ready.then(sizeSigns);

  // ------------------------------------------- still: the whole road, pins to the list
  if (reduce) {
    svg.classList.add('far');
    svg.style.setProperty('--k', String(W / svg.getBoundingClientRect().width / 1.6));
    onPin = (i) => {
      const s = stops[i];
      const t = document.getElementById(s.stage === 'start' || s.stage === 'end' ? 'rm-list' : `m-${s.id}`);
      t?.scrollIntoView({ block: 'center' });
    };
  } else {
    live();
  }

  function live() {
    document.documentElement.classList.add('rm-live');
    const stage = $('.rm-stage');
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
    const mist = $('.rm-mist');
    const driven = $('#rm-driven');
    const car = $('#rm-car');
    const total = stops.filter((s) => s.n).length;
    const stageIx = Object.fromEntries(data.stages.map((s, i) => [s.id, i]));
    driven.style.strokeDasharray = `${L} ${L}`;

    // how close the camera comes, and where on the screen the road's point sits
    const PER = 0.7; // screens of scrolling from one milestone to the next
    let sw = 0, sh = 0, sClose = 1, sFit = 1, fx = 0.5, fy = 0.5, phone = false;
    const measure = () => {
      const r = stage.getBoundingClientRect();
      sw = r.width;
      sh = r.height;
      phone = sw < 760;
      sClose = phone ? sw / 560 : Math.min(sw / 1050, sh / 640);
      sFit = Math.min(sw / W, sh / H) * 0.94;
      fx = phone ? 0.5 : 0.6;
      fy = phone ? 0.3 : 0.42;
      svg.style.setProperty('--k', String(1 / sClose));
      if (under !== phone) {
        under = phone;
        sizeSigns();
      }
      drive.style.height = `${Math.round(innerHeight * (N * PER + 1))}px`;
    };
    measure();

    // where the scroll is: 0 → the whole map, 1 → the start, k + 1 → stop k
    const progress = () => {
      const r = drive.getBoundingClientRect();
      const range = r.height - innerHeight;
      return Math.max(0, Math.min(1, -r.top / range)) * N;
    };
    const ease = (t) => t * t * (3 - 2 * t);
    const clamp01 = (t) => Math.max(0, Math.min(1, t));
    const fit = { x: W / 2, y: H / 2, s: sFit, fx: 0.5, fy: 0.5 };

    // the camera the scroll asks for, and which stop is in front of it
    let overview = false;
    function want(u) {
      if (overview) return { cam: { x: W / 2, y: H / 2, s: sFit, fx: 0.5, fy: 0.5 }, len: null, active: -1 };
      if (u < 1) {
        const g = ease(clamp01(u));
        const s0 = stops[0];
        return {
          cam: {
            x: W / 2 + (s0.x - W / 2) * g,
            y: H / 2 + (s0.y - H / 2) * g,
            s: Math.exp(Math.log(sFit) + (Math.log(sClose) - Math.log(sFit)) * g),
            fx: 0.5 + (fx - 0.5) * g,
            fy: 0.5 + (fy - 0.5) * g,
          },
          len: s0.len * g,
          active: g > 0.6 ? 0 : -1,
        };
      }
      const i = Math.min(Math.floor(u) - 1, N - 2);
      const f = clamp01(u - 1 - i);
      // a pause at each milestone, a drive between them
      const g = ease(clamp01((f - 0.22) / 0.56));
      const len = stops[i].len + (stops[i + 1].len - stops[i].len) * g;
      const p = at(len);
      return { cam: { x: p.x, y: p.y, s: sClose * (1 - 0.45 * Math.sin(Math.PI * g)), fx, fy }, len, active: g < 0.5 ? i : i + 1 };
    }

    // ------------------------------------------------------------ the card
    let shown = -2;
    let swapT = 0;
    function show(i) {
      if (i === shown) return;
      const first = shown === -2;
      shown = i;
      pins.forEach((p, k) => p.classList.toggle('on', k === i));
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

    // --------------------------------------------------------- the camera
    let cur = null;
    let target = want(progress());
    let last = performance.now();
    let raf = 0;
    const apply = (c) => {
      const vw = sw / c.s;
      const vh = sh / c.s;
      svg.setAttribute('viewBox', `${(c.x - c.fx * vw).toFixed(2)} ${(c.y - c.fy * vh).toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
      svg.classList.toggle('far', c.s < sClose * 0.5);
      // the fog lies over the top of the map (y under 1100), and only from close up
      mist.style.opacity = String(Math.max(0, Math.min(0.85, (1150 - c.y) / 700)) * Math.min(1, c.s / sClose));
    };
    let carLen = 0;
    const tick = (now) => {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = target.cam;
      if (!cur) cur = { ...t };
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
    const kick = () => {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };

    let overAt = 0;
    const onScroll = () => {
      if (overview && Math.abs(scrollY - overAt) > 40) setOverview(false);
      const u = progress();
      target = want(u);
      show(target.active);
      hint.classList.toggle('gone', u > 0.15);
      kick();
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
      const top = scrollY + r.top;
      const u = i + 1;
      scrollTo({ top: top + (u / N) * (r.height - innerHeight) + 1, behavior: 'smooth' });
    }
    prev.addEventListener('click', () => go(Math.max(0, shown - 1)));
    next.addEventListener('click', () => go(Math.min(N - 1, shown + 1)));

    function setOverview(on) {
      overview = on;
      overAt = scrollY;
      over.textContent = on ? over.dataset.back : over.dataset.over;
      over.setAttribute('aria-pressed', String(on));
      target = want(progress());
      show(on ? -1 : target.active);
      kick();
    }
    over.addEventListener('click', () => setOverview(!overview));
    onPin = go;

    apply(fit);
    onScroll();
  }
}
