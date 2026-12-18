// 3D 보기: 이 모듈은 3D 화면을 처음 열 때만 불러온다 (three.js 는 무겁기 때문)
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ManifoldToplevel } from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import type { CadDoc } from './model';
import { is3D, isFlat3D, isVisible } from './model';
import { entityPrims, primsBBox } from './geom';
import { buildSolid, loadManifold, type SolidResult } from './solid';

export interface View3D {
  update(doc: CadDoc): void;
  resize(): void;
  /** 지금 문서의 3D 솔리드 (합치기/빼기 적용). 없으면 null */
  solid(): SolidResult | null;
  dispose(): void;
}

/** 솔리드 계산기(WASM)를 불러온 뒤 3D 화면을 만든다 */
export async function open3D(container: HTMLElement, initial: CadDoc): Promise<View3D> {
  return mount3D(container, initial, await loadManifold(() => wasmUrl));
}

function mount3D(container: HTMLElement, initial: CadDoc, M: ManifoldToplevel): View3D {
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
  // 휠 확대/축소는 마우스 포인터가 가리키는 곳으로
  controls.zoomToCursor = true;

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
  let lastDoc = initial;
  // 높이 없는 2D 도형(회전 축, 아직 돌출 안 한 스케치)을 바닥에 선으로 보일지. 켜고 끈 값은 기억
  const FLAT_KEY = 'angelcad.flat3d';
  let showFlat = localStorage.getItem(FLAT_KEY) !== 'off';
  const flatBox = document.createElement('label');
  flatBox.className = 'flat3d';
  flatBox.innerHTML = '<input type="checkbox"/> 바닥 스케치';
  flatBox.title = '높이가 없는 2D 도형(회전 축, 돌출 전 스케치)을 바닥에 선으로 보이기';
  const flatChk = flatBox.querySelector('input')!;
  flatChk.checked = showFlat;
  flatChk.addEventListener('change', () => {
    showFlat = flatChk.checked;
    localStorage.setItem(FLAT_KEY, showFlat ? 'on' : 'off');
    update(lastDoc);
  });
  container.appendChild(flatBox);
  let last: SolidResult | null = null;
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

  // 투상도·시트·치수는 도면 종이 위 주석이라 3D 에 넣지 않음 (넣으면 회전/확대 중심이 부품에서 벗어남)
  const flatEnts = (doc: CadDoc) => doc.entities.filter((e) => isVisible(doc, e) && isFlat3D(e));
  const sceneBBox = (doc: CadDoc) =>
    primsBBox(doc.entities.filter((e) => isVisible(doc, e) && (isFlat3D(e) || is3D(e))).flatMap((e) => entityPrims(e, doc.dimStyle)));

  function update(doc: CadDoc) {
    lastDoc = doc;
    clear(model);
    clear(helpers);
    const solidMat = new THREE.MeshStandardMaterial({ color: 0x8fb8e8, metalness: 0.1, roughness: 0.55 });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x1a3550 });
    const flatMat = new THREE.LineBasicMaterial({ color: 0xd0d6de });
    // 돌출/회전 도형을 합치고 빼서 실제로 프린트될 모양 하나로
    last = buildSolid(M, doc);
    if (last) {
      const idx = new THREE.BufferGeometry();
      idx.setAttribute('position', new THREE.BufferAttribute(last.mesh.positions, 3));
      idx.setIndex(new THREE.BufferAttribute(last.mesh.indices, 1));
      const geo = idx.toNonIndexed();
      idx.dispose();
      geo.computeVertexNormals();
      model.add(new THREE.Mesh(geo, solidMat));
      helpers.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat));
    }
    for (const e of showFlat ? flatEnts(doc) : []) {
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
    const bb = sceneBBox(doc) ?? { minX: -50, minY: -50, maxX: 50, maxY: 50 };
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
    const bb = sceneBBox(doc);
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
    solid: () => last,
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      clear(model);
      clear(helpers);
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      flatBox.remove();
    },
  };
}
