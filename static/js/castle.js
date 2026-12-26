/*
 * The 3D castle on the homepage. The page's scroll position moves the camera along
 * a fixed route: from the path outside, through the gate, past one wall per page,
 * to the door at the far end. The walls come from <template id="castle-walls">.
 */
import * as THREE from './three.min.js';

const section = document.getElementById('castle');
const view = section.querySelector('.castle-view');
const canvas = view.querySelector('canvas');
const openLink = view.querySelector('.castle-open');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const WINE = '#6b1230', FLAME = '#ffc83a', INK = '#2a1119', BLUSH = '#fae9ec';
const HALF = 5.5, WALL = 6.4, RISE = 4.6, BAY = 8, FIRST = -11;   // hall measurements in metres
const PANEL_W = 7.3, PANEL_H = 5.8, PANEL_Y = 3.3;

const walls = [...document.getElementById('castle-walls').content.children].map((el, i) => ({
  title: el.querySelector('h3').textContent,
  url: el.querySelector('a').getAttribute('href'),
  photo: el.querySelector('img')?.getAttribute('src'),
  text: el.querySelector('p')?.textContent || '',
  lines: [...el.querySelectorAll('li')].map((li) => [li.querySelector('b')?.textContent || '', li.querySelector('span').textContent]),
  roster: 'rosterWall' in el.dataset,
  side: i % 2 ? 1 : -1,
  z: FIRST - i * BAY,
}));
const END = walls.at(-1).z - 18;

// ---------- Drawing helpers for textures

function paint(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
function texture(source, repeatX, repeatY) {
  const t = new THREE.CanvasTexture(source);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeatX) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeatX, repeatY ?? repeatX); }
  return t;
}
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Blocks of stone; one picture covers 4 x 4 metres
function stone(hue, saturation, light, spread, rows = 8, perRow = 4) {
  const colour = paint(1024, 1024, (g, w, h) => {
    g.fillStyle = `hsl(${hue} ${saturation}% ${light - 14}%)`;
    g.fillRect(0, 0, w, h);
    const rh = h / rows, bw = w / perRow;
    for (let r = 0; r < rows; r++) {
      for (let b = 0; b <= perRow; b++) {
        const tone = b === perRow && r % 2 ? null : light + (random() - 0.5) * spread;
        const x = (b - (r % 2 ? 0.5 : 0)) * bw;
        // the block that crosses the edge must look the same on both sides
        g.fillStyle = `hsl(${hue + (random() - 0.5) * 10} ${saturation}% ${r % 2 && (b === 0 || b === perRow) ? light : tone ?? light}%)`;
        g.beginPath();
        g.roundRect(x + 4, r * rh + 4, bw - 8, rh - 8, 9);
        g.fill();
      }
    }
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = random() > 0.5 ? 'rgb(255 255 255 / .05)' : 'rgb(0 0 0 / .06)';
      g.fillRect(random() * w, random() * h, 2 + random() * 5, 2 + random() * 4);
    }
  });
  return colour;
}
const stoneMaterial = (picture, extra) => new THREE.MeshLambertMaterial({ map: texture(picture, 0.25), side: THREE.DoubleSide, ...extra });

function kawung(g, w, size, colour) {
  g.fillStyle = colour;
  for (let y = size / 2; y < w * 4; y += size) for (let x = size / 2; x < w * 4; x += size) {
    for (const [dx, dy, a] of [[-1, -1, 1], [1, 1, 1], [1, -1, -1], [-1, 1, -1]]) {
      g.beginPath();
      g.ellipse(x + dx * size / 4, y + dy * size / 4, size * 0.29, size * 0.145, a * Math.PI / 4, 0, 7);
      g.fill();
    }
  }
}

// ---------- Shapes

