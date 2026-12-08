import assert from 'node:assert/strict';
import { CLASS_ORDER, CLASSES } from '../src/data.js';
import { glove, loft } from '../src/character-mesh.js';
import { buildDwarf, buildViewModels } from '../src/models.js';

function checkAttributes(mesh, label) {
  const count = mesh.getAttribute('position').count;
  assert.ok(count > 0, label);
  for (const [name, attr] of Object.entries(mesh.attributes)) {
    assert.equal(attr.count, count, label + ' ' + name);
    assert.ok(attr.array.every(Number.isFinite), label + ' ' + name + ' contains non-finite values');
  }
}

function checkClosedSkin(mesh, label) {
  checkAttributes(mesh, label);
  const count = mesh.attributes.position.count;
  const vertices = Array.from({ length: count }, (_, i) => i);
  const root = (i) => {
    while (vertices[i] !== i) i = vertices[i];
    return i;
  };
  const edges = new Map();
  const faces = mesh.index.array;
  for (let i = 0; i < faces.length; i += 3) {
    for (let edge = 0; edge < 3; edge++) {
      const a = faces[i + edge], b = faces[i + (edge + 1) % 3];
      assert.ok(a < count && b < count && a !== b, label + ' invalid edge');
      const key = Math.min(a, b) * count + Math.max(a, b);
      const previous = edges.get(key) || { uses: 0, direction: 0 };
      previous.uses++;
      previous.direction += a < b ? 1 : -1;
      edges.set(key, previous);
      vertices[root(a)] = root(b);
    }
  }
  assert.equal(new Set(vertices.map((_, i) => root(i))).size, 1, label + ' disconnected');
  for (const { uses, direction } of edges.values()) {
    assert.equal(uses, 2, label + ' non-manifold edge');
    assert.equal(direction, 0, label + ' inconsistent face orientation');
  }
}

for (const pose of ['pistol', 'shaft', 'cradle', 'hold']) {
  for (const side of [-1, 1]) {
    const mesh = glove(pose, side);
    checkClosedSkin(mesh, pose + ' ' + side);
    mesh.dispose();
  }
}
checkClosedSkin(loft([[0,0,0,0.2,0.15],[0.1,0.3,0,0.15,0.12],[0.15,0.5,-0.2,0.08,0.06]]), 'bent loft');

const viewModels = buildViewModels();
for (const cls of CLASS_ORDER) {
  for (const id of CLASSES[cls].slots) assert.ok(viewModels[id], cls + ' missing ' + id);
  const model = buildDwarf(cls);
  for (const part of ['body', 'armR', 'supportArm', 'relaxedArm', 'saluteArm', 'legL', 'legR']) {
    checkAttributes(model[part], cls + ' ' + part);
    model[part].dispose();
  }
}
for (const [id, model] of Object.entries(viewModels)) {
  const meshes = model.isBufferGeometry ? [model] : Object.values(model).filter((v) => v?.isBufferGeometry);
  for (const mesh of meshes) {
    checkAttributes(mesh, id);
    mesh.dispose();
  }
}
console.log('Verified 8 glove meshes, 4 dwarves and ' + Object.keys(viewModels).length + ' viewmodels.');
