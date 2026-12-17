// The roadmap's drive in 3D (roadmap.html, loaded by roadmap.js where WebGL is there).
//
// The same mountains as the SVG map (their places and sizes come from #rm-data) raised into a
// heightfield, the land rising to the north; the road laid along the same curve, its height
// the land's own smoothed out, and the slopes cut down or built up to meet it. Drawn in the
// site's language rather than as a landscape: carbon ground lit from the north-west, contour
// lines every 22 units with a heavier one every fifth, the driven road in gold, octagons for
// the milestones and fog for the distance, thickening at the summit.
//
// One render per camera move, none while it rests.

import * as THREE from '../journey/three.module.min.js';

const W = 2400;
const H = 3200;
const OX = W / 2;
const OZ = H / 2;
const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const smoothstep = (a, b, x) => ease(clamp01((x - a) / (b - a)));
// heights drawn taller than the map's: a stylised range, not a survey
const RELIEF = 1.45;

export function road3d({ stage, data, stops, onPin }) {
  const phone = () => stage.clientWidth < 760;

  // ---------------------------------------------------------------- the land
  // Height at a point of the map (x east, z south, as on the SVG): the slope north, two
  // gentle waves, and every mountain a rounded bump with a little ridge in it. Mountains
  // outside the map too, so its edges are lost in the fog, the tallest range behind the summit.
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const hills = data.peaks.map(([x, z, r]) => ({ x, z, R: r * 1.75, A: r * 1.05 + (1 - z / H) * 280, ph: rnd() * 6 }));
  for (let k = 0; k < 9; k++) hills.push({ x: -250 + k * 360 + rnd() * 120, z: -520 - rnd() * 360, R: 520 + rnd() * 240, A: 420 + rnd() * 260, ph: rnd() * 6 });
  for (let k = 0; k < 8; k++) hills.push({ x: -620 - rnd() * 200, z: 200 + k * 420, R: 420 + rnd() * 200, A: 320 + (1 - k / 8) * 420, ph: rnd() * 6 });
  for (let k = 0; k < 8; k++) hills.push({ x: W + 620 + rnd() * 200, z: 200 + k * 420, R: 420 + rnd() * 200, A: 320 + (1 - k / 8) * 420, ph: rnd() * 6 });
  for (let k = 0; k < 7; k++) hills.push({ x: -200 + k * 450, z: H + 560 + rnd() * 200, R: 460, A: 160 + rnd() * 120, ph: rnd() * 6 });
  const land = (x, z) => {
    let h = (1 - z / H) * 360;
    h += 22 * Math.sin(x * 0.0041 + 1.3) * Math.cos(z * 0.0047 + 0.7) + 12 * Math.sin(x * 0.0113 + z * 0.0071);
    for (const m of hills) {
      const dx = x - m.x;
      const dz = z - m.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= m.R * m.R) continue;
      // a rounded mountain, not a cone: full height in the middle, easing out to its foot
      const t = Math.sqrt(d2) / m.R;
      const k = 1 - t * t * (3 - 2 * t);
      h += m.A * k * (1 + 0.16 * Math.sin(dx * 0.02 + m.ph) * Math.cos(dz * 0.017 + m.ph));
    }
    return h * RELIEF;
  };

  // ---------------------------------------------------------------- the road
  const curve = new THREE.CatmullRomCurve3(data.road.map(([x, z]) => new THREE.Vector3(x - OX, 0, z - OZ)), false, 'catmullrom', 0.5);
  const M = 900;
  const pts = curve.getSpacedPoints(M);
  const raw = pts.map((p) => land(p.x + OX, p.z + OZ));
  // the road's height: the land's, averaged along the road so it climbs instead of jumping
  const ry = raw.map((_, i) => {
    let s = 0;
    let c = 0;
    for (let k = Math.max(0, i - 45); k <= Math.min(M, i + 45); k++) {
      s += raw[k];
      c++;
    }
    return s / c + 3;
  });
  pts.forEach((p, i) => (p.y = ry[i]));
  const along = [0];
  for (let i = 1; i <= M; i++) along.push(along[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const LEN = along[M];
  const pointAt = (f) => {
    const x = clamp01(f) * M;
    const i = Math.min(M - 1, Math.floor(x));
    return pts[i].clone().lerp(pts[i + 1], x - i);
  };
  const flatTangent = (f) => {
    const a = pointAt(f - 0.004);
    const b = pointAt(f + 0.004);
    return new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
  };

  // nearest road sample to a point, through a coarse grid
  const CELL = 80;
  const cells = new Map();
  pts.forEach((p, i) => {
    const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(i);
  });
  const nearest = (x, z) => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = Infinity;
    let bi = -1;
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) {
        const list = cells.get(`${cx + a},${cz + b}`);
        if (!list) continue;
        for (const i of list) {
          const d = (pts[i].x - x) ** 2 + (pts[i].z - z) ** 2;
          if (d < best) {
            best = d;
            bi = i;
          }
        }
      }
    return [Math.sqrt(best), bi];
  };

  // ------------------------------------------------------------ the terrain mesh
  const SX = W + 2800;
  const SZ = H + 2800;
  const segX = phone() ? 150 : 250;
  const segZ = Math.round((segX * SZ) / SX);
  const geo = new THREE.PlaneGeometry(SX, SZ, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const heights = new Float32Array(pos.count);
  let maxH = 0;
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v);
    const z = pos.getZ(v);
    let h = land(x + OX, z + OZ);
    // the slope cut down, or built up, to meet the road
    const [d, j] = nearest(x, z);
    if (j >= 0) h += (ry[j] - 2 - h) * (1 - smoothstep(24, 170, d));
    pos.setY(v, h);
    heights[v] = h;
    maxH = Math.max(maxH, h);
  }
  geo.computeVertexNormals();
  // the land's height anywhere, from the mesh (for what hides behind a ridge)
  const hAt = (x, z) => {
    const gx = ((x + SX / 2) / SX) * segX;
    const gz = ((z + SZ / 2) / SZ) * segZ;
    if (gx < 0 || gz < 0 || gx >= segX || gz >= segZ) return -1e9;
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const row = segX + 1;
    const a = heights[iz * row + ix];
    const b = heights[iz * row + ix + 1];
    const c = heights[(iz + 1) * row + ix];
    const d = heights[(iz + 1) * row + ix + 1];
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
  };

  // --------------------------------------------------------------- materials
  // Colours are the site's tokens, read as plain sRGB and written as they are (no colour
  // management in these shaders), so the 3D matches the CSS around it, in both themes.
  const probe = document.createElement('i');
  probe.style.display = 'none';
  stage.appendChild(probe);
  const token = (name) => {
    probe.style.color = `var(${name})`;
    const m = getComputedStyle(probe).color.match(/[\d.]+/g) || ['0', '0', '0'];
    const k = /color\(srgb/.test(getComputedStyle(probe).color) ? 1 : 1 / 255;
    return new THREE.Vector3(+m[0] * k, +m[1] * k, +m[2] * k);
  };
  // Fog by range: clear up to uFogN, gone by uFogF, so the land past the map
  // fades out instead of standing up as a wall. And the headlights: a warm cone from the car's
  // nose, painted on whatever it falls on, the road and the slopes beside it.
  const FOG = `
    uniform vec3 uFog; uniform float uFogN, uFogF; varying float vDepth;
    uniform vec3 uCar, uDir, uBeamCol; uniform float uBeam;
    vec3 fogged(vec3 c) { return mix(c, uFog, smoothstep(uFogN, uFogF, vDepth)); }
    vec3 beam(vec3 c, vec3 p) {
      vec3 d = p - uCar; float a = dot(d, uDir);
      if (a <= 0.0) return c;
      float lat = length(d - uDir * a);
      float cone = 1.0 - smoothstep(a * 0.2 + 6.0, a * 0.42 + 14.0, lat);
      float reach = smoothstep(4.0, 22.0, a) * (1.0 - smoothstep(70.0, 300.0, a));
      return c + uBeamCol * uBeam * cone * reach;
    }`;
  const VERT = `
    varying vec3 vW; varying vec3 vN; varying float vDepth; attribute float aS; varying float vS;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vS = aS;
      vec4 mv = viewMatrix * w; vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`;
  const common = {
    uFog: { value: new THREE.Vector3() },
    uFogN: { value: 1000 },
    uFogF: { value: 3000 },
    uCar: { value: new THREE.Vector3(0, -1e5, 0) },
    uDir: { value: new THREE.Vector3(0, 0, -1) },
    uBeamCol: { value: new THREE.Vector3(1, 0.8, 0.3) },
    uBeam: { value: 0.5 },
  };
  const terrainMat = new THREE.ShaderMaterial({
    uniforms: { ...common, uGround: { value: new THREE.Vector3() }, uHi: { value: new THREE.Vector3() }, uLine: { value: new THREE.Vector3() }, uIx: { value: new THREE.Vector3() }, uMaxH: { value: maxH * 0.85 }, uAmb: { value: 0.42 } },
    vertexShader: VERT.replace('attribute float aS;', 'float aS = 0.0;'),
    fragmentShader: `
      uniform vec3 uGround, uHi, uLine, uIx; uniform float uMaxH, uAmb; varying vec3 vW; varying vec3 vN;
      ${FOG}
      void main() {
        float h = vW.y;
        float lam = clamp(dot(normalize(vN), normalize(vec3(-0.45, 0.75, -0.5))), 0.0, 1.0);
        vec3 c = mix(uGround, uHi, clamp(h / uMaxH, 0.0, 1.0)) * (uAmb + (1.32 - uAmb) * lam);
        float s = h / 30.0; float fw = max(fwidth(s), 1e-4);
        float line = 1.0 - clamp(abs(fract(s - 0.5) - 0.5) / fw, 0.0, 1.0);
        float s5 = h / 150.0; float fw5 = max(fwidth(s5), 1e-4);
        float ix = 1.0 - clamp(abs(fract(s5 - 0.5) - 0.5) / (fw5 * 1.6), 0.0, 1.0);
        float crowd = clamp(1.6 - fw * 2.6, 0.0, 1.0);
        c = mix(c, uLine, line * 0.6 * crowd);
        c = mix(c, uIx, ix * 0.85 * clamp(1.6 - fw5 * 9.0, 0.0, 1.0));
        c = beam(c, vW);
        gl_FragColor = vec4(fogged(c), 1.0);
      }`,
  });
  const flatMat = (extra = '') =>
    new THREE.ShaderMaterial({
      uniforms: { ...common, uColor: { value: new THREE.Vector3() }, uGold: { value: new THREE.Vector3() }, uDriven: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: `
        uniform vec3 uColor, uGold; uniform float uDriven; varying float vS; varying vec3 vW;
        ${FOG}
        void main() {
          vec3 c = uColor;
          ${extra}
          c = beam(c, vW);
          gl_FragColor = vec4(fogged(c), 1.0);
        }`,
    });
  const casingMat = flatMat();
  const asphaltMat = flatMat();
  // the middle line: solid gold where the camera has driven, dashes ahead
  const lineMat = flatMat(`if (vS < uDriven) c = uGold; else if (fract(vS / 34.0) > 0.53) discard;`);
  const pinMat = new THREE.MeshBasicMaterial();
  const onMat = new THREE.MeshBasicMaterial();

  // ------------------------------------------------------------------ the scene
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geo, terrainMat));
  const ribbon = (width, lift, mat) => {
    const p = [];
    const s = [];
    const idx = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i <= M; i++) {
      const t = flatTangent(i / M);
      const side = new THREE.Vector3().crossVectors(t, up).multiplyScalar(width / 2);
      const c = pts[i];
      p.push(c.x + side.x, c.y + lift, c.z + side.z, c.x - side.x, c.y + lift, c.z - side.z);
      s.push(along[i], along[i]);
      if (i < M) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('aS', new THREE.Float32BufferAttribute(s, 1));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(p.length).fill(0).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    mat.side = THREE.DoubleSide;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -4;
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = 1;
    scene.add(m);
    return m;
  };
  ribbon(36, 0.6, casingMat);
  ribbon(27, 1.0, asphaltMat);
  ribbon(2.6, 1.4, lineMat);

  // the milestones: a post with an octagon's section, its label in HTML above it
  const postGeo = new THREE.CylinderGeometry(1.8, 1.8, 40, 8);
  postGeo.translate(0, 20, 0);
  // by the roadside, so the car can stop at it rather than in it
  const posts = stops.map((s) => {
    const t = flatTangent(s.f);
    s.p3 = pointAt(s.f).addScaledVector(new THREE.Vector3(-t.z, 0, t.x), 24);
    s.p3.y = hAt(s.p3.x, s.p3.z);
    const m = new THREE.Mesh(postGeo, pinMat);
    m.position.copy(s.p3);
    scene.add(m);
    return m;
  });
  // the car: the Pajero from the app's garage, boxy as it is, drawn like the rest of the page:
  // a flat body with its edges inked, dark glass, the spare wheel on the back door, a roof
  // rack, gold headlights. Lit by its own light from the same side as the land.
  const carBody = new THREE.MeshLambertMaterial();
  const carGlass = new THREE.MeshLambertMaterial();
  const carDark = new THREE.MeshLambertMaterial();
  const carInk = new THREE.LineBasicMaterial();
  const carTail = new THREE.MeshBasicMaterial();
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Vector3(1, 0.8, 0.3) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uCol; varying vec2 vUv; void main() { gl_FragColor = vec4(uCol, pow(vUv.y, 2.2) * 0.32); }',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const { car, wheels } = pajero();
  scene.add(car);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-450, 750, -500);
  scene.add(sun);
  function pajero() {
    const box = new THREE.Group();
    const inner = new THREE.Group();
    // built along +x; turned so the nose faces +z, the way lookAt points an object
    inner.rotation.y = -Math.PI / 2;
    box.add(inner);
    const add = (geo, mat, x = 0, y = 0, z = 0, edges = false) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      inner.add(m);
      if (edges) {
        const l = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), carInk);
        l.position.copy(m.position);
        inner.add(l);
      }
      return m;
    };
    const extrude = (points, depth) => {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false });
      g.translate(0, 0, -depth / 2);
      return g;
    };
    // the side: a square nose, a near-vertical screen, a long flat roof, a straight tail
    add(extrude([[-15.5, 3.6], [15.2, 3.6], [15.8, 7.2], [14.6, 9.4], [6.2, 10.2], [2.4, 15.6], [-14.4, 15.6], [-15.6, 14.4], [-15.9, 6.2]], 13), carBody, 0, 0, 0, true);
    add(extrude([[5.6, 10.4], [2.3, 15.0], [-13.8, 15.0], [-14.6, 10.4]], 13.3), carGlass, 0, 0, 0, true);
    add(new THREE.BoxGeometry(1.2, 1.6, 13.6), carDark, 16, 4.6, 0);
    add(new THREE.BoxGeometry(1.2, 1.6, 13.6), carDark, -16.2, 4.6, 0);
    const wheels = [];
    const wheelGeo = new THREE.CylinderGeometry(3.5, 3.5, 2.6, 16).rotateX(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(1.4, 1.4, 2.8, 8).rotateX(Math.PI / 2);
    for (const x of [-9.6, 9.6])
      for (const z of [-6.4, 6.4]) {
        const w = add(wheelGeo, carDark, x, 3.5, z);
        const hub = new THREE.Mesh(hubGeo, carBody);
        w.add(hub);
        wheels.push(w);
      }
    add(new THREE.CylinderGeometry(3.7, 3.7, 2.2, 16).rotateZ(Math.PI / 2), carDark, -17, 9.6, 0, true);
    for (const z of [-5.2, 5.2]) add(new THREE.BoxGeometry(16, 0.6, 0.6), carDark, -5.4, 16.3, z);
    for (const x of [-12, -5.4, 1.2]) add(new THREE.BoxGeometry(0.6, 0.6, 11), carDark, x, 16.3, 0);
    for (const z of [-4.6, 4.6]) {
      add(new THREE.BoxGeometry(0.8, 1.8, 3), onMat, 15.7, 8.3, z);
      // the beam: a cone of light, brightest at the lamp, gone by its far end
      const beamGeo = new THREE.ConeGeometry(16, 110, 24, 1, true).rotateZ(Math.PI / 2);
      beamGeo.translate(15.9 + 55, 7.6, z);
      const b = new THREE.Mesh(beamGeo, beamMat);
      b.renderOrder = 3;
      inner.add(b);
      add(new THREE.BoxGeometry(0.6, 2.2, 1.6), carTail, -15.95, 10, z * 1.2);
    }
    box.scale.setScalar(1.5);
    return { car: box, wheels };
  }

  // ------------------------------------------------------------------ renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.className = 'rm-gl';
  stage.prepend(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(40, 1, 4, 12000);

  // labels: the stops, and the heights of the tallest peaks
  const layer = document.createElement('div');
  layer.className = 'rm-l3';
  stage.appendChild(layer);
  const labels = stops.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `rm-p3 ${s.stage}`;
    b.tabIndex = -1;
    b.setAttribute('aria-hidden', 'true');
    b.innerHTML = '<i class="r"></i><i class="o"></i><span class="s"></span>';
    b.querySelector('.o').textContent = s.label;
    b.querySelector('.s').textContent = s.title;
    b.addEventListener('click', () => onPin(i));
    layer.appendChild(b);
    return b;
  });
  const peaks = data.peaks
    .map(([x, z]) => ({ x: x - OX, z: z - OZ }))
    .map((p) => ({ ...p, y: hAt(p.x, p.z) }))
    .sort((a, b) => b.y - a.y)
    .slice(0, 7)
    .map((p) => {
      const e = document.createElement('span');
      e.className = 'rm-pk3';
      // a height in metres as a map would print it, the stylised relief brought back to a real range
      e.textContent = String(Math.round((p.y * 1.5 + 600) / 10) * 10).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
      layer.appendChild(e);
      return { ...p, e, v: new THREE.Vector3(p.x, p.y + 14, p.z) };
    });

  const colour = () => {
    const ground = token('--rm-ground');
    for (const m of [terrainMat, casingMat, asphaltMat, lineMat]) m.uniforms.uFog.value.copy(ground);
    terrainMat.uniforms.uGround.value.copy(ground);
    terrainMat.uniforms.uHi.value.copy(token('--rm-hi3'));
    terrainMat.uniforms.uLine.value.copy(token('--rm-line3'));
    terrainMat.uniforms.uIx.value.copy(token('--rm-ix3'));
    // how dark the slopes facing away from the light go: less on paper than on carbon
    terrainMat.uniforms.uAmb.value = parseFloat(getComputedStyle(stage).getPropertyValue('--rm-amb3')) || 0.42;
    casingMat.uniforms.uColor.value.copy(token('--rm-casing'));
    asphaltMat.uniforms.uColor.value.copy(token('--rm-road'));
    lineMat.uniforms.uColor.value.copy(token('--rm-dash'));
    lineMat.uniforms.uGold.value.copy(token('--accent'));
    common.uBeamCol.value.copy(token('--accent'));
    common.uBeam.value = parseFloat(getComputedStyle(stage).getPropertyValue('--rm-beam')) || 0.5;
    beamMat.uniforms.uCol.value.copy(token('--accent'));
    const srgb = (v) => new THREE.Color().setRGB(v.x, v.y, v.z, THREE.SRGBColorSpace);
    pinMat.color.copy(srgb(token('--rm-pin')));
    carBody.color.copy(srgb(token('--rm-car')));
    carGlass.color.copy(srgb(token('--rm-glass')));
    carDark.color.copy(srgb(token('--rm-tyre')));
    carInk.color.copy(srgb(token('--rm-pin')));
    carTail.color.copy(srgb(token('--red')));
    onMat.color.copy(srgb(token('--accent')));
    renderer.setClearColor(srgb(ground));
    dirty = true;
    kick();
  };
  new MutationObserver(colour).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ------------------------------------------------------------------ the camera
  // The camera chases the car: behind and above it, looking the way the road runs (averaged,
  // so a hairpin turns it gently, and leaning up the mountain); travelling, it draws back a
  // little. It never looks through the land: where a slope would stand between it and the car,
  // it climbs, or comes round from another side. The whole map is seen from the south, low
  // enough for the mountains to stand up.
  const up = new THREE.Vector3(0, 1, 0);
  const north = new THREE.Vector3(0, 0, -1);
  const heading = (f) => {
    const v = new THREE.Vector3();
    for (let k = -4; k <= 2; k++) v.add(flatTangent(f + k * 0.006));
    return v.setY(0).normalize().lerp(north, 0.3).normalize();
  };
  const clear = (pos, look) => {
    if (pos.y < hAt(pos.x, pos.z) + 40) return false;
    for (let k = 1; k < 24; k++) {
      const t = k / 24;
      const x = pos.x + (look.x - pos.x) * t;
      const z = pos.z + (look.z - pos.z) * t;
      if (hAt(x, z) > pos.y + (look.y - pos.y) * t - 8) return false;
    }
    return true;
  };
  const pose = (st) => {
    const ph = phone();
    const view = { fx: ph ? 0.5 : 0.6, fy: ph ? 0.36 : 0.5 };
    const overLook = new THREE.Vector3(ph ? -80 : 0, 480, -300);
    const over = {
      look: overLook,
      pos: overLook.clone().add(ph ? new THREE.Vector3(260, 4800, 3700) : new THREE.Vector3(600, 2000, 3700)),
      fx: 0.5,
      fy: 0.5,
    };
    // on the whole map the fog starts just past its far side
    const overFog = over.pos.distanceTo(over.look) + 500;
    const overFar = overFog + 2200;
    if (st.kind === 'over') return { ...over, f: null, fog: overFog, fogF: overFar };
    const at = (f, lift) => {
      const base = heading(f);
      // aimed past the car, up the road, so the slopes ahead are in the frame
      const car3 = pointAt(f).addScaledVector(up, 12);
      const look = pointAt(f).addScaledVector(up, 26).addScaledVector(base, ph ? 90 : 130);
      const D = (ph ? 470 : 420) * (1 + 0.7 * lift);
      const Hh = (ph ? 230 : 150) * (1 + 1.2 * lift);
      for (const yaw of [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4])
        for (let k = 0; k < 6; k++) {
          const dir = base.clone().applyAxisAngle(up, yaw);
          const pos = look.clone().addScaledVector(dir, -D * (1 - k * 0.07)).addScaledVector(up, Hh * (1 + k * 0.35));
          if (clear(pos, look) && clear(pos, car3)) return { look: look.clone().addScaledVector(dir, 50 * lift), pos };
        }
      return { look, pos: look.clone().addScaledVector(base, -D * 0.5).addScaledVector(up, Hh * 3.5) };
    };
    // fog thickens as the road climbs into the last stage
    const fogAt = (f) => (ph ? 1300 : 1050) - 600 * smoothstep(0.8, 1, f);
    if (st.kind === 'intro') {
      const a = at(stops[0].f, 0);
      const g = st.g;
      return {
        look: over.look.clone().lerp(a.look, g),
        pos: over.pos.clone().lerp(a.pos, g),
        fx: 0.5 + (view.fx - 0.5) * g,
        fy: 0.5 + (view.fy - 0.5) * g,
        f: st.f,
        fog: overFog + (fogAt(0) - overFog) * g,
        fogF: overFar + (fogAt(0) * 2.8 - overFar) * g,
      };
    }
    const a = at(st.f, st.lift);
    return { ...a, ...view, f: st.f, fog: fogAt(st.f), fogF: fogAt(st.f) * 2.8 };
  };

  let w = 0;
  let h = 0;
  const resize = () => {
    w = stage.clientWidth;
    h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = phone() ? 52 : 40;
    camera.updateProjectionMatrix();
    layer.classList.toggle('under', phone());
    dirty = true;
    kick();
  };

  // ------------------------------------------------------------------ frames
  let target = null;
  let cur = null;
  let carF = 0;
  let dirty = true;
  let raf = 0;
  let last = 0;
  const v = new THREE.Vector3();
  const place = () => {
    // the stops' labels where their posts stand, hidden behind a ridge or the camera
    const cam = camera.position;
    stops.forEach((s, i) => {
      const e = labels[i];
      v.copy(s.p3).y += 50;
      const d = cam.distanceTo(v);
      let hidden = false;
      for (let k = 1; k < 18 && !hidden && d < 2600; k++) {
        const t = k / 18;
        const x = cam.x + (v.x - cam.x) * t;
        const y = cam.y + (v.y - cam.y) * t;
        const z = cam.z + (v.z - cam.z) * t;
        if (hAt(x, z) > y + 6) hidden = true;
      }
      v.project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) hidden = true;
      e.classList.toggle('hid', hidden);
      e.classList.toggle('far', d > 1500);
      s.sx = ((v.x + 1) / 2) * w;
      s.sy = ((1 - v.y) / 2) * h;
      s.vis = !hidden;
      e.style.transform = `translate3d(${s.sx.toFixed(1)}px, ${s.sy.toFixed(1)}px, 0)`;
    });
    for (const p of peaks) {
      v.copy(p.v);
      const d = cam.distanceTo(v);
      v.project(camera);
      p.e.classList.toggle('hid', v.z > 1 || d > 2600 || d < 200);
      p.e.style.transform = `translate3d(${(((v.x + 1) / 2) * w).toFixed(1)}px, ${(((1 - v.y) / 2) * h).toFixed(1)}px, 0)`;
    }
  };
  const draw = () => {
    camera.position.copy(cur.pos);
    camera.lookAt(cur.look);
    camera.setViewOffset(w, h, (0.5 - cur.fx) * w, (0.5 - cur.fy) * h, w, h);
    common.uFogN.value = cur.fog;
    common.uFogF.value = cur.fogF;
    lineMat.uniforms.uDriven.value = carF * LEN;
    const p = pointAt(carF);
    car.position.set(p.x, p.y + 1.2, p.z);
    // nose along the road, climbing with it; the headlights go where it points
    const ahead = pointAt(carF + 0.002).sub(pointAt(carF - 0.002)).normalize();
    car.lookAt(car.position.clone().add(ahead));
    common.uDir.value.copy(ahead);
    common.uCar.value.copy(car.position).addScaledVector(ahead, 22).y += 8;
    for (const w of wheels) w.rotation.z = (-carF * LEN) / 4;
    car.visible = target.f !== null;
    renderer.render(scene, camera);
    place();
  };
  const tick = (now) => {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = target;
    const a = 1 - Math.exp(-dt * 6);
    let moving = false;
    for (const k of ['pos', 'look']) {
      cur[k].lerp(t[k], a);
      if (cur[k].distanceToSquared(t[k]) > 0.04) moving = true;
    }
    for (const k of ['fx', 'fy', 'fog', 'fogF']) {
      cur[k] += (t[k] - cur[k]) * a;
      if (Math.abs(t[k] - cur[k]) > (k[0] === 'f' && k.length > 2 ? 0.5 : 0.0005)) moving = true;
    }
    if (t.f !== null) {
      carF += (t.f - carF) * a;
      if (Math.abs(t.f - carF) > 1e-5) moving = true;
    }
    if (moving || dirty) draw();
    dirty = false;
    if (moving) raf = requestAnimationFrame(tick);
  };
  const kick = () => {
    if (!raf && cur) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  };

  resize();
  colour();

  return {
    resize,
    set(st, jump) {
      target = pose(st);
      if (!cur || jump) {
        cur = { pos: target.pos.clone(), look: target.look.clone(), fx: target.fx, fy: target.fy, fog: target.fog, fogF: target.fogF };
        if (target.f !== null) carF = target.f;
        dirty = true;
      }
      kick();
    },
    // where a stop's label stands on the screen, for the tour's plate
    screen(i) {
      const s = stops[i];
      return { x: s.sx ?? -1e4, y: s.sy ?? -1e4, visible: !!s.vis };
    },
    active(i) {
      labels.forEach((e, k) => e.classList.toggle('on', k === i));
      posts.forEach((m, k) => (m.material = k === i ? onMat : pinMat));
      dirty = true;
      kick();
    },
  };
}