// Points of a pointed arch from (-half, base) over the top to (half, base)
function archPoints(half, base, rise, steps = 14) {
  const r = (rise * rise + half * half) / (2 * half), top = Math.asin(rise / r), points = [];
  for (let i = 0; i <= steps; i++) points.push([r - half - Math.cos((top * i) / steps) * r, base + Math.sin((top * i) / steps) * r]);
  return [...points, ...points.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
}
function archShape(half, base, rise, Type = THREE.Shape) {
  const shape = new Type();
  shape.moveTo(-half, 0);
  for (const [x, y] of archPoints(half, base, rise)) shape.lineTo(x, y);
  shape.lineTo(half, 0);
  shape.closePath();
  return shape;
}
// A flat arch whose picture fills it from edge to edge
function archPlane(half, base, rise) {
  const geometry = new THREE.ShapeGeometry(archShape(half, base, rise));
  const p = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + half) / (2 * half), p.getY(i) / (base + rise));
  return geometry;
}
// Pulls a line of [x, y] points along the hall; texture coordinates are in metres
function sweep(points, from, to) {
  const position = [], uv = [], index = [], length = from - to, rows = Math.ceil(length / 4);
  let along = 0;
  points.forEach(([x, y], i) => {
    if (i) along += Math.hypot(x - points[i - 1][0], y - points[i - 1][1]);
    for (let j = 0; j <= rows; j++) { position.push(x, y, from - (length * j) / rows); uv.push((length * j) / rows, along); }
  });
  for (let i = 0; i < points.length - 1; i++) for (let j = 0; j < rows; j++) {
    const a = i * (rows + 1) + j, b = a + rows + 1;
    index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
function copies(scene, geometry, material, places) {
  const mesh = new THREE.InstancedMesh(geometry, material, places.length);
  const o = new THREE.Object3D();
  places.forEach(([x, y, z, turn = 0], i) => { o.position.set(x, y, z); o.rotation.y = turn; o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

// ---------- The castle

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#4a1a30', 14, 75);
const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 400);
const flames = [];
const panels = [];

const add = (geometry, material, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  scene.add(mesh);
  return mesh;
};

const glowPicture = texture(paint(128, 128, (g) => {
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgb(255 214 130)'); r.addColorStop(0.25, 'rgb(255 160 60 / .55)'); r.addColorStop(1, 'rgb(255 120 40 / 0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
}));
const flamePicture = texture(paint(64, 128, (g) => {
  const r = g.createLinearGradient(0, 128, 0, 0);
  r.addColorStop(0, '#ff8a1f'); r.addColorStop(0.35, '#ffd25a'); r.addColorStop(0.6, '#fff3c4'); r.addColorStop(1, '#ffb43a');
  g.fillStyle = r; g.filter = 'blur(3px)';
  g.beginPath(); g.moveTo(32, 6); g.bezierCurveTo(40, 40, 58, 62, 54, 92); g.bezierCurveTo(50, 122, 14, 122, 10, 92); g.bezierCurveTo(8, 66, 28, 44, 32, 6); g.fill();
}));
const glowMaterial = new THREE.SpriteMaterial({ map: glowPicture, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.75, fog: false });
const flameMaterial = new THREE.SpriteMaterial({ map: flamePicture, depthWrite: false, fog: false });
const iron = new THREE.MeshLambertMaterial({ color: '#2b1c22' });

function torch(x, y, z, size = 1) {
  const glow = new THREE.Sprite(glowMaterial), flame = new THREE.Sprite(flameMaterial);
  glow.position.set(x, y + 0.2 * size, z); glow.scale.setScalar(3.4 * size);
  flame.position.set(x, y + 0.3 * size, z); flame.scale.set(0.32 * size, 0.64 * size, 1);
  scene.add(glow, flame);
  flames.push({ glow, flame, size, phase: random() * 9 });
}

function buildOutside() {
  const outer = stoneMaterial(stone(340, 13, 47, 10));

  // Evening sky
  const sky = add(new THREE.SphereGeometry(190, 24, 16), new THREE.MeshBasicMaterial({
    side: THREE.BackSide, fog: false, map: texture(paint(16, 512, (g, w, h) => {
      const r = g.createLinearGradient(0, 0, 0, h);
      r.addColorStop(0, '#1d0f2b'); r.addColorStop(0.3, '#4a1a45'); r.addColorStop(0.42, '#a13f56'); r.addColorStop(0.49, '#f2a65a'); r.addColorStop(0.52, '#4a1a30'); r.addColorStop(1, '#2a1119');
      g.fillStyle = r; g.fillRect(0, 0, w, h);
    })),
  }));
  sky.name = 'sky';
  const stars = [];
  for (let i = 0; i < 260; i++) { const a = random() * 6.3, h = 0.35 + random() * 0.6; stars.push(Math.cos(a) * 170 * Math.sqrt(1 - h * h), h * 170, Math.sin(a) * 170 * Math.sqrt(1 - h * h)); }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
  scene.add(new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: '#ffeccc', size: 1.7, sizeAttenuation: false, fog: false })));

  // Ground and path
  add(new THREE.PlaneGeometry(260, 130).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#4b4238' }), 0, -0.06, 63);
  const path = stoneMaterial(stone(25, 16, 52, 14, 6, 5));
  add(sweep([[-2.4, 0], [2.4, 0]], 44, 0), path, 0, 0, 0);
  for (const z of [6, 12, 18]) for (const x of [-3.2, 3.2]) {
    add(new THREE.CylinderGeometry(0.07, 0.1, 1.5, 8), iron, x, 0.75, z);
    torch(x, 1.6, z, 0.8);
  }

  // Front wall with the gate
  const front = new THREE.Shape([[-34, 0], [34, 0], [34, 12.6], [-34, 12.6]].map((p) => new THREE.Vector2(...p)));
  front.holes.push(archShape(2.6, 3.4, 3.1, THREE.Path));
  add(new THREE.ExtrudeGeometry(front, { depth: 1.4, bevelEnabled: false, curveSegments: 4 }), outer, 0, 0, -1.4);
  const trim = new THREE.MeshLambertMaterial({ color: '#d8b9a6' });
  const gateCurve = new THREE.CatmullRomCurve3([[-2.6, 0], ...archPoints(2.6, 3.4, 3.1), [2.6, 0]].map(([x, y]) => new THREE.Vector3(x, y, 0.02)), false, 'catmullrom', 0);
  add(new THREE.TubeGeometry(gateCurve, 80, 0.24, 8), trim);

  // Battlements and towers
  const merlon = new THREE.BoxGeometry(1.1, 1.2, 1);
  const merlons = [];
  for (let x = -33; x <= 33; x += 2) if (Math.abs(Math.abs(x) - 9) > 3 && Math.abs(Math.abs(x) - 25) > 3) merlons.push([x, 13.2, -0.5]);
  const plain = new THREE.MeshLambertMaterial({ color: '#80666e' });
  const roof = new THREE.MeshLambertMaterial({ color: WINE });
  const lit = new THREE.MeshBasicMaterial({ color: FLAME, fog: false });
  for (const [x, r, h] of [[-9, 3, 17], [9, 3, 17], [-25, 3.4, 15], [25, 3.4, 15]]) {
    const tower = new THREE.CylinderGeometry(r, r * 1.06, h, 28, 1, true), uv = tower.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 20, uv.getY(i) * h);
    add(tower, outer, x, h / 2, 0);
    add(new THREE.CylinderGeometry(r + 0.45, r, 0.9, 28), plain, x, h, 0);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; merlons.push([x + Math.sin(a) * (r + 0.05), h + 1, Math.cos(a) * (r + 0.05), a]); }
    add(new THREE.ConeGeometry(r - 0.1, 6.5, 28), roof, x, h + 3.9, 0);
    add(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), iron, x, h + 8, 0);
    const flag = add(new THREE.PlaneGeometry(1.7, 0.9), new THREE.MeshBasicMaterial({ color: FLAME, side: THREE.DoubleSide }), x + 0.88, h + 8.7, 0);
    flag.name = 'flag';
    for (const y of [6, 10.5]) add(archPlane(0.28, 1, 0.5), lit, x, y, r * 1.06 + 0.03);
  }
  copies(scene, merlon, plain, merlons);

  // Banners and the name above the gate
  const banner = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, map: texture(paint(256, 768, (g, w, h) => {
    g.fillStyle = WINE; g.fillRect(0, 0, w, h);
    kawung(g, w, 128, 'rgb(255 200 58 / .9)');
    g.strokeStyle = FLAME; g.lineWidth = 16; g.strokeRect(8, 8, w - 16, h - 16);
  })) });
  for (const x of [-4.5, 4.5]) add(new THREE.PlaneGeometry(1.5, 4.5), banner, x, 7.2, 0.12);
  add(new THREE.PlaneGeometry(6.4, 2.4), new THREE.MeshLambertMaterial({ transparent: true, emissive: '#ffffff', emissiveIntensity: 0.6, map: texture(paint(1024, 384, (g, w, h) => {
    g.textAlign = 'center'; g.fillStyle = '#fff3e2';
    g.font = '800 250px "Alegreya Sans"'; g.fillText('GKIN', w / 2, 220);
    g.font = '500 62px "Alegreya Sans"'; g.fillText('Gereja Kristen Indonesia Nederland', w / 2, 320);
  })) }), 0, 9.6, 0.1);
  for (const x of [-3.3, 3.3]) torch(x, 3.6, 0.45, 1.25);

  // Doors
  const wood = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, map: texture(paint(256, 256, (g, w, h) => {
    for (let i = 0; i < 4; i++) { g.fillStyle = `hsl(16 38% ${24 + random() * 7}%)`; g.fillRect(i * 64, 0, 62, h); }
    g.fillStyle = 'rgb(0 0 0 / .14)';
    for (let i = 0; i < 90; i++) g.fillRect(random() * w, random() * h, 2, 20 + random() * 70);
  }), 0.6) });
  return [-1, 1].map((side) => {
    const half = archPoints(2.6, 3.4, 3.1).filter(([x]) => x * side >= -0.001);
    const shape = new THREE.Shape([[0, 0], ...(side < 0 ? half.reverse() : half), [side * 2.6, 0]].map(([x, y]) => new THREE.Vector2(x - side * 2.6, y)));
    const door = new THREE.Group();
    door.add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false }), wood));
    for (const y of [1, 2.9]) { const band = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 0.24), iron); band.position.set(-side * 1.25, y, 0.08); door.add(band); }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 8, 20), new THREE.MeshLambertMaterial({ color: FLAME })); ring.position.set(-side * 2.25, 1.75, 0.24); door.add(ring);
    door.position.set(side * 2.6, 0, -0.9);
    door.userData.side = side;
    scene.add(door);
    return door;
  });
}

