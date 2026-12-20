/**
 * A maquete em 3D (three.js): terreno com a pintura, base de "maquete", árvores
 * onde o satélite vê mata, construções do OpenStreetMap e o sol na hora escolhida.
 * Tudo em metros dentro de `model`, que é escalado para 1 unidade = 1 m na mesa (RA).
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { DemGrid } from "@/mapa/relevo/dem";
import { latToTileY, lonToTileX, pixelMeters, tileYToLat } from "@/mapa/relevo/dem";
import type { Position } from "@/mapa/geo/geometry";
import type { VigorGrid } from "@/mapa/vigor";
import type { OsmFeatures } from "./osm";
import { farmLocalTime, sunPosition } from "./sol";

const TILE = 256;
/** Largura da maquete na mesa, em metros (realidade aumentada e arquivos baixados). */
export const LARGURA_NA_MESA = 0.8;
/** NDVI a partir do qual, fora dos Pastos, contamos como mata. */
export const NDVI_MATA = 0.72;

export interface SceneOptions {
  exagero: number;
  arvores: boolean;
  construcoes: boolean;
  dia: string;
  hora: number;
}

/** Coordenadas locais (metros) da grade de altitudes. */
export class Frame {
  readonly cell: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly lon: number;
  readonly lat: number;
  constructor(readonly g: DemGrid) {
    this.lat = tileYToLat(g.y0 + g.height / 2 / TILE, g.zoom);
    this.lon = (g.corners[0][0] + g.corners[1][0]) / 2;
    this.cell = pixelMeters(this.lat, g.zoom);
    this.widthM = g.width * this.cell;
    this.heightM = g.height * this.cell;
  }
  /** lon/lat -> (x leste, z sul) em metros a partir do centro. */
  xz(p: Position): [number, number] {
    const c = (lonToTileX(p[0], this.g.zoom) - this.g.x0) * TILE;
    const r = (latToTileY(p[1], this.g.zoom) - this.g.y0) * TILE;
    return [(c - this.g.width / 2) * this.cell, (r - this.g.height / 2) * this.cell];
  }
  /** Altitude (m) no ponto local, interpolada. */
  elevAt(x: number, z: number): number {
    const g = this.g;
    const c = Math.max(0, Math.min(g.width - 1.001, x / this.cell + g.width / 2 - 0.5));
    const r = Math.max(0, Math.min(g.height - 1.001, z / this.cell + g.height / 2 - 0.5));
    const c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0;
    const e = (cc: number, rr: number) => g.elev[rr * g.width + cc];
    return e(c0, r0) * (1 - fc) * (1 - fr) + e(c0 + 1, r0) * fc * (1 - fr) + e(c0, r0 + 1) * (1 - fc) * fr + e(c0 + 1, r0 + 1) * fc * fr;
  }
}

interface Tree {
  x: number;
  z: number;
  h: number;
  r: number;
  tone: number;
}

/** Árvores onde o satélite vê mata fora dos Pastos (NDVI alto), em grade de ~18 m com sorteio. */
export function treesFromNdvi(frame: Frame, v: VigorGrid | null, max = 6000): Tree[] {
  if (!v) return [];
  const [tl, tr, , bl] = v.corners;
  let step = Math.max(1, Math.round(18 / v.resolution));
  const pick = () => {
    const out: Tree[] = [];
    let seed = 12345;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let j = 0; j < v.height; j += step) for (let i = 0; i < v.width; i += step) {
      const k = j * v.width + i;
      if (v.owner[k] || !(v.values[k] >= NDVI_MATA)) continue;
      const fx = (i + 0.5 + (rnd() - 0.5) * step) / v.width, fy = (j + 0.5 + (rnd() - 0.5) * step) / v.height;
      const lon = tl[0] + (tr[0] - tl[0]) * fx + (bl[0] - tl[0]) * fy;
      const lat = tl[1] + (tr[1] - tl[1]) * fx + (bl[1] - tl[1]) * fy;
      const [x, z] = frame.xz([lon, lat]);
      if (Math.abs(x) > frame.widthM / 2 || Math.abs(z) > frame.heightM / 2) continue;
      out.push({ x, z, h: 12 + rnd() * 10, r: 5 + rnd() * 4, tone: rnd() });
    }
    return out;
  };
  let trees = pick();
  while (trees.length > max) {
    step++;
    trees = pick();
  }
  return trees;
}

const TONS = [new THREE.Color("#2F5E3A"), new THREE.Color("#3F7345"), new THREE.Color("#567F3E")];

