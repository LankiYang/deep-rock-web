import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

const axisX = new Vector3(1, 0, 0);
const axisZ = new Vector3(0, 0, 1);
const oval = (value, exponent) => Math.sign(value) * Math.pow(Math.abs(value), exponent);

// A closed loft with shared vertices and smooth normals. Sections are
// [centerX, centerY, centerZ, halfWidth, halfDepth], ordered along the limb.
export function loft(sections, sides = 18, exponent = 1, sculpt = null) {
  const centers = sections.map(([x, y, z]) => new Vector3(x, y, z));
  const vertices = [];
  const indices = [];
  for (let row = 0; row < sections.length; row++) {
    const center = centers[row];
    const tangent = new Vector3().subVectors(
      centers[Math.min(row + 1, centers.length - 1)], centers[Math.max(row - 1, 0)]
    ).normalize();
    const ref = Math.abs(tangent.x) > 0.92 ? axisZ : axisX;
    const across = ref.clone().addScaledVector(tangent, -ref.dot(tangent)).normalize();
    const depth = new Vector3().crossVectors(tangent, across);
    const [, , , width, thickness] = sections[row];
    for (let i = 0; i < sides; i++) {
      const theta = i * Math.PI * 2 / sides;
      const p = center.clone()
        .addScaledVector(across, width * oval(Math.cos(theta), exponent))
        .addScaledVector(depth, thickness * oval(Math.sin(theta), exponent));
      if (sculpt) sculpt(p, theta, row);
      vertices.push(p.x, p.y, p.z);
      if (row === 0) continue;
      const next = (i + 1) % sides;
      const prev = (row - 1) * sides;
      const base = row * sides;
      indices.push(prev + i, prev + next, base + i, prev + next, base + next, base + i);
    }
  }
  const top = (sections.length - 1) * sides;
  const cap = vertices.length / 3;
  centers[0].toArray(vertices, vertices.length);
  centers.at(-1).toArray(vertices, vertices.length);
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    indices.push(cap, next, i, cap + 1, top + i, top + next);
  }
  return mesh(vertices, indices);
}

function mesh(vertices, indices) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function ellipsoid(x, y, z, rx, ry, rz) {
  return (px, py, pz) =>
    (Math.hypot((px - x) / rx, (py - y) / ry, (pz - z) / rz) - 1) * Math.min(rx, ry, rz);
}

function taperedBone([ax, ay, az, r0], [bx, by, bz, r1]) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const ll = dx * dx + dy * dy + dz * dz;
  return (x, y, z) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / ll));
    return Math.hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - (r0 + (r1 - r0) * t);
  };
}

function smoothUnion(a, b, width) {
  const h = Math.max(width - Math.abs(a - b), 0) / width;
  return Math.min(a, b) - h * h * width * 0.25;
}

const cornerOffsets = [[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]];
const tetrahedra = [[0,1,3,7],[0,3,2,7],[0,2,6,7],[0,6,4,7],[0,4,5,7],[0,5,1,7]];

// A consistent tetrahedral split avoids ambiguous cells where two fingers
// almost touch. The two sides of each cube face share their diagonal.
function gloveSurface(field) {
  const step = 0.005;
  const x0 = -0.081, y0 = -0.044, z0 = -0.154;
  const nx = 34, ny = 31, nz = 39;
  const plane = nx * ny;
  const id = (i, j, k) => i + nx * j + plane * k;
  const values = new Float32Array(plane * nz);
  const offset = cornerOffsets.map(([x, y, z]) => id(x, y, z));
  const edgeVertices = new Map();
  const vertices = [], indices = [];

  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const d = field(x0 + i * step, y0 + j * step, z0 + k * step);
        values[id(i,j,k)] = Math.abs(d) < 1e-7 ? 1e-7 : d;
      }
    }
  }
  const vertex = (base, i, j, k, a, b) => {
    const ia = base + offset[a], ib = base + offset[b];
    const key = Math.min(ia, ib) * values.length + Math.max(ia, ib);
    if (edgeVertices.has(key)) return edgeVertices.get(key);
    const t = values[ia] / (values[ia] - values[ib]);
    const p = cornerOffsets[a], q = cornerOffsets[b];
    const index = vertices.length / 3;
    vertices.push(
      x0 + (i + p[0] + (q[0] - p[0]) * t) * step,
      y0 + (j + p[1] + (q[1] - p[1]) * t) * step,
      z0 + (k + p[2] + (q[2] - p[2]) * t) * step,
    );
    edgeVertices.set(key, index);
    return index;
  };
  const aPos = new Vector3(), bPos = new Vector3(), cPos = new Vector3(), cross = new Vector3();
  const direction = new Vector3();
  const triangle = (a,b,c) => {
    aPos.fromArray(vertices,a*3);
    bPos.fromArray(vertices,b*3).sub(aPos);
    cPos.fromArray(vertices,c*3).sub(aPos);
    if (cross.crossVectors(bPos,cPos).dot(direction) > 0) indices.push(a,b,c);
    else indices.push(a,c,b);
  };
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const cell = id(i,j,k);
        const first = values[cell] < 0;
        if (offset.every((o) => (values[cell + o] < 0) === first)) continue;
        const point = (a,b) => vertex(cell,i,j,k,a,b);
        for (const tetra of tetrahedra) {
          const inside = [], outside = [];
          for (const c of tetra) (values[cell + offset[c]] < 0 ? inside : outside).push(c);
          if (!inside.length || !outside.length) continue;
          // Any vector from an interior to an exterior corner points out of the polygon.
          direction.fromArray(cornerOffsets[outside[0]]).sub(aPos.fromArray(cornerOffsets[inside[0]]));
          if (inside.length === 1) {
            triangle(...outside.map((b) => point(inside[0],b)));
          } else if (outside.length === 1) {
            triangle(...inside.map((a) => point(a,outside[0])));
          } else {
            const [a,b] = inside, [c,d] = outside;
            const ac = point(a,c), ad = point(a,d), bc = point(b,c), bd = point(b,d);
            triangle(ac,ad,bd);
            triangle(ac,bd,bc);
          }
        }
      }
    }
  }
  return softenGlove(mesh(vertices, indices));
}