const GLASS = ['#ffc83a', '#e2574c', '#f08fa4', '#7f9fd6', '#5aa79a', '#ffe2a0'];

function buildHall() {
  const inner = stoneMaterial(stone(24, 34, 74, 9));
  const start = -1.4;
  add(sweep([[-HALF, 0], [-HALF, WALL]], start, END), inner);
  add(sweep([[HALF, 0], [HALF, WALL]], start, END), inner);
  add(sweep(archPoints(HALF, WALL, RISE), start, END), stoneMaterial(stone(20, 26, 62, 7)));
  add(sweep([[-HALF, 0], [HALF, 0]], start, END), stoneMaterial(stone(18, 20, 46, 12, 4, 4)));

  // Carpet
  add(sweep([[-1.6, 0.02], [1.6, 0.02]], start, END), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, map: texture(paint(512, 512, (g, w, h) => {
    g.fillStyle = WINE; g.fillRect(0, 0, w, h);
    kawung(g, w, 128, 'rgb(255 255 255 / .13)');
    g.fillStyle = FLAME; g.fillRect(0, 22, w, 14); g.fillRect(0, h - 36, w, 14);
  }), 1 / 3.2) }));

  // Columns, ribs and torches between the bays
  const spots = [];
  for (let z = FIRST + BAY / 2; z > END + 3; z -= BAY) spots.push(z);
  const trim = new THREE.MeshLambertMaterial({ color: '#e3c9b0' });
  const both = (y) => spots.flatMap((z) => [[-HALF + 0.1, y, z], [HALF - 0.1, y, z]]);
  copies(scene, new THREE.CylinderGeometry(0.27, 0.27, WALL, 14), trim, both(WALL / 2));
  copies(scene, new THREE.CylinderGeometry(0.5, 0.3, 0.5, 14), trim, both(WALL - 0.1));
  copies(scene, new THREE.CylinderGeometry(0.36, 0.48, 0.5, 14), trim, both(0.25));
  const rib = new THREE.CatmullRomCurve3(archPoints(HALF - 0.12, WALL, RISE - 0.12).map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'catmullrom', 0.2);
  copies(scene, new THREE.TubeGeometry(rib, 48, 0.17, 8), trim, spots.map((z) => [0, 0, z]));
  copies(scene, new THREE.CylinderGeometry(0.09, 0.04, 0.5, 8), iron, spots.flatMap((z) => [[-HALF + 0.62, 3.3, z], [HALF - 0.62, 3.3, z]]));
  for (const z of spots) { torch(-HALF + 0.62, 3.6, z); torch(HALF - 0.62, 3.6, z); }

  // Stained glass across from each page
  const lead = new THREE.MeshLambertMaterial({ color: '#e3c9b0' });
  const frame = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-1.25, 0], ...archPoints(1.25, 2.5, 1.7), [1.25, 0], [-1.25, 0]].map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'catmullrom', 0), 90, 0.12, 6);
  const glassShape = archPlane(1.25, 2.5, 1.7);
  const beam = new THREE.BufferGeometry();
  beam.setAttribute('position', new THREE.Float32BufferAttribute([0, 5.4, -1.1, 0, 5.4, 1.1, 5.6, 0.05, -1.6, 5.6, 0.05, 1.6], 3));
  beam.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2));
  beam.setIndex([0, 2, 1, 1, 2, 3]);
  const beamMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, map: texture(paint(64, 128, (g, w, h) => {
    const down = g.createLinearGradient(0, 0, 0, h); down.addColorStop(0, 'rgb(255 196 120 / .3)'); down.addColorStop(1, 'rgb(255 150 120 / 0)');
    g.fillStyle = down; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'destination-in';
    const across = g.createLinearGradient(0, 0, w, 0); across.addColorStop(0, 'transparent'); across.addColorStop(0.5, '#000'); across.addColorStop(1, 'transparent');
    g.fillStyle = across; g.fillRect(0, 0, w, h);
  })) });
  const designs = [0, 1, 2].map((n) => new THREE.MeshBasicMaterial({ fog: false, map: texture(paint(256, 430, (g, w, h) => {
    g.fillStyle = '#5b2340'; g.fillRect(0, 0, w, h);
    const s = 86;
    for (let y = s / 2 - 10, r = 0; y < h + s; y += s, r++) for (let x = 0, c = 0; x < w + s; x += s, c++) {
      [[-1, -1, 1], [1, 1, 1], [1, -1, -1], [-1, 1, -1]].forEach(([dx, dy, a], i) => {
        g.fillStyle = GLASS[(r * 2 + c + i + n * 2) % GLASS.length];
        g.beginPath(); g.ellipse(x + dx * s / 4, y + dy * s / 4, s * 0.3, s * 0.155, a * Math.PI / 4, 0, 7); g.fill();
        g.strokeStyle = INK; g.lineWidth = 4; g.stroke();
      });
      g.fillStyle = '#ffe9bd'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill();
    }
    g.fillStyle = INK; g.fillRect(w / 2 - 4, 0, 8, h); g.fillRect(0, h * 0.42, w, 8);
  })) }));
  walls.forEach((wall, i) => {
    const x = -wall.side * (HALF - 0.05), turn = wall.side * Math.PI / 2;
    for (const [geometry, material] of [[glassShape, designs[i % 3]], [frame, lead]]) add(geometry, material, x, 1.5, wall.z).rotation.y = turn;
    const light = add(beam, beamMaterial, x, 0, wall.z);
    light.rotation.y = wall.side > 0 ? 0 : Math.PI;
  });

  // Far end: rose window above the door to the rest of the page
  const end = new THREE.Shape(archPoints(HALF, WALL, RISE).map(([x, y]) => new THREE.Vector2(x, y)));
  end.lineTo(HALF, 0); end.lineTo(-HALF, 0); end.closePath();
  add(new THREE.ShapeGeometry(end), inner, 0, 0, END);
  add(new THREE.CircleGeometry(1.95, 48), new THREE.MeshBasicMaterial({ fog: false, map: texture(paint(768, 768, (g, w) => {
    g.fillStyle = '#5b2340'; g.fillRect(0, 0, w, w); g.translate(w / 2, w / 2); g.strokeStyle = INK; g.lineWidth = 8;
    for (const [count, radius, long, wide, shift] of [[16, 285, 88, 42, 0], [12, 175, 72, 36, 1], [8, 80, 56, 24, 3]]) for (let i = 0; i < count; i++) {
      g.save(); g.rotate((i / count) * Math.PI * 2); g.fillStyle = GLASS[(i + shift) % 4 + (i % 2)];
      g.beginPath(); g.ellipse(0, -radius, wide, long * 0.72, 0, 0, 7); g.fill(); g.stroke(); g.restore();
    }
    g.fillStyle = FLAME; g.beginPath(); g.arc(0, 0, 34, 0, 7); g.fill(); g.stroke();
  })) }), 0, 7.6, END + 0.05);
  add(new THREE.TorusGeometry(2, 0.16, 10, 60), trim, 0, 7.6, END + 0.05);
  add(archPlane(1.7, 2.9, 1.7), new THREE.MeshBasicMaterial({ color: '#fff6e6', fog: false }), 0, 0, END + 0.06);
  const doorway = new THREE.CatmullRomCurve3([[-1.7, 0], ...archPoints(1.7, 2.9, 1.7), [1.7, 0]].map(([x, y]) => new THREE.Vector3(x, y, 0.06)), false, 'catmullrom', 0);
  add(new THREE.TubeGeometry(doorway, 60, 0.18, 8), trim, 0, 0, END);
  const shine = new THREE.Sprite(glowMaterial.clone()); shine.material.opacity = 0.6; shine.scale.set(9, 10, 1); shine.position.set(0, 2.4, END + 0.6); scene.add(shine);
}

