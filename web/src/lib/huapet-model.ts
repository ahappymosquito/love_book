// Procedural HuaPet character meshes. Curved cloth, facial details and solids are merged by finish for inexpensive mobile rotation.
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type Pet = "lulu" | "lumei";
type Point = [number, number, number];
const gold = "#ffc15c", snout = "#ffa83d", orange = "#ff8d23";
const ivory = "#fff3e1", pink = "#ffaaa5", leaf = "#9ca94e", cocoa = "#562925";
const tau = Math.PI * 2;

// Frame the whole turn, including the projecting muzzle, in portrait and landscape stages.
export function stageSize(width: number, height: number) {
  const aspect = Math.max(1, width) / Math.max(1, height);
  const h = Math.max(5.35, 3.85 / aspect);
  return { width: h * aspect, height: h };
}

export function makePet(pet: Pet) {
  const girl = pet === "lumei";
  const root = new T.Group();
  root.name = pet;
  const batches: T.BufferGeometry[][] = [[], []];
  function part(geometry: T.BufferGeometry, color: string, glossy = false) {
    const mesh = geometry.index ? geometry.toNonIndexed() : geometry;
    if (mesh !== geometry) geometry.dispose();
    mesh.deleteAttribute("uv");
    const rgb = new T.Color(color);
    const colors = new Float32Array(mesh.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    mesh.setAttribute("color", new T.BufferAttribute(colors, 3));
    batches[glossy ? 1 : 0].push(mesh);
  }
  function oval(color: string, at: Point, size: Point, tilt = 0, yaw = 0, glossy = false) {
    const quality = Math.max(...size) > .42 ? 40 : Math.max(...size) > .12 ? 22 : 12;
    const shape = new T.SphereGeometry(1, quality, quality / 2);
    shape.scale(...size).rotateZ(tilt).rotateY(yaw).translate(...at);
    part(shape, color, glossy);
  }
  function line(color: string, path: Point[], radius: number, loop = false) {
    const curve = new T.CatmullRomCurve3(path.map((p) => new T.Vector3(...p)), loop);
    part(new T.TubeGeometry(curve, loop ? 144 : 18, radius, 8, loop), color);
  }
  function ring(fn: (angle: number) => Point) {
    return Array.from({ length: 120 }, (_, i) => fn(tau * i / 120));
  }

  // Parametric cloth and facial details wrap around their supporting surfaces at every viewing angle.
  function patch(color: string, point: (u: number, v: number) => Point, columns = 24, rows = 10) {
    const vertices: number[] = [], indices: number[] = [];
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= columns; x++) {
      vertices.push(...point(x / columns, y / rows));
      if (x && y) {
        const d = y * (columns + 1) + x, a = d - columns - 2;
        indices.push(a, a + 1, d, a, d, d - 1);
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    part(geometry, color);
  }

  // Pear-shaped body, tiny forward-facing feet, relaxed arms and two fabric cuffs.
  oval(girl ? pink : gold, [0, 1.646, 0], [1.01, .946, .83]);
  for (const s of [-1, 1]) {
    oval(gold, [.51 * s, .49, 0], [.365, .47, .38]);
    oval(gold, [.51 * s, .182, .11], [.365, .18, .43]);
    oval(gold, [1.08 * s, 1.72, .04], [.225, .61, .25], .62 * s);
    oval(gold, [1.34 * s, 1.34, .13], [.188, .206, .22]);
    oval(gold, [1.19 * s, 1.38, .265], [.095, .125, .105], .35 * s);
    if (girl) {
      oval(pink, [1.01 * s, 1.85, .03], [.327, .375, .36], .62 * s);
      oval("#f48f90", [1.155 * s, 1.665, .05], [.307, .08, .348], .62 * s);
    }
    const fabric = girl ? pink : ivory;

    line(fabric, ring((a) => [s * .457 + .468 * Math.sin(a), .667 + .018 * Math.sin(a * 15), .58 * Math.cos(a)]), .049, true);
  }
  function cloth(a: number, y: number, lift = 0): Point {
    const t = (y - 1.063) / .414;
    const gather = .012 * Math.cos(a * 28) * t ** 2;
    const r = 1.079 - .075 * t ** 2 - .086 * Math.max(0, -t) ** 4 + gather + lift;
    const depth = .891 - .05 * t ** 2 - .135 * Math.max(0, -t) ** 4 + gather + lift;
    return [r * Math.sin(a), y + .039 * Math.max(0, -t) ** 2 * Math.cos(2 * a), depth * Math.cos(a)];
  }
  patch(girl ? pink : ivory, (u, v) => cloth(u * tau, .649 + .79 * v), 144, 32);
  oval(girl ? pink : ivory, [0, .704, 0], [.927, .099, .72]);
  for (const s of [-1, 1]) oval(girl ? pink : ivory, [.436 * s, .76, 0], [.511, .168, .66]);
  line(girl ? "#f29799" : "#ffe4d5", ring((a) => cloth(a, 1.433)), .035, true);
  if (girl) {
    for (const s of [-1, 1]) {
      oval(ivory, [.317 * s, 2.035, .753], [.393, .205, .115], .29 * s);
      oval("#ea7c83", [.17 * s, 1.85, .862], [.075, .245, .06], .47 * s);
    }
    oval("#f29496", [0, 2, .894], [.106, .11, .091]);
    oval(ivory, [0, 1.61, .842], [.072, .071, .033]);
  } else {
    // Fitted berry motifs on the curved bloomers, including around the back.
    for (let j = 0; j < 2; j++) for (let i = 0; i < 10; i++) {
      const a = tau * (i + j * .5) / 10, y = j ? 1.26 : .922;
      function spot(color: string, x: number, dy: number, w: number, h: number, lift: number, lean = 0) {
        patch(color, (u, v) => {
          const t = v * 2 - 1;
          const width = w * Math.sqrt(1 - t ** 2) * (color === "#eb5444" ? 1 + .28 * t : 1);
          return cloth(a + x + lean * t + width * (2 * u - 1), y + dy + h * t, lift);
        }, 6, 12);
      }
      spot("#eb5444", 0, 0, .13, .143, .004);
      for (const s of [-1, 1]) {
        spot("#89964b", s * .042, .114, .045, .047, .011, -.025 * s);
        spot("#ffdc87", s * .048, .019, .012, .016, .009);
      }
      spot("#89964b", 0, .135, .023, .045, .012, .014);
      spot("#ffdc87", 0, -.059, .013, .017, .009);
    }
  }

  // Round capybara head, inset ears and eyes with two small catchlights.
  oval(gold, [0, 3.195, -.02], [1.32, 1.142, 1.064]);
  for (const s of [-1, 1]) {
    oval(gold, [s * 1.011, 3.934, -.018], [.272, .284, .193], -s * .47);
    oval("#eb9740", [s * 1.044, 3.964, .117], [.155, .171, .065], -s * .47);
    oval("#fff9f2", [s * .463, 3.594, .874], [.205, .22, .167]);
    oval("#422e2b", [s * .445, 3.582, 1.009], [.148, .168, .083], 0, 0, true);
    oval("#201b20", [s * .445, 3.568, 1.056], [.117, .137, .057], 0, 0, true);
    oval("#fffefa", [s * .445 - .045, 3.642, 1.103], [.041, .041, .021], 0, 0, true);
  }
  oval(snout, [0, 2.91, .815], [1.14, .665, .65]);
  if (girl) {
    function muzzle(x: number, y: number, depth: number): Point {
      return [x, y, .815 + .65 * Math.sqrt(1 - (x / 1.14) ** 2 - ((y - 2.91) / .665) ** 2) + depth];
    }
    patch(cocoa, (u, v) => {
      const t = u * 2 - 1;
      const top = 2.903 + .071 * t ** 2;
      const bottom = 2.974 - .327 * Math.sqrt(1 - t ** 2);
      return muzzle(.393 * t, bottom * (1 - v) + top * v, .009);
    }, 42);
    patch("#de7871", (u, v) => {
      const t = u * 2 - 1;
      return muzzle(.223 * t, 2.67 + .052 * t ** 2 + v * .093 * Math.sqrt(1 - t ** 2), .016);
    });
    for (const s of [-1, 1]) {
      patch(ivory, (u, v) => {
        const x = s * .098 + (u - .5) * .19;
        return muzzle(x, 2.903 + .071 * (x / .393) ** 2 - (1 - v) * .101 * (1 - (u * 2 - 1) ** 4) ** .25, .018);
      }, 18);
    }
    // The cap curves behind the head. Its gathered rim is tilted down towards the nape.
    function cap(a: number, t: number, rim = false): Point {
      const folds = Math.cos(14 * a);
      const phi = t * (1.28 - .686 * Math.cos(a) + .049 * folds * t);
      const radius = Math.sin(phi) * (1 + (rim ? .035 : .013) * folds);
      return [1.392 * radius * Math.sin(a), 3.195 + 1.213 * Math.cos(phi), -.02 + 1.132 * radius * Math.cos(a)];
    }
    patch(ivory, (u, v) => cap(tau * u, 1 - v), 144, 40);
    const brim = ring((a) => cap(a, 1, true));
    line("#ffede1", brim, .105, true);
    line("#ffd7cb", brim.map(([x, y, z]): Point => [x, y + .046, z - .088]), .072, true);
  } else {
    line("#b65a27", [[-.216, 2.85, 1.453], [-.119, 2.803, 1.455], [0, 2.786, 1.457], [.119, 2.803, 1.455], [.216, 2.85, 1.453]], .017);
  }

  oval(orange, [0, 4.456, -.024], [.397, girl ? .21 : .293, .358]);
  line(girl ? leaf : "#925922", [[0, 4.58, -.02], [0, 4.743, 0], [girl ? 0 : .055, 4.845, .018]], .041);
  if (girl) {
    part(new T.TorusGeometry(.607, .081, 12, 56).rotateX(Math.PI / 2).translate(0, 4.556, 0), ivory);
    for (const s of [-1, 1]) oval(leaf, [s * .169, 4.846, 0], [.211, .094, .12], .56 * s);
  }
  for (const [index, batch] of batches.entries()) {
    const merged = mergeGeometries(batch);
    batch.forEach((geometry) => geometry.dispose());
    const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: index ? .22 : .82 });
    root.add(new T.Mesh(merged, material));
  }
  return root;
}

export function disposePet(root: T.Group) {
  root.traverse((obj) => {
    if (obj instanceof T.Mesh) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
  });
}