function softenGlove(geometry) {
  const position = geometry.getAttribute('position');
  const faces = geometry.index.array;
  const neighbors = Array.from({ length: position.count }, () => new Set());
  for (let i = 0; i < faces.length; i += 3) {
    for (let corner = 0; corner < 3; corner++) {
      const a = faces[i + corner], b = faces[i + (corner + 1) % 3];
      neighbors[a].add(b);
      neighbors[b].add(a);
    }
  }
  const scratch = new Float32Array(position.array.length);
  // Alternating relaxation and inflation softens sampling ridges without
  // shrinking the grip opening or changing the topology.
  for (const weight of [0.46, -0.48, 0.46, -0.48, 0.46, -0.48]) {
    for (let i = 0; i < position.count; i++) {
      const nearby = neighbors[i];
      for (let axis = 0; axis < 3; axis++) {
        const key = i * 3 + axis;
        let total = 0;
        for (const j of nearby) total += position.array[j * 3 + axis];
        scratch[key] = position.array[key] + weight * (total / nearby.size - position.array[key]);
      }
    }
    position.array.set(scratch);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

const gloves = new Map();

export function glove(pose, side) {
  const key = pose + side;
  if (!gloves.has(key)) {
    const pieces = [ellipsoid(0,-0.001,-0.044,0.044,0.025,0.047), ellipsoid(0,-0.002,-0.007,0.031,0.022,0.028)];
    const span = pose === 'cradle' ? 1.10 : 1;
    const curl = pose === 'hold' ? 0.80 : pose === 'cradle' ? 0.77 : 1;
    const fingers = [
      [0.027, 0.0108, 0.006],
      [0.009, 0.0109, 0.010],
      [-0.010, 0.0102, 0.004],
      [-0.028, 0.0090, -0.006],
    ];
    for (let i = 0; i < fingers.length; i++) {
      const [offset, r, length] = fingers[i];
      const x = offset * side * span;
      const trigger = i === 0 && pose === 'pistol';
      const points = [
        [x, -0.004, -0.067, r * 1.18],
        [x * 1.06, 0.004, -0.090 - length, r],
        [x * 1.09, trigger ? 0.017 : 0.030 * curl, -0.097 - length, r * 0.93],
        [x * 0.98, (trigger ? 0.034 : 0.059) * curl, trigger ? -0.103 - length : -0.080 - length, r * 0.81],
      ];
      for (let j = 1; j < points.length; j++) pieces.push(taperedBone(points[j - 1], points[j]));
    }
    const thumb = [
      [side * 0.025, 0.005, -0.033, 0.016],
      [side * 0.051, 0.016, -0.047, 0.013],
      [side * 0.053, 0.037, -0.069, 0.011],
      [side * 0.031, 0.053 * curl, -0.072, 0.009],
    ];
    for (let i = 1; i < thumb.length; i++) pieces.push(taperedBone(thumb[i - 1], thumb[i]));
    gloves.set(key, gloveSurface((x,y,z) => {
      let distance = pieces[0](x,y,z);
      for (let i = 1; i < pieces.length; i++) distance = smoothUnion(distance, pieces[i](x,y,z), i < 2 ? 0.011 : 0.0055);
      return distance;
    }));
  }
  return gloves.get(key).clone();
}

export function placeGlove(pose, side, wrist, rotation, scale = 1) {
  const geometry = glove(pose, side).scale(scale, scale, scale);
  geometry.rotateZ(rotation[2]).rotateX(rotation[0]).rotateY(rotation[1]);
  return geometry.translate(...wrist);
}

export function visor(width, y, z, height, arch) {
  const vertices = [], indices = [];
  const columns = 20;
  const rows = 4;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows * 2 - 1;
    for (let i = 0; i <= columns; i++) {
      const u = i / columns * 2 - 1;
      const edge = Math.pow(Math.abs(u), 4);
      vertices.push(
        width * u * (1 - 0.06 * v * v),
        y + v * height * (1 - 0.46 * edge) + arch * u * u,
        z + 0.083 * u * u + 0.009 * v * v
      );
      if (!j || !i) continue;
      const n = j * (columns + 1) + i;
      indices.push(n - columns - 2, n - 1, n - columns - 1, n - columns - 1, n - 1, n);
    }
  }
  return mesh(vertices, indices);
}