// ---------- Pages on the walls

function wrap(g, text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && g.measureText(line + ' ' + word).width > width) { lines.push(line); line = word; } else line = line ? line + ' ' + word : word;
  }
  return line ? [...lines, line] : lines;
}
function clip(g, text, width) {
  if (g.measureText(text).width <= width) return text;
  while (text && g.measureText(text + '…').width > width) text = text.slice(0, -1);
  return text.trimEnd() + '…';
}

function drawWall(g, wall, picture) {
  const { width: w, height: h } = g.canvas, pad = 84;
  g.fillStyle = '#fffaf4'; g.fillRect(0, 0, w, h);
  g.strokeStyle = WINE; g.lineWidth = 14; g.strokeRect(20, 20, w - 40, h - 40);
  g.strokeStyle = FLAME; g.lineWidth = 6; g.strokeRect(37, 37, w - 74, h - 74);
  let width = w - pad * 2;
  if (picture) {
    const pw = 560, ph = h - 80, px = w - 40 - pw, scale = Math.max(pw / picture.width, ph / picture.height);
    g.save(); g.beginPath(); g.rect(px, 40, pw, ph); g.clip();
    g.drawImage(picture, px + (pw - picture.width * scale) / 2, 40 + (ph - picture.height * scale) / 2, picture.width * scale, picture.height * scale);
    g.restore();
    width -= pw - 10;
  }
  g.textBaseline = 'alphabetic';
  let size = 128;
  do { g.font = `800 ${size}px "Alegreya Sans"`; size -= 6; } while (size > 84 && g.measureText(wall.title).width > width);
  g.fillStyle = WINE;
  let y = pad + 98;
  for (const line of wrap(g, wall.title, width).slice(0, 2)) { g.fillText(line, pad, y); y += size; }
  if (wall.date) { g.fillStyle = '#6d525b'; g.font = '500 50px "Alegreya Sans"'; g.fillText(wall.date, pad, y - 20); y += 40; }
  y += 14;
  const bottom = h - 170;

  if (wall.lines.length) {
    const step = Math.min(134, (bottom - y) / wall.lines.length);
    for (const [small, large] of wall.lines) {
      if (y + 40 > bottom) break;
      if (wall.roster) {
        g.fillStyle = WINE; g.font = '800 58px "Alegreya Sans"'; g.fillText(small, pad, y + 44);
        g.fillStyle = INK; g.font = '500 54px "Alegreya Sans"'; g.fillText(clip(g, large, width - 190), pad + 190, y + 44);
      } else if (small) {
        g.fillStyle = '#6d525b'; g.font = '400 38px "Alegreya Sans"'; g.fillText(clip(g, small, width), pad, y + 26);
        g.fillStyle = INK; g.font = '700 48px "Alegreya Sans"'; g.fillText(clip(g, large, width), pad, y + 74);
      } else {
        g.fillStyle = INK; g.font = '500 52px "Alegreya Sans"'; g.fillText(clip(g, large, width), pad, y + 44);
      }
      y += step;
    }
  } else {
    g.fillStyle = INK; g.font = '400 60px "Alegreya Sans"';
    const lines = wrap(g, wall.text, width), room = Math.floor((bottom - y) / 76);
    lines.slice(0, room).forEach((line, i) => { g.fillText(i === room - 1 && lines.length > room ? line.replace(/[\s,.;]*\S*$/, ' …') : line, pad, y + 46); y += 76; });
  }

  g.font = '700 50px "Alegreya Sans"'; g.fillStyle = WINE;
  g.fillText(section.dataset.read + '  →', pad, h - pad - 4);
}