export class Maquete {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  /** Tudo da maquete (é o que vai para os arquivos e para a mesa). */
  readonly model = new THREE.Group();
  private sun = new THREE.DirectionalLight("#FFF4E0", 2.4);
  private hemi = new THREE.HemisphereLight("#DDE8F0", "#6B5B4E", 0.9);
  private table: THREE.Mesh;
  private terrain: THREE.Mesh | null = null;
  private base: THREE.Mesh | null = null;
  private treesGroup = new THREE.Group();
  private buildingsMesh: THREE.Mesh | null = null;
  private material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  private frame: Frame | null = null;
  private trees: Tree[] = [];
  private osm: OsmFeatures | null = null;
  private opts: SceneOptions = { exagero: 3, arvores: true, construcoes: true, dia: new Date().toISOString().slice(0, 10), hora: 15 };
  private raf = 0;
  private resizeObs: ResizeObserver;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.setAttribute("aria-label", "Maquete 3D da fazenda. Arraste para girar, role para aproximar.");

    this.scene.background = new THREE.Color("#E9ECE4");
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.005, 50);
    this.camera.position.set(0.12, 0.78, 1.12);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 0.08;
    this.controls.maxDistance = 3;
    this.controls.addEventListener("change", () => this.requestRender());
    this.controls.addEventListener("start", () => (this.userMoved = true));

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.002;
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = sc.bottom = -0.75;
    sc.right = sc.top = 0.75;
    sc.near = 0.01;
    sc.far = 6;
    this.scene.add(this.sun, this.sun.target, this.hemi, this.model);
    this.model.add(this.treesGroup);

    // Mesa: recebe a sombra da maquete
    this.table = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.18 }));
    this.table.rotation.x = -Math.PI / 2;
    this.table.receiveShadow = true;
    this.scene.add(this.table);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();
  }

  private resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    // Tela em pé (celular): afasta a câmera para a maquete inteira caber (até a pessoa mexer).
    if (!this.userMoved) {
      const visible = (w - this.rightInset) / h;
      const d = 1.38 * Math.max(1, 1.25 / visible);
      this.camera.position.copy(new THREE.Vector3(0.12, 0.78, 1.12).normalize().multiplyScalar(d));
    }
    if (this.rightInset) this.camera.setViewOffset(w, h, this.rightInset / 2, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  /** Painel por cima do canto direito: centraliza a maquete na parte livre da tela. */
  setRightInset(px: number) {
    this.rightInset = px;
    this.resize();
  }
  private rightInset = 0;
  private userMoved = false;

  requestRender() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      // Amortecimento do giro: continua pedindo quadros enquanto se move
      if (this.controls.update()) this.requestRender();
      this.renderer.render(this.scene, this.camera);
    });
  }

  /** Monta o terreno (com a base) e guarda os dados para árvores e construções. */
  setTerrain(grid: DemGrid, range: [number, number], ndvi: VigorGrid | null, osm: OsmFeatures) {
    this.frame = new Frame(grid);
    this.trees = treesFromNdvi(this.frame, ndvi);
    this.osm = osm;
    const s = LARGURA_NA_MESA / Math.max(this.frame.widthM, this.frame.heightM);
    this.model.scale.setScalar(s);
    this.range = range;
    this.rebuild();
  }
  private range: [number, number] = [0, 1];

  setTexture(canvas: HTMLCanvasElement) {
    const old = this.material.map;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    // Nos arquivos baixados a foto vai em JPEG (bem menor que PNG).
    t.userData.mimeType = "image/jpeg";
    t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.material.map = t;
    this.material.needsUpdate = true;
    old?.dispose();
    this.requestRender();
  }

  setOptions(o: Partial<SceneOptions>) {
    const prev = this.opts;
    this.opts = { ...prev, ...o };
    if (o.exagero !== undefined && o.exagero !== prev.exagero) this.rebuild();
    else {
      this.treesGroup.visible = this.opts.arvores;
      if (this.buildingsMesh) this.buildingsMesh.visible = this.opts.construcoes;
    }
    this.updateSun();
  }

  /** Quantas árvores e construções entraram (para mostrar na tela). */
  counts() {
    return { arvores: this.trees.length, construcoes: this.osm?.buildings.length ?? 0 };
  }

  private y(e: number) {
    return (e - this.range[0]) * this.opts.exagero;
  }

  private rebuild() {
    const f = this.frame;
    if (!f) return;
    // Malha do terreno: ~256 quadrados no lado maior, com altitude interpolada
    // (em fazenda pequena a grade de 30 m é grossa; interpolar deixa o morro liso).
    const seg = this.light ? 150 : 256;
    const sx = f.widthM / seg, sz = f.heightM / seg;
    const stepM = Math.max(sx, sz);
    const nx = Math.max(2, Math.round(f.widthM / stepM) + 1);
    const nz = Math.max(2, Math.round(f.heightM / stepM) + 1);
    const pos = new Float32Array(nx * nz * 3);
    const uv = new Float32Array(nx * nz * 2);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const u = i / (nx - 1), v = j / (nz - 1), k = j * nx + i;
      const x = (u - 0.5) * f.widthM, z = (v - 0.5) * f.heightM;
      pos[k * 3] = x;
      pos[k * 3 + 1] = this.y(f.elevAt(x, z));
      pos[k * 3 + 2] = z;
      uv[k * 2] = u;
      uv[k * 2 + 1] = v;
    }
    const idx: number[] = [];
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    if (this.terrain) {
      this.terrain.geometry.dispose();
      this.terrain.geometry = geo;
    } else {
      this.terrain = new THREE.Mesh(geo, this.material);
      this.terrain.name = "terreno";
      this.terrain.castShadow = true;
      this.terrain.receiveShadow = true;
      this.model.add(this.terrain);
    }

    // Base da maquete: paredes de "terra" descendo das bordas até o chão
    const relief = (this.range[1] - this.range[0]) * this.opts.exagero;
    const depth = Math.max(Math.max(f.widthM, f.heightM) * 0.035, relief * 0.25);
    const edge: Array<[number, number, number]> = [];
    const P = (i: number, j: number): [number, number, number] => {
      const k = j * nx + i;
      return [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
    };
    for (let i = 0; i < nx; i++) edge.push(P(i, 0));
    for (let j = 1; j < nz; j++) edge.push(P(nx - 1, j));
    for (let i = nx - 2; i >= 0; i--) edge.push(P(i, nz - 1));
    for (let j = nz - 2; j > 0; j--) edge.push(P(0, j));
    const bpos: number[] = [];
    const bidx: number[] = [];
    edge.forEach(([x, yy, z]) => bpos.push(x, yy, z, x, -depth, z));
    const n = edge.length;
    for (let i = 0; i < n; i++) {
      const a = i * 2, b = ((i + 1) % n) * 2;
      bidx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    // Fundo
    const hw = f.widthM / 2, hd = f.heightM / 2;
    const o = bpos.length / 3;
    const cx = 0, cz = 0;
    bpos.push(cx - hw, -depth, cz - hd, cx + hw, -depth, cz - hd, cx + hw, -depth, cz + hd, cx - hw, -depth, cz + hd);
    bidx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    const bgeo = new THREE.BufferGeometry();
    bgeo.setAttribute("position", new THREE.Float32BufferAttribute(bpos, 3));
    bgeo.setIndex(bidx);
    bgeo.computeVertexNormals();
    if (this.base) {
      this.base.geometry.dispose();
      this.base.geometry = bgeo;
    } else {
      this.base = new THREE.Mesh(bgeo, new THREE.MeshStandardMaterial({ color: "#A9876A", roughness: 1, side: THREE.DoubleSide }));
      this.base.name = "base";
      this.base.castShadow = true;
      this.model.add(this.base);
    }
    // A maquete fica em cima da mesa
    this.model.position.y = depth * this.model.scale.y;

    this.buildTrees();
    this.buildBuildings();
    this.updateSun();
  }

  private buildTrees() {
    const f = this.frame!;
    for (const c of [...this.treesGroup.children]) {
      this.treesGroup.remove(c);
      (c as THREE.Mesh).geometry.dispose();
    }
    if (!this.trees.length) return;
    // Arquivo baixado: no máximo ~2.500 árvores (o iPhone abre leve e rápido).
    const every = this.light ? Math.ceil(this.trees.length / 2500) : 1;
    const trees = this.trees.filter((_, i) => i % every === 0);
    // Árvore em estilo maquete: copa redonda facetada + tronco. Alturas exageradas junto com o relevo (sem passar de 2,5×).
    const vz = Math.min(2.5, Math.max(1.2, this.opts.exagero * 0.6));
    const copa = new THREE.IcosahedronGeometry(0.5, 0).translate(0, 0.5, 0);
    const tronco = new THREE.CylinderGeometry(0.12, 0.16, 1, 4, 1, true).translate(0, 0.5, 0);
    const buckets = TONS.map(() => [] as THREE.BufferGeometry[]);
    const m = new THREE.Matrix4();
    const troncos: THREE.BufferGeometry[] = [];
    for (const t of trees) {
      const ground = this.y(f.elevAt(t.x, t.z));
      const h = t.h * vz;
      m.compose(new THREE.Vector3(t.x, ground + h * 0.35, t.z), new THREE.Quaternion(), new THREE.Vector3(t.r * 2, h * 0.65, t.r * 2));
      buckets[Math.min(TONS.length - 1, Math.floor(t.tone * TONS.length))].push(copa.clone().applyMatrix4(m));
      m.compose(new THREE.Vector3(t.x, ground - 0.5, t.z), new THREE.Quaternion(), new THREE.Vector3(t.r, h * 0.3 + 0.5, t.r));
      troncos.push(tronco.clone().applyMatrix4(m));
    }
    buckets.forEach((list, i) => {
      if (!list.length) return;
      const mesh = new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({ color: TONS[i], roughness: 0.9, flatShading: true }));
      mesh.name = `arvores-${i}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.treesGroup.add(mesh);
      list.forEach((g) => g.dispose());
    });
    const tm = new THREE.Mesh(mergeGeometries(troncos), new THREE.MeshStandardMaterial({ color: "#5B4331", roughness: 1 }));
    tm.name = "troncos";
    this.treesGroup.add(tm);
    troncos.forEach((g) => g.dispose());
    copa.dispose();
    tronco.dispose();
    this.treesGroup.visible = this.opts.arvores;
  }

  private buildBuildings() {
    const f = this.frame!;
    if (this.buildingsMesh) {
      this.model.remove(this.buildingsMesh);
      this.buildingsMesh.geometry.dispose();
      this.buildingsMesh = null;
    }
    const list = this.osm?.buildings ?? [];
    const geos: THREE.BufferGeometry[] = [];
    const vz = Math.min(2.5, Math.max(1.2, this.opts.exagero * 0.6));
    for (const b of list) {
      const pts = b.ring.map((p) => f.xz(p));
      if (pts.length < 3 || pts.some(([x, z]) => Math.abs(x) > f.widthM / 2 || Math.abs(z) > f.heightM / 2)) continue;
      const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
      const ground = Math.min(...pts.map(([x, z]) => this.y(f.elevAt(x, z))));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: b.height * vz, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, ground - 0.3, 0);
      geos.push(geo.index ? geo.toNonIndexed() : geo);
      if (geo.index) geo.dispose();
    }
    if (!geos.length) return;
    const mesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ color: "#EDE6D8", roughness: 0.8 }));
    mesh.name = "construcoes";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = this.opts.construcoes;
    this.buildingsMesh = mesh;
    this.model.add(mesh);
    geos.forEach((g) => g.dispose());
  }

  /** Sol na posição real para o dia e a hora da fazenda. */
  updateSun() {
    const f = this.frame;
    const lat = f?.lat ?? -15, lon = f?.lon ?? -50;
    const { azimuth, elevation } = sunPosition(farmLocalTime(this.opts.dia, this.opts.hora, lon), lat, lon);
    const el = Math.max(2, elevation) * (Math.PI / 180);
    const az = azimuth * (Math.PI / 180);
    // x leste, z sul: azimute a partir do norte (−z), no sentido horário
    const d = 3;
    this.sun.position.set(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, -Math.cos(az) * Math.cos(el) * d);
    this.sun.target.position.set(0, 0, 0);
    const day = elevation > 0;
    const low = Math.max(0, Math.min(1, elevation / 25));
    this.sun.intensity = day ? 0.6 + 2.2 * low : 0.15;
    this.sun.color.set(day ? new THREE.Color("#FFB070").lerp(new THREE.Color("#FFF6E8"), low) : new THREE.Color("#8FA3C8"));
    this.hemi.intensity = day ? 0.55 + 0.5 * low : 0.25;
    this.scene.background = new THREE.Color(day ? "#E9ECE4" : "#3A4250");
    this.requestRender();
  }

  /** Versão mais leve para os arquivos baixados. */
  private light = false;

  /** Maquete sem a mesa, pronta para exportar (malha e árvores mais leves). */
  exportRoot(): THREE.Group {
    const root = new THREE.Group();
    root.name = "maquete";
    this.light = true;
    this.rebuild();
    const copy = this.model.clone(true);
    // A cópia fica com geometrias próprias; a tela volta para a versão completa.
    copy.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry = mesh.geometry.clone();
    });
    this.light = false;
    this.rebuild();
    // Arquivo com a maquete apoiada no chão (y = 0 na base)
    root.add(copy);
    const hidden: THREE.Object3D[] = [];
    root.traverse((o) => {
      if (!o.visible) hidden.push(o);
    });
    hidden.forEach((o) => o.parent?.remove(o));
    return root;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
    this.material.map?.dispose();
    this.material.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
