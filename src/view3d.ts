// 3D 보기: 이 모듈은 3D 화면을 처음 열 때만 불러온다 (three.js 는 무겁기 때문)
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import type { CadDoc, Entity } from './model';
import { isClosedShape, isVisible } from './model';
import { docBBox, entityPrims, rectPts, shapePts } from './geom';

export interface View3D {
  update(doc: CadDoc): void;
  resize(): void;
  exportSTL(): Blob;
  dispose(): void;
}

function shapeOf(e: Entity): THREE.Shape | null {
  if (!isClosedShape(e)) return null;
  const s = new THREE.Shape();
  if (e.type === 'circle') {
    s.absarc(e.c.x, e.c.y, e.r, 0, Math.PI * 2, false);
    return s;
  }
  const pts = e.type === 'rect' ? rectPts(e.a, e.b) : shapePts(e);
  s.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i].x, pts[i].y);
  s.closePath();
  return s;
}

export function mount3D(container: HTMLElement, initial: CadDoc): View3D {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1e2229);
  // CAD 와 같게 z 가 위쪽
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1e6);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(1, -1.5, 2);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xffffff, 0.5);
  fill.position.set(-1, 1, 0.5);
  scene.add(fill);

  const model = new THREE.Group();
  const helpers = new THREE.Group();
  scene.add(model, helpers);
  let framed = false;
  let raf = 0;

  function clear(g: THREE.Group) {
    for (const c of [...g.children]) {
      g.remove(c);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
    }
  }

  function update(doc: CadDoc) {
    clear(model);
    clear(helpers);
    const solidMat = new THREE.MeshStandardMaterial({ color: 0x8fb8e8, metalness: 0.1, roughness: 0.55 });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x1a3550 });
    const flatMat = new THREE.LineBasicMaterial({ color: 0xd0d6de });
    for (const e of doc.entities) {
      if (!isVisible(doc, e)) continue;
      const h = e.height ?? 0;
      const shape = shapeOf(e);
      if (shape && h > 0) {
        const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 48 });
        geo.translate(0, 0, e.elevation ?? 0);
        const mesh = new THREE.Mesh(geo, solidMat);
        model.add(mesh);
        helpers.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat));
        continue;
      }
      if (e.type === 'dim' || e.type === 'rdim' || e.type === 'text') continue;
      // 높이가 없는 도형은 바닥에 선으로 표시
      const z = e.elevation ?? 0;
      for (const p of entityPrims(e, doc.dimStyle)) {
        let pts: THREE.Vector3[] = [];
        if (p.kind === 'seg') pts = [new THREE.Vector3(p.a.x, p.a.y, z), new THREE.Vector3(p.b.x, p.b.y, z)];
        else if (p.kind === 'poly') {
          pts = p.pts.map((q) => new THREE.Vector3(q.x, q.y, z));
          if (p.closed) pts.push(pts[0].clone());
        } else if (p.kind === 'circle') {
          for (let i = 0; i <= 64; i++) {
            const a = (i / 64) * Math.PI * 2;
            pts.push(new THREE.Vector3(p.c.x + p.r * Math.cos(a), p.c.y + p.r * Math.sin(a), z));
          }
        }
        if (pts.length > 1) helpers.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), flatMat));
      }
    }
    const bb = docBBox(doc) ?? { minX: -50, minY: -50, maxX: 50, maxY: 50 };
    const size = Math.max(bb.maxX - bb.minX, bb.maxY - bb.minY, 10);
    const step = Math.pow(10, Math.floor(Math.log10(size / 2)));
    const gridSize = Math.ceil((size * 2) / step) * step;
    const grid = new THREE.GridHelper(gridSize, Math.round(gridSize / step), 0x4a5360, 0x313842);
    grid.rotation.x = Math.PI / 2;
    grid.position.set((bb.minX + bb.maxX) / 2, (bb.minY + bb.maxY) / 2, -0.01);
    helpers.add(grid);
    helpers.add(new THREE.AxesHelper(size * 0.3));
    if (!framed) {
      frame(doc);
      framed = true;
    }
  }

  function frame(doc: CadDoc) {
    const box = new THREE.Box3().setFromObject(model.children.length ? model : helpers);
    const bb = docBBox(doc);
    if (bb) box.union(new THREE.Box3(new THREE.Vector3(bb.minX, bb.minY, 0), new THREE.Vector3(bb.maxX, bb.maxY, 0)));
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 10);
    controls.target.copy(c);
    camera.position.set(c.x + r * 1.7, c.y - r * 2.3, c.z + r * 1.6);
    camera.near = r / 100;
    camera.far = r * 100;
    camera.updateProjectionMatrix();
  }

  function resize() {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  update(initial);

  const loop = () => {
    controls.update();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };
  loop();

  return {
    update,
    resize,
    exportSTL() {
      const data = new STLExporter().parse(model, { binary: true }) as DataView;
      return new Blob([data.buffer as ArrayBuffer], { type: 'model/stl' });
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      clear(model);
      clear(helpers);
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