// The services come from the list on this same page, which follows the roster
function readRoster(wall) {
  const day = document.querySelector('.services .day');
  if (!day) return;
  const label = document.querySelector('.services .dates button')?.textContent;
  wall.lines = [...day.querySelectorAll('li')].map((li) => [li.querySelector('.time').textContent, [li.querySelector('.where strong').textContent, li.querySelector('.where a')?.textContent.replace(/\u00ad/g, '')].filter(Boolean).join(', ')]);
  wall.date = label;
}

function buildWalls() {
  const edge = new THREE.MeshLambertMaterial({ color: '#d9b99c' });
  for (const wall of walls) {
    const c = paint(1536, 1220, () => {}), g = c.getContext('2d'), map = texture(c);
    let picture = null;
    const redraw = () => {
      const shown = { ...wall };
      if (wall.roster) readRoster(shown);
      drawWall(g, shown, picture);
      map.needsUpdate = true;
      draw();
    };
    const mesh = add(new THREE.PlaneGeometry(PANEL_W, PANEL_H), new THREE.MeshLambertMaterial({ map, color: '#a39c98', emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.56 }), wall.side * (HALF - 0.16), PANEL_Y, wall.z);
    mesh.rotation.y = -wall.side * Math.PI / 2;
    mesh.userData.wall = wall;
    panels.push(mesh);
    const frame = add(new THREE.BoxGeometry(0.14, PANEL_H + 0.24, PANEL_W + 0.1), edge, wall.side * (HALF - 0.08), PANEL_Y, wall.z);
    frame.name = 'frame';
    redraw();
    if (wall.photo) { const img = new Image(); img.onload = () => { picture = img; redraw(); }; img.src = wall.photo; }
    if (wall.roster) document.addEventListener('gkin:roster', redraw);
  }
}

// ---------- The route

const turn = 1.0;
const route = [
  { x: 0, y: 2.1, z: 29, yaw: 0, pitch: 0.14 },
  { x: 0, y: 2.1, z: 11, yaw: 0, pitch: 0.13 },
  { x: 0, y: 2.2, z: -3, yaw: 0, pitch: 0.03 },
  ...walls.map((w) => ({ x: -w.side * 3.1, y: 2.7, z: w.z + 4, yaw: -w.side * turn, pitch: 0.04, wall: w })),
  { x: 0, y: 2.4, z: END + 15, yaw: 0, pitch: 0.12 },
  { x: 0, y: 2.3, z: END + 1.1, yaw: 0, pitch: 0 },
];
const LAST = route.length - 1;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);

function placeOn(t) {
  const i = Math.min(LAST - 1, Math.floor(t)), u = t - i, e = mix(u, smooth(u), 0.8), a = route[i], b = route[i + 1];
  return Object.fromEntries(['x', 'y', 'z', 'yaw', 'pitch'].map((k) => [k, mix(a[k], b[k], e)]));
}

// ---------- Moving

let renderer, doors, near, far;
let shown = 0;             // place on the route now in view
let walking = null;        // moving by key or button: { goal, held, direction, at }
let opening = null;        // walking up to a wall before its page opens
let hover = null;
let running = false, dirty = true, visible = true, previous = 0;
const pointer = { x: 0, y: 0, lookX: 0, lookY: 0 };
const draw = () => { dirty = true; wake(); };

const track = () => section.offsetHeight - view.offsetHeight;
const sectionTop = () => section.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(view).top);
const scrolled = () => clamp((scrollY - sectionTop()) / track(), 0, 1) * LAST;
const scrollToPlace = (t) => scrollTo({ top: sectionTop() + (t / LAST) * track(), behavior: 'instant' });
const inCastle = () => section.getBoundingClientRect().bottom >= innerHeight - 1;

function leave() {
  walking = null;
  scrollTo({ top: section.getBoundingClientRect().bottom + scrollY - parseFloat(getComputedStyle(view).top), behavior: calm.matches ? 'instant' : 'smooth' });
}

function step(direction, held = false) {
  const at = walking?.at ?? scrolled();
  if (direction > 0 && at > LAST - 0.05) return leave();
  // a second press while still walking goes one stop further
  const from = walking && walking.direction === direction ? walking.goal : at;
  const goal = clamp(direction > 0 ? Math.floor(from + 1.02) : Math.ceil(from - 1.02), 0, LAST);
  if (calm.matches) return scrollToPlace(goal);
  walking = { goal, held, direction, at };
  wake();
}

const FORWARD = ['ArrowUp', 'ArrowRight'], BACK = ['ArrowDown', 'ArrowLeft'];
addEventListener('keydown', (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !inCastle() || e.target.closest?.('input, textarea, select, .main-menu, .menu-button')) return;
  const direction = FORWARD.includes(e.key) ? 1 : BACK.includes(e.key) ? -1 : 0;
  if (direction) {
    e.preventDefault();
    if (e.repeat) { if (walking) walking.held = true; else if (scrolled() < LAST - 0.05) step(direction, true); } else step(direction);
  } else if (e.key === 'Enter' && (e.target === document.body || e.target === canvas) && current()) {
    open(current());
  }
});
addEventListener('keyup', (e) => {
  if (!walking || ![...FORWARD, ...BACK].includes(e.key) || !walking.held) return;
  walking.held = false;
  walking.goal = clamp(walking.direction > 0 ? Math.ceil(walking.at) : Math.floor(walking.at), 0, LAST);
});
for (const type of ['wheel', 'touchstart']) addEventListener(type, () => { walking = null; }, { passive: true });
addEventListener('scroll', draw, { passive: true });
view.querySelector('.castle-back').addEventListener('click', () => step(-1));
view.querySelector('.castle-on').addEventListener('click', () => step(1));

const current = () => route[Math.round(shown)].wall || null;

const ray = new THREE.Raycaster();
function wallAt(e) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
  const hit = ray.intersectObjects(scene.children.filter((o) => o.isMesh && !o.material.transparent && o.name !== 'frame'))[0];
  return hit?.object.userData.wall || null;
}
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const r = canvas.getBoundingClientRect();
  pointer.x = (e.clientX - r.left) / r.width - 0.5; pointer.y = (e.clientY - r.top) / r.height - 0.5;
  hover = wallAt(e);
  canvas.style.cursor = hover ? 'pointer' : '';
  draw();
});
canvas.addEventListener('pointerleave', () => { pointer.x = pointer.y = 0; hover = null; draw(); });
canvas.addEventListener('click', (e) => { const wall = wallAt(e); if (wall) open(wall); });

function open(wall) {
  if (opening) return;
  walking = null;
  if (calm.matches) { location.href = wall.url; return; }
  opening = { wall, start: performance.now(), time: 0, from: { x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: camera.rotation.y, pitch: camera.rotation.x } };
  wake();
}
// Coming back with the browser's Back button
addEventListener('pageshow', (e) => { if (e.persisted) { opening = null; view.classList.remove('is-opening'); draw(); } });

function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // On a narrow screen look wider, so a whole wall still fits
  const wide = THREE.MathUtils.degToRad(56);
  camera.fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(wide / 2) / camera.aspect)), 48, 84);
  camera.updateProjectionMatrix();
  draw();
}

function labels() {
  const wall = current();
  view.classList.toggle('at-start', shown < 0.5);
  openLink.hidden = !wall;
  if (wall && openLink.dataset.for !== wall.url) {
    openLink.dataset.for = wall.url;
    openLink.href = wall.url;
    openLink.textContent = `${section.dataset.open} ${wall.title}`;
  }
}

function frame(now) {
  running = false;
  if (!visible) return;
  const dt = clamp((now - previous) / 1000 || 0.016, 0, 0.05); // the clock can appear to run back after a pause
  previous = now;

  if (walking) {
    const w = walking;
    w.at += w.direction * dt * 0.85;
    if (w.held) w.goal = w.direction > 0 ? LAST : 0;
    if ((w.goal - w.at) * w.direction <= 0) { w.at = w.goal; walking = null; }
    scrollToPlace(w.at);
  }
  const target = scrolled();
  shown = calm.matches ? target : mix(shown, target, 1 - Math.exp(-dt * 9));
  if (Math.abs(shown - target) < 0.0005) shown = target;

  let place = placeOn(shown);
  if (camera.aspect < 1) place.yaw *= 1.17; // turn further on a narrow screen, to fit the whole wall
  if (opening) {
    opening.time = clamp((now - opening.start) / 900, 0, 1); // by the clock, so a slow computer does not wait longer
    const { wall, from, time } = opening, e = smooth(time);
    const distance = Math.min(PANEL_H / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.05, HALF * 2 - 1);
    const to = { x: wall.side * (HALF - distance), y: PANEL_Y, z: wall.z, yaw: -wall.side * Math.PI / 2, pitch: 0 };
    place = Object.fromEntries(Object.keys(to).map((k) => [k, mix(from[k], to[k], e)]));
    view.classList.toggle('is-opening', time > 0.6);
    if (time === 1 && !opening.done) { opening.done = true; location.href = wall.url; }
  } else if (!calm.matches) {
    pointer.lookX = mix(pointer.lookX, pointer.x, 1 - Math.exp(-dt * 5));
    pointer.lookY = mix(pointer.lookY, pointer.y, 1 - Math.exp(-dt * 5));
    place.yaw -= pointer.lookX * 0.14;
    place.pitch -= pointer.lookY * 0.08;
  }
  camera.position.set(place.x, place.y, place.z);
  camera.rotation.set(place.pitch, place.yaw, 0, 'YXZ');

  // Gate opens while walking up to it
  const gate = smooth(clamp((shown - 0.55) / 0.9, 0, 1));
  for (const door of doors) door.rotation.y = -door.userData.side * gate * 1.75;

  // Two lamps walk along; the torches themselves only glow
  const time = calm.matches ? 0 : now / 1000, flicker = 1 + Math.sin(time * 9) * 0.03 + Math.sin(time * 23) * 0.02;
  near.position.set(place.x * 0.4, 4.4, place.z - 3); near.intensity = 46 * flicker;
  far.position.set(0, 5.4, Math.min(place.z - 17, -8)); far.intensity = 70 * flicker;
  for (const f of flames) {
    const s = 1 + Math.sin(time * 8 + f.phase) * 0.09 + Math.sin(time * 19 + f.phase * 3) * 0.05;
    f.flame.scale.y = 0.64 * f.size * s; f.glow.scale.setScalar(3.4 * f.size * (0.94 + 0.06 * s));
  }
  for (const p of panels) p.material.emissiveIntensity = p.userData.wall === hover ? 0.74 : 0.56;

  renderer.render(scene, camera);
  labels();
  dirty = false;
  if (!opening?.done && (!calm.matches || walking || shown !== target)) wake();
}
function wake() { if (!running && renderer && visible) { running = true; requestAnimationFrame(frame); } }

// ---------- Start

try {
  await Promise.all(['800', '700', '500', '400'].map((weight) => document.fonts.load(`${weight} 50px "Alegreya Sans"`)));
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  scene.add(new THREE.HemisphereLight('#ffe6cf', '#7a4650', 1.55));
  const dusk = new THREE.DirectionalLight('#ffb27a', 0.9); dusk.position.set(-14, 16, 40); dusk.target.position.set(0, 4, 0); scene.add(dusk);
  near = new THREE.PointLight('#ffc27a', 46, 26, 1.7); far = new THREE.PointLight('#ffb060', 70, 34, 1.6); scene.add(near, far);
  doors = buildOutside();
  buildHall();
  buildWalls();
  shown = scrolled();
  resize();
  new ResizeObserver(resize).observe(view);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; previous = performance.now(); wake(); }).observe(view);
  calm.addEventListener('change', draw);
  view.classList.add('is-ready');
} catch (error) {
  console.error(error);
  document.documentElement.classList.remove('has-castle');
}
