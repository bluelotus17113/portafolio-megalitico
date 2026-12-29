/**
 * La segunda isla: un puente bermellón y un templo zen al otro lado.
 *
 * La isla de la fuente era el final del camino. Ésta es lo que hay DESPUÉS de
 * llegar: escalinata, trilito, fuente, puente, portal y templo van todos en la
 * misma recta, así que desde el último peldaño ya se ve adónde se puede seguir.
 *
 * ── Ejes ───────────────────────────────────────────────────────────────────
 *
 * Todo este fichero trabaja en coordenadas del templo: el origen es el centro
 * de su isla, −Z mira a la isla de la fuente —por ahí se llega— y +Z es el
 * fondo. Quien lo coloca lo gira; aquí dentro no hay ni un seno de más.
 *
 * ── Un material para casi todo ─────────────────────────────────────────────
 *
 * Madera, yeso, teja y dorados comparten UNA malla con color por vértice. El
 * templo son más de mil piezas; por separado serían mil llamadas de dibujo
 * para algo que no se mueve nunca. Lo que sí cambia —el papel que se enciende
 * de noche, los pétalos, el bambú que bascula— va aparte.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  aguaMesh, apagarNube, cespedGeometry, cespedMaterial, cuerpoGeometry, formaIsla, mecer, nube, tierraMesh,
} from './IslaFlotante.js';
import { cristales, espolones, fragmentos, hiedra, raices, tuboAfilado } from './IslaDetalles.js';
import { createBoulder, createSlab, createStone, stoneMesh } from './StoneFactory.js';
import { barkMaterial, createTree, leafMaterial } from './Tree.js';
import { applyToonShading, TOON_PRESETS } from '../vfx/toon.js';
import { clamp, lerp, makeRandom, smoothstep } from '../utils/noise.js';
import { PALETTE, SEED } from '../config.js';

export const TEMPLO_RADIO = 15.5;
const TEMPLO_QUILLA = 19;
/** De centro a centro de las dos islas, y cuánto más alta va la del templo. */
export const TEMPLO_LEJOS = 49;
export const TEMPLO_SUBE = 2.4;

/** Centro del edificio en Z, y cota del entarimado. */
const CZ = 5.7;
const PISO = 0.95;
/** Medias medidas: cuerpo cerrado y entarimado. */
const CUERPO = { x: 3.6, z: 2.7 };
// La galería tiene que dejar pasar a alguien de 90 cm entre muro y baranda.
const TARIMA = { x: 5.15, z: 4.2 };
const PORTAL_Z = -11;

const C = {
  madera: 0x5a3826, clara: 0x9a6b45, tabla: 0xa9794f, rojo: 0xb5392a, yeso: 0xf0e8d8,
  teja: 0x4b5a68, tejaClara: 0x62727f, oro: 0xd9a441, tatami: 0xb9b06a, orillo: 0x2f3b33,
  tinta: 0x1d1a1a, papel: 0xcfc3a8, bambu: 0x8fa650, petalo: 0xf4b6cb, lino: 0x7d2f3a,
};

/** Bancales de grava, a los dos lados del paso. */
const BANCALES = [
  {
    x0: -8.4, x1: -1.9, z0: -8.6, z1: -1.4,
    piedras: [[-5.9, -5.9, 0.95, 1.5], [-4.75, -5.35, 0.5, 0.8], [-6.75, -4.9, 0.46, 0.65], [-3.4, -2.9, 0.55, 0.7]],
    corros: [[-5.85, -5.5, 1.55], [-3.4, -2.9, 0.62]],
  },
  {
    x0: 1.9, x1: 8.4, z0: -8.6, z1: -1.4,
    piedras: [[3.5, -3.0, 0.6, 0.9], [4.25, -2.6, 0.34, 0.4], [6.9, -6.6, 0.5, 0.7]],
    corros: [[3.75, -2.85, 0.95], [5.7, -5.7, 1.65]],
  },
];
const MUSGO = { x: 5.7, z: -5.7, r: 1.55 };
const PILA = { x: 8.7, z: 0.9 };

/* ── El taller: geometría con color por vértice ────────────────────────── */

class Taller {
  constructor(seed) {
    this.pos = [];
    this.col = [];
    this.random = makeRandom(seed);
    this._c = new THREE.Color();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._v = new THREE.Vector3();
  }

  /** Cada pieza sale un pelo distinta de tono: veinte tablas iguales son una. */
  tinte(color, vaiven = 0.07) {
    return this._c.set(color).multiplyScalar(1 - vaiven + this.random() * vaiven * 2).clone();
  }

  tri(a, b, c, k) {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(k.r, k.g, k.b);
  }

  quad(a, b, c, d, k) {
    this.tri(a, b, c, k);
    this.tri(a, c, d, k);
  }

  /** Cualquier geometría de three, colocada y pintada. */
  geo(g, color, [x, y, z], [rx, ry, rz] = [0, 0, 0], escala = [1, 1, 1]) {
    const n = g.index ? g.toNonIndexed() : g;
    const p = n.attributes.position;
    const k = this.tinte(color);
    this._m.compose(
      new THREE.Vector3(x, y, z), this._q.setFromEuler(this._e.set(rx, ry, rz, 'YXZ')), new THREE.Vector3(...escala)
    );
    for (let i = 0; i < p.count; i++) {
      this._v.fromBufferAttribute(p, i).applyMatrix4(this._m);
      this.pos.push(this._v.x, this._v.y, this._v.z);
      this.col.push(k.r, k.g, k.b);
    }
    g.dispose();
    return this;
  }

  /** Caja con `y` en la BASE, que es como se mide en obra. */
  caja(x, y, z, w, h, d, color, giro) {
    return this.geo(new THREE.BoxGeometry(w, h, d), color, [x, y + h / 2, z], giro);
  }

  /** Cilindro o tronco de cono, también desde la base. */
  poste(x, y, z, r0, r1, h, color, lados = 10) {
    return this.geo(new THREE.CylinderGeometry(r1, r0, h, lados), color, [x, y + h / 2, z]);
  }

  /** Viga de sección rectangular que sigue una línea; apoya en ella. */
  barrido(puntos, w, h, color) {
    const k = this.tinte(color);
    const anillos = puntos.map((p, i) => {
      const a = puntos[Math.max(0, i - 1)];
      const b = puntos[Math.min(puntos.length - 1, i + 1)];
      const t = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      const s = new THREE.Vector3(-t.z, 0, t.x).normalize();
      const u = new THREE.Vector3().crossVectors(s, t);
      return [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([l, v]) => [
        p[0] + (s.x * l * w) / 2 + u.x * v * h,
        p[1] + (s.y * l * w) / 2 + u.y * v * h,
        p[2] + (s.z * l * w) / 2 + u.z * v * h,
      ]);
    });
    for (let i = 0; i + 1 < anillos.length; i++) {
      for (let e = 0; e < 4; e++) {
        const f = (e + 1) % 4;
        this.quad(anillos[i][e], anillos[i + 1][e], anillos[i + 1][f], anillos[i][f], k);
      }
    }
    const ini = anillos[0];
    const fin = anillos[anillos.length - 1];
    this.quad(ini[0], ini[1], ini[2], ini[3], k);
    this.quad(fin[3], fin[2], fin[1], fin[0], k);
    return this;
  }

  geometria() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }

  malla(nombre, material) {
    const m = new THREE.Mesh(this.geometria(), material);
    m.name = nombre;
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

/** Fábrica pintada: doble cara, que el alero se mira tanto por debajo. */
function materialFabrica() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  applyToonShading(m, { ...TOON_PRESETS.stone, rim: 0.08, key: 'zen-fabrica' });
  return m;
}

function materialVerde() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  applyToonShading(m, { ...TOON_PRESETS.terrain, key: 'zen-verde' });
  return m;
}

/** Papel de arroz: de día es papel, de noche es lo que alumbra. */
function materialPapel() {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, side: THREE.DoubleSide, emissive: 0xff9a3c, emissiveIntensity: 0,
  });
  applyToonShading(m, { ...TOON_PRESETS.terrain, key: 'zen-papel' });
  return m;
}

/* ── El tejado ─────────────────────────────────────────────────────────── */

/**
 * Tejado irimoya: faldón corrido abajo y piñón arriba.
 *
 * Es UNA función de altura, y todo lo demás —tejas, limas, canecillos, imposta—
 * le pregunta a ella. `s` va de 0 en el alero a 1 en la cumbrera. La pendiente
 * es cóncava y las esquinas del alero se levantan: esas dos curvas son las que
 * separan un tejado japonés de una tapa a cuatro aguas.
 *
 * Con `sg = 0` no hay faldón y sale un tejado a dos aguas: el del portal.
 */
function tejado(t, { cz, y, ex, ez, alto, sg, alza, vuelo, paso = 0.36 }) {
  const gx = ex - sg * ez;
  const H = (s) => alto * (0.6 * s + 0.4 * s * s);
  const sube = (s, u) => alza * Math.abs(u) ** 3 * (sg ? Math.max(0, 1 - s / sg) ** 2 : (1 - s) ** 2);
  const anchoEn = (s) => (s < sg - 1e-6 ? ex - s * ez : gx + vuelo);
  /** Aguas de delante (l = −1) y de detrás (l = 1). */
  const agua = (l, x, s, dy = 0, ancho = anchoEn(s)) => [x, y + H(s) + sube(s, Math.min(1, Math.abs(x) / ancho)) + dy, cz + l * (1 - s) * ez];
  /** Faldones de los costados. */
  const costado = (l, z, s, dy = 0) => [l * (ex - s * ez), y + H(s) + sube(s, Math.min(1, Math.abs(z) / ((1 - s) * ez))) + dy, cz + z];

  const pano = (fn, nu, nv, color) => {
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const k = t.tinte(color, 0.04);
        t.quad(fn(i / nu, j / nv), fn((i + 1) / nu, j / nv), fn((i + 1) / nu, (j + 1) / nv), fn(i / nu, (j + 1) / nv), k);
      }
    }
  };
  const seguir = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));

  for (const l of [-1, 1]) {
    for (const [dy, color] of [[0, C.teja], [-0.2, C.clara]]) {
      if (sg) {
        pano((u, v) => { const s = v * sg; const a = ex - s * ez; return agua(l, (u * 2 - 1) * a, s, dy, a); }, 26, 5, color);
        pano((u, v) => { const s = v * sg; return costado(l, (u * 2 - 1) * (1 - s) * ez, s, dy); }, 22, 5, color);
      }
      pano((u, v) => agua(l, (u * 2 - 1) * (gx + vuelo), sg + v * (1 - sg), dy, gx + vuelo), sg ? 12 : 18, 7, color);
    }

    // Tejas de cobija: un cordón por hilera, y su remate redondo en el alero.
    const limite = sg ? ex : gx + vuelo;
    const n = Math.floor((limite * 2 - 0.2) / paso);
    for (let i = 0; i <= n; i++) {
      const x = (i - n / 2) * paso;
      const hasta = Math.abs(x) <= gx || !sg ? 1 : (ex - Math.abs(x)) / ez;
      if (hasta < 0.03) continue;
      t.barrido(seguir(hasta > 0.6 ? 9 : 4, (k) => agua(l, x, k * hasta, -0.01, sg ? undefined : limite)), 0.13, 0.095, C.tejaClara);
      const p = agua(l, x, 0, 0.02, limite);
      t.geo(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 8), C.tejaClara, [p[0], p[1], p[2] + l * 0.03], [Math.PI / 2, 0, 0]);
    }
    if (sg) {
      const m = Math.floor((ez * 2 - 0.2) / paso);
      for (let i = 0; i <= m; i++) {
        const z = (i - m / 2) * paso;
        const hasta = Math.min(sg, 1 - Math.abs(z) / ez);
        if (hasta < 0.03) continue;
        t.barrido(seguir(4, (k) => costado(l, z, k * hasta, -0.01)), 0.13, 0.095, C.tejaClara);
        const p = costado(l, z, 0, 0.02);
        t.geo(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 8), C.tejaClara, [p[0] + l * 0.03, p[1], p[2]], [0, 0, Math.PI / 2]);
      }
    }

    // Imposta del alero y canecillos: el alero se ve desde abajo al entrar.
    t.barrido(seguir(26, (k) => agua(l, (k * 2 - 1) * limite, 0, -0.25, limite)), 0.1, 0.22, C.madera);
    if (sg) t.barrido(seguir(22, (k) => costado(l, (k * 2 - 1) * ez, 0, -0.25)), 0.1, 0.22, C.madera);
    const canes = Math.floor((limite * 2 - 0.5) / 0.42);
    for (let i = 0; i <= canes; i++) {
      const x = (i - canes / 2) * 0.42;
      const hasta = Math.min(0.5, sg && Math.abs(x) > gx ? (ex - Math.abs(x)) / ez : 0.5);
      if (hasta > 0.06) t.barrido(seguir(3, (k) => agua(l, x, 0.02 + k * (hasta - 0.02), -0.31, limite)), 0.09, 0.11, C.madera);
    }
    if (sg) {
      const cl = Math.floor((ez * 2 - 0.5) / 0.42);
      for (let i = 0; i <= cl; i++) {
        const z = (i - cl / 2) * 0.42;
        const hasta = Math.min(sg, 1 - Math.abs(z) / ez);
        if (hasta > 0.06) t.barrido(seguir(3, (k) => costado(l, z, 0.02 + k * (hasta - 0.02), -0.31)), 0.09, 0.11, C.madera);
      }
    }

    for (const e of [-1, 1]) {
      // Limas del faldón, con la punta que se levanta en la esquina.
      if (sg) {
        const lima = seguir(6, (k) => { const s = sg * (1 - k); return [e * (ex - s * ez), y + H(s) + sube(s, 1) + 0.03, cz + l * (1 - s) * ez]; });
        const fin = lima[lima.length - 1];
        lima.push([fin[0] + e * 0.2, fin[1] + 0.16, fin[2] + l * 0.2]);
        t.barrido(lima, 0.27, 0.22, C.teja);
        t.barrido(lima.map((p) => [p[0], p[1] + 0.2, p[2]]), 0.15, 0.1, C.tejaClara);
      }
      // Caballetes del piñón, de la cumbrera al faldón.
      const bx = e * (gx + vuelo - 0.14);
      t.barrido(seguir(7, (k) => agua(l, bx, 1 - k * (1 - sg) * 0.97, 0.02, gx + vuelo)), 0.27, 0.2, C.teja);
      // Tabla del piñón, por debajo del vuelo.
      t.barrido(seguir(8, (k) => agua(l, e * (gx + vuelo - 0.04), 1 - k * (1 - sg), -0.42, gx + vuelo)), 0.09, 0.4, C.madera);
    }
  }

  // Piñones: yeso, un tirante y el colgante dorado en el vértice.
  for (const e of [-1, 1]) {
    const x = e * (gx - 0.05);
    const k = t.tinte(C.yeso, 0.02);
    for (let j = 0; j < 8; j++) {
      const s0 = sg + ((1 - sg) * j) / 8;
      const s1 = sg + ((1 - sg) * (j + 1)) / 8;
      const [z0, z1] = [(1 - s0) * ez, (1 - s1) * ez];
      t.quad([x, y + H(s0) - 0.1, cz - z0], [x, y + H(s0) - 0.1, cz + z0], [x, y + H(s1) - 0.1, cz + z1], [x, y + H(s1) - 0.1, cz - z1], k);
    }
    const sm = lerp(sg, 1, 0.3);
    t.caja(x + e * 0.05, y + H(sm) - 0.12, cz, 0.14, 0.16, (1 - sm) * ez * 2, C.madera);
    t.caja(x + e * 0.05, y + H(sm), cz, 0.14, H(1) - H(sm) - 0.2, 0.18, C.madera);
    t.geo(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 6), C.oro, [e * (gx + vuelo + 0.03), y + H(1) - 0.42, cz], [0, 0, Math.PI / 2]);
  }

  // Cumbrera en tres hiladas, combada, con sus remates.
  const L = gx + vuelo + 0.12;
  const talla = sg ? 1 : 0.62;
  const lomo = (dy) => seguir(12, (k) => { const u = k * 2 - 1; return [u * L, y + H(1) - 0.04 + u * u * 0.14 + dy, cz]; });
  t.barrido(lomo(0), 0.5 * talla, 0.16, C.teja);
  t.barrido(lomo(0.15), 0.36 * talla, 0.34 * talla, C.tejaClara);
  t.barrido(lomo(0.15 + 0.33 * talla), 0.46 * talla, 0.09, C.teja);
  for (const e of [-1, 1]) {
    const yy = y + H(1) + 0.08;
    t.caja(e * L, yy, cz, 0.14, 0.72 * talla, 0.62 * talla, C.teja);
    t.caja(e * (L + 0.06), yy + 0.24 * talla, cz, 0.08, 0.24 * talla, 0.24 * talla, C.oro);
    // Cola que mira adentro y hacia arriba.
    t.barrido(
      [[0, 0], [0.06, 0.34], [-0.04, 0.66], [-0.26, 0.86]].map(([a, b]) => [e * (L - 0.16 + a * talla), yy + 0.4 * talla + b * talla, cz + a * 0.001]),
      0.2 * talla, 0.2 * talla, C.teja
    );
  }
}

/* ── El templo ─────────────────────────────────────────────────────────── */

/** Celosía de papel: papel en `luz`, listones en `t`. Plano a X constante o Z. */
function shoji(t, luz, x, z, ancho, y0, y1, enX = false) {
  const alto = y1 - y0;
  const poner = (o, y, w, h, d) => (enX ? t.caja(x, y, z + o, d, h, w, C.madera) : t.caja(x + o, y, z, w, h, d, C.madera));
  if (enX) luz.caja(x, y0, z, 0.03, alto, ancho, C.papel);
  else luz.caja(x, y0, z, ancho, alto, 0.03, C.papel);
  const nv = Math.round(ancho / 0.3);
  for (let i = 0; i <= nv; i++) poner((i / nv - 0.5) * ancho, y0, i % (nv / 2) ? 0.028 : 0.075, alto, 0.075);
  const nh = Math.round(alto / 0.34);
  for (let i = 0; i <= nh; i++) poner(0, y0 + (i / nh) * alto - 0.014, ancho, i % nh ? 0.028 : 0.07, 0.07);
}

/** Perfil de la ventana acampanada, la que distingue a un templo zen. */
function campana(s, k = 1) {
  s.moveTo(-0.66 * k, 0);
  s.bezierCurveTo(-0.6 * k, 0.35, -0.5 * k, 0.75, -0.52 * k, 1.0);
  s.bezierCurveTo(-0.5 * k, 1.3, -0.2 * k, 1.28, 0, 1.55 * (0.5 + k * 0.5));
  s.bezierCurveTo(0.2 * k, 1.28, 0.5 * k, 1.3, 0.52 * k, 1.0);
  s.bezierCurveTo(0.5 * k, 0.75, 0.6 * k, 0.35, 0.66 * k, 0);
  s.closePath();
  return s;
}

/** Enso: el círculo de un solo trazo, abierto y con el grosor del pincel. */
function enso(t, x, y, z, r, color, mira = -1) {
  const k = new THREE.Color(color);
  const N = 40;
  const p = (i, lado) => {
    const u = i / N;
    const a = 1.9 + u * 5.7;
    const g = r * (0.17 * Math.sin(Math.PI * Math.min(1, u * 1.25 + 0.12)) ** 0.7 + 0.02);
    const rr = r + lado * g * 0.5 + Math.sin(u * 9) * r * 0.02;
    return [x + Math.cos(a) * rr * -mira, y + Math.sin(a) * rr, z];
  };
  for (let i = 0; i < N; i++) t.quad(p(i, -1), p(i + 1, -1), p(i + 1, 1), p(i, 1), k);
}

function edificio(t, luz, solidos) {
  const F = CZ - CUERPO.z;
  const B = CZ + CUERPO.z;
  // Casi sin grosor: el cuerpo de quien pasea ya es un cuadrado de 90 cm en ejes
  // de mundo, y girado respecto al templo ocupa hasta un 41 % más.
  const GRUESO = 0.03;
  const muro = (x0, z0, x1, z1) => {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.35);
    for (let i = 0; i <= n; i++) solidos.push({ x: lerp(x0, x1, i / n), z: lerp(z0, z1, i / n), r: GRUESO, y0: PISO, y1: 4 });
  };

  // Entarimado, sobre pies derechos cortos que asoman bajo el canto.
  const tablas = 28;
  for (let i = 0; i < tablas; i++) {
    const d = (TARIMA.z * 2) / tablas;
    t.caja(0, PISO - 0.12, CZ - TARIMA.z + d * (i + 0.5), TARIMA.x * 2, 0.12, d - 0.025, C.tabla);
  }
  for (const l of [-1, 1]) {
    t.caja(0, PISO - 0.32, CZ + l * (TARIMA.z - 0.14), TARIMA.x * 2 - 0.1, 0.2, 0.16, C.madera);
    t.caja(l * (TARIMA.x - 0.14), PISO - 0.32, CZ, 0.16, 0.2, TARIMA.z * 2 - 0.1, C.madera);
  }
  for (let i = 0; i <= 6; i++) for (const l of [-1, 1]) t.caja(-4.8 + i * 1.6, 0.4, CZ + l * (TARIMA.z - 0.2), 0.17, 0.3, 0.17, C.madera);

  // Tatami con su orillo.
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      const x = -2.52 + i * 1.68;
      const z = F + 0.98 + j * 1.6;
      t.caja(x, PISO, z, 1.64, 0.035, 1.56, C.tatami);
      for (const l of [-1, 1]) t.caja(x, PISO + 0.004, z + l * 0.74, 1.64, 0.035, 0.08, C.orillo);
    }
  }

  // Pilares y ménsulas escalonadas.
  const pilares = [];
  for (const x of [-3.6, -1.2, 1.2, 3.6]) for (const l of [-1, 1]) pilares.push([x, CZ + l * CUERPO.z, 0, l]);
  for (const l of [-1, 1]) pilares.push([l * CUERPO.x, CZ, l, 0]);
  for (const [x, z, sx, sz] of pilares) {
    t.poste(x, PISO, z, 0.24, 0.2, 0.1, C.oro, 12);
    t.poste(x, PISO, z, 0.165, 0.15, 3.05, C.madera, 12);
    t.caja(x, 4.02, z, 0.46, 0.17, 0.46, C.clara);
    t.caja(x, 4.17, z, sx ? 0.18 : 1.1, 0.14, sx ? 1.1 : 0.18, C.madera);
    t.caja(x + sx * 0.3, 4.17, z + sz * 0.3, sx ? 0.9 : 0.18, 0.14, sz ? 0.9 : 0.18, C.madera);
    for (const o of [-0.45, 0, 0.45]) t.caja(x + (sx ? 0 : o), 4.3, z + (sx ? o : 0), 0.22, 0.13, 0.22, C.clara);
    t.caja(x + sx * 0.64, 4.3, z + sz * 0.64, 0.22, 0.13, 0.22, C.clara);
    if (sz === -1 || sx) solidos.push({ x, z, r: GRUESO, y0: PISO, y1: 4 });
  }
  // Vigas: durmiente, dintel, friso y carrera.
  for (const [y, h, g] of [[PISO, 0.16, 0.2], [3.0, 0.15, 0.2], [3.76, 0.26, 0.24], [4.42, 0.2, 0.24]]) {
    for (const l of [-1, 1]) {
      if (y === PISO && l < 0) for (const e of [-1, 1]) t.caja(e * 2.4, y, F, 2.4, h, g, C.madera);
      else t.caja(0, y, CZ + l * CUERPO.z, CUERPO.x * 2 + 0.5, h, g, C.madera);
      t.caja(l * CUERPO.x, y, CZ, g, h, CUERPO.z * 2 + 0.5, C.madera);
    }
  }

  // Artesonado: tapa el hueco entre los muros y el tejado, que desde dentro
  // dejaba ver el cielo por las esquinas.
  t.caja(0, 4.56, CZ, CUERPO.x * 2 + 0.1, 0.05, CUERPO.z * 2 + 0.1, C.clara);
  for (let i = 1; i < 8; i++) t.caja(-3.6 + i * 0.9, 4.47, CZ, 0.09, 0.1, CUERPO.z * 2, C.madera);
  for (let i = 1; i < 6; i++) t.caja(0, 4.47, CZ - 2.7 + i * 0.9, CUERPO.x * 2, 0.1, 0.09, C.madera);

  // Friso: yeso arriba, y sobre la puerta una celosía.
  for (const l of [-1, 1]) {
    t.caja(l * CUERPO.x, 3.15, CZ, 0.1, 0.61, CUERPO.z * 2, C.yeso);
    t.caja(0, 4.02, CZ + l * CUERPO.z, CUERPO.x * 2, 0.4, 0.08, C.yeso);
    t.caja(l * CUERPO.x, 4.02, CZ, 0.08, 0.4, CUERPO.z * 2, C.yeso);
    t.caja(l * 2.4, 3.15, F, 2.4, 0.61, 0.1, C.yeso);
  }
  t.caja(0, 3.15, B, CUERPO.x * 2, 0.61, 0.1, C.yeso);
  luz.caja(0, 3.15, F, 2.2, 0.61, 0.03, C.papel);
  for (let i = 0; i <= 16; i++) t.caja(-1.1 + i * 0.1375, 3.15, F, 0.04, 0.61, 0.08, C.madera);

  // Frente: papel a los lados y el vano abierto en medio.
  for (const e of [-1, 1]) {
    t.caja(e * 2.4, PISO + 0.16, F, 2.1, 0.5, 0.08, C.clara);
    t.caja(e * 2.4, PISO + 0.64, F, 2.1, 0.06, 0.12, C.madera);
    for (const m of [-0.52, 0.52]) shoji(t, luz, e * 2.4 + m, F, 1.02, PISO + 0.7, 3.0);
    muro(e * 1.35, F, e * CUERPO.x, F);
    muro(e * CUERPO.x, F, e * CUERPO.x, B);
  }
  muro(-CUERPO.x, B, CUERPO.x, B);

  // Costados: ventana acampanada delante, papel detrás. Fondo de yeso.
  for (const e of [-1, 1]) {
    const x = e * CUERPO.x;
    t.caja(x, PISO + 0.16, CZ - 1.35, 0.1, 1.9, 2.5, C.yeso);
    const giro = [0, (e * Math.PI) / 2, 0];
    const marco = campana(new THREE.Shape(), 1.18);
    marco.holes.push(campana(new THREE.Path()));
    for (const cara of [1, -1]) {
      const o = x + e * cara * 0.06;
      luz.geo(new THREE.ShapeGeometry(campana(new THREE.Shape()), 10), C.papel, [o, PISO + 0.46, CZ - 1.35], giro);
      t.geo(new THREE.ExtrudeGeometry(marco, { depth: 0.07, bevelEnabled: false, curveSegments: 8 }), C.madera, [o, PISO + 0.46, CZ - 1.35], giro);
      for (const b of [-0.32, -0.16, 0, 0.16, 0.32]) t.caja(o + e * cara * 0.02, PISO + 0.48, CZ - 1.35 + b, 0.03, 1.34 - Math.abs(b) * 0.5, 0.03, C.madera);
    }
    t.caja(x, PISO + 0.4, CZ - 1.35, 0.3, 0.08, 1.75, C.madera);
    t.caja(x, PISO + 0.16, CZ + 1.35, 0.08, 0.5, 2.4, C.clara);
    shoji(t, luz, x, CZ + 1.35, 2.36, PISO + 0.7, 3.0, true);
  }
  t.caja(0, PISO + 0.16, B, CUERPO.x * 2 - 0.2, 1.9, 0.1, C.yeso);
  for (const x of [-2.4, 0, 2.4]) t.caja(x, PISO + 0.9, B + 0.02, 2.2, 0.07, 0.12, C.madera);

  // Barandilla de la galería, abierta sólo donde sube la escalera.
  const baranda = (x0, z0, x1, z1) => {
    const largo = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(largo / 1.15));
    for (let i = 0; i <= n; i++) {
      const [x, z] = [lerp(x0, x1, i / n), lerp(z0, z1, i / n)];
      t.caja(x, PISO, z, 0.1, 0.72, 0.1, C.rojo);
      if (i === 0 || i === n) t.geo(new THREE.SphereGeometry(0.085, 8, 6), C.oro, [x, PISO + 0.79, z]);
    }
    for (const [y, g] of [[0.6, 0.09], [0.34, 0.055], [0.1, 0.055]]) {
      t.caja((x0 + x1) / 2, PISO + y, (z0 + z1) / 2, Math.abs(x1 - x0) + 0.09, g, Math.abs(z1 - z0) + 0.09, C.rojo);
    }
    const m = Math.ceil(largo / 0.4);
    for (let i = 0; i <= m; i++) solidos.push({ x: lerp(x0, x1, i / m), z: lerp(z0, z1, i / m), r: GRUESO, y0: PISO, y1: PISO + 0.75 });
  };
  const bx = TARIMA.x - 0.12;
  const bz = TARIMA.z - 0.12;
  for (const e of [-1, 1]) {
    baranda(e * 1.5, CZ - bz, e * bx, CZ - bz);
    baranda(e * bx, CZ - bz, e * bx, CZ + bz);
  }
  baranda(-bx, CZ + bz, bx, CZ + bz);

  // Dentro: un rollo con el enso, el altar bajo y cuatro cojines.
  const fondo = B - 0.1;
  t.caja(0, 1.62, fondo, 1.25, 1.9, 0.02, C.clara);
  t.caja(0, 1.74, fondo - 0.02, 1.05, 1.66, 0.02, C.papel);
  for (const y of [1.56, 3.5]) t.geo(new THREE.CylinderGeometry(0.035, 0.035, 1.45, 8), C.madera, [0, y, fondo - 0.03], [0, 0, Math.PI / 2]);
  enso(t, 0, 2.62, fondo - 0.045, 0.34, C.tinta);
  t.caja(0, PISO + 0.38, fondo - 0.55, 1.9, 0.07, 0.6, C.madera);
  for (const e of [-1, 1]) t.caja(e * 0.8, PISO, fondo - 0.55, 0.1, 0.38, 0.5, C.madera);
  t.poste(0, PISO + 0.45, fondo - 0.6, 0.09, 0.15, 0.15, C.oro, 12);
  for (const o of [-0.03, 0.02, 0.05]) t.caja(o, PISO + 0.58, fondo - 0.6, 0.012, 0.26, 0.012, C.lino, [0, 0, o * 2]);
  t.poste(0.66, PISO + 0.45, fondo - 0.55, 0.1, 0.06, 0.3, C.teja, 10);
  for (let i = 0; i < 9; i++) t.geo(new THREE.IcosahedronGeometry(0.045, 0), C.petalo, [0.66 + (i % 3) * 0.09 - 0.05, PISO + 0.82 + i * 0.05, fondo - 0.55 + ((i * 7) % 5) * 0.03]);
  luz.poste(-0.66, PISO + 0.45, fondo - 0.55, 0.1, 0.1, 0.3, C.papel, 8);
  for (const [x, z] of [[-1.5, CZ - 0.6], [1.5, CZ - 0.6], [-1.5, CZ + 0.8], [1.5, CZ + 0.8]]) {
    t.caja(x, PISO + 0.035, z, 0.82, 0.05, 0.82, C.orillo);
    t.geo(new THREE.SphereGeometry(0.3, 14, 8), C.lino, [x, PISO + 0.2, z], [0, 0, 0], [1, 0.45, 1]);
  }

  tejado(t, { cz: CZ, y: 3.72, ex: 6.2, ez: 5.2, alto: 3.3, sg: 0.42, alza: 0.62, vuelo: 0.5 });
}

/** Portal: cuatro pies, dintel, tablilla con el enso y su tejadillo. */
function portal(t, solidos) {
  for (const e of [-1, 1]) {
    t.poste(e * 1.75, 0, PORTAL_Z, 0.21, 0.18, 3.3, C.madera, 12);
    t.poste(e * 1.75, 0, PORTAL_Z, 0.27, 0.25, 0.22, C.oro, 12);
    t.caja(e * 1.75, 0, PORTAL_Z + 0.95, 0.2, 2.5, 0.2, C.madera);
    t.caja(e * 1.75, 2.2, PORTAL_Z + 0.48, 0.12, 0.2, 1.2, C.madera);
    t.caja(e * 1.75, 0.7, PORTAL_Z + 0.48, 0.12, 0.16, 1.1, C.madera);
    t.caja(e * 1.75, 3.24, PORTAL_Z, 0.34, 0.14, 1.5, C.clara);
    for (const z of [0, 0.95]) solidos.push({ x: e * 1.75, z: PORTAL_Z + z, r: 0.22, y0: 0, y1: 3 });
  }
  t.caja(0, 2.72, PORTAL_Z, 4.5, 0.3, 0.26, C.madera);
  t.caja(0, 3.3, PORTAL_Z, 4.9, 0.22, 0.3, C.madera);
  t.caja(0, 2.62, PORTAL_Z - 0.2, 1.0, 0.8, 0.07, C.oro);
  t.caja(0, 2.68, PORTAL_Z - 0.23, 0.88, 0.68, 0.06, C.tinta);
  enso(t, 0, 3.02, PORTAL_Z - 0.27, 0.22, C.oro);
  tejado(t, { cz: PORTAL_Z, y: 3.38, ex: 2.65, ez: 1.45, alto: 1.05, sg: 0, alza: 0.22, vuelo: 0.15, paso: 0.27 });
}

/* ── El puente ─────────────────────────────────────────────────────────── */

const ARCO = 1.35;
const PUENTE_ANCHO = 2.8;

/** Cota del tablero en una fracción del recorrido. */
const tablero = (p, u) => lerp(p.y0, p.y1, u) + ARCO * 4 * u * (1 - u);

function puente(t, plan) {
  const largo = plan.z1 - plan.z0;
  const en = (u, x = 0, dy = 0) => [x, tablero(plan, u) + dy, plan.z0 + largo * u];
  const linea = (x, dy, n = 26, a = 0, b = 1) => Array.from({ length: n + 1 }, (_, i) => en(a + ((b - a) * i) / n, x, dy));
  const inclina = (u) => -Math.atan2(tablero(plan, u + 0.01) - tablero(plan, u - 0.01), largo * 0.02);

  const N = Math.round(largo / 0.33);
  for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N;
    const [x, y, z] = en(u, 0, -0.1);
    t.caja(x, y, z, PUENTE_ANCHO + (t.random() - 0.5) * 0.08, 0.1, 0.3, C.tabla, [inclina(u), 0, 0]);
  }
  for (const l of [-1, 1]) {
    t.barrido(linea(l * 1.22, -0.56), 0.24, 0.46, C.rojo);
    t.barrido(linea(l * 1.4, -0.12), 0.12, 0.16, C.rojo);
    t.barrido(linea(l * 1.36, 0.96), 0.15, 0.11, C.rojo);
    t.barrido(linea(l * 1.36, 0.6), 0.08, 0.08, C.rojo);
    t.barrido(linea(l * 1.36, 0.26), 0.08, 0.08, C.rojo);
    const P = 12;
    for (let i = 0; i <= P; i++) {
      const [x, y, z] = en(i / P, l * 1.36);
      const mayor = i % 4 === 0;
      t.caja(x, y - 0.3, z, mayor ? 0.22 : 0.13, mayor ? 1.5 : 1.28, mayor ? 0.22 : 0.13, C.rojo);
      if (!mayor) continue;
      // Remate de bronce en forma de cebolla.
      const perfil = [[0.13, 0], [0.13, 0.1], [0.08, 0.13], [0.135, 0.24], [0.11, 0.34], [0.03, 0.44], [0, 0.5]].map(([r, h]) => new THREE.Vector2(r, h));
      t.geo(new THREE.LatheGeometry(perfil, 10), C.oro, [x, y + 1.2, z]);
    }
  }
  for (let i = 1; i < 9; i++) { const [, y, z] = en(i / 9, 0, -0.5); t.caja(0, y, z, 2.5, 0.2, 0.2, C.madera); }
}

/* ── El jardín ─────────────────────────────────────────────────────────── */

/** Deja sólo la forma: así losas, cantos y primitivas se pueden fundir. */
function soloForma(g) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const a of Object.keys(n.attributes)) if (a !== 'position' && a !== 'normal') n.deleteAttribute(a);
  return n;
}

/** Farol de piedra: base, fuste, cámara de luz, sombrero y joya. */
function farol(piedra, luz, x, z, k, solidos) {
  const pieza = (r1, r0, h, y, lados = 6) => piedra.push(soloForma(new THREE.CylinderGeometry(r1 * k, r0 * k, h * k, lados)).translate(x, (y + h / 2) * k, z));
  pieza(0.36, 0.44, 0.18, 0);
  pieza(0.15, 0.2, 0.86, 0.18, 10);
  pieza(0.36, 0.2, 0.17, 1.04);
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    piedra.push(soloForma(new THREE.BoxGeometry(0.09 * k, 0.36 * k, 0.09 * k)).translate(x + Math.sin(a) * 0.25 * k, 1.39 * k, z + Math.cos(a) * 0.25 * k));
  }
  luz.poste(x, 1.21 * k, z, 0.19 * k, 0.19 * k, 0.36 * k, C.papel, 6);
  pieza(0.5, 0.36, 0.07, 1.57);
  pieza(0.1, 0.52, 0.27, 1.64);
  pieza(0.04, 0.1, 0.2, 1.9, 8);
  solidos.push({ x, z, r: 0.28 * k, y0: 0, y1: 2 * k });
}

/**
 * Mata recortada: un corazón oscuro y brotes cortos hacia fuera.
 *
 * Sirve para el pino en nubes y para el boj, que son la misma idea a distinta
 * escala: una masa redonda que se sabe podada porque el borde es parejo.
 */
function mata(v, x, y, z, rx, ry, brotes, hondo, claro) {
  v.geo(new THREE.IcosahedronGeometry(1, 2), hondo, [x, y, z], [0, x, 0], [rx * 0.93, ry * 0.93, rx * 0.93]);
  const a = new THREE.Color(hondo);
  const b = new THREE.Color(claro);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const l = new THREE.Vector3();
  for (let i = 0; i < brotes; i++) {
    const h = v.random() * 1.35 - 0.35;
    const th = v.random() * Math.PI * 2;
    const c = Math.sqrt(1 - h * h);
    n.set(Math.cos(th) * c, h, Math.sin(th) * c);
    p.set(x + n.x * rx * 0.88, y + n.y * ry * 0.88, z + n.z * rx * 0.88);
    l.set(-n.z, (v.random() - 0.5) * 0.8, n.x).normalize().multiplyScalar(0.05 + rx * 0.02);
    n.y += 0.25;
    n.normalize().multiplyScalar(0.12 + rx * 0.05 + v.random() * 0.04);
    const k = a.clone().lerp(b, clamp(0.35 + h * 0.6 + v.random() * 0.25, 0, 1));
    v.tri([p.x - l.x, p.y - l.y, p.z - l.z], [p.x + l.x, p.y + l.y, p.z + l.z], [p.x + n.x, p.y + n.y, p.z + n.z], k);
  }
}

/** Pino en nubes: tronco en ese y bandejas de aguja. */
function pinoEnNubes(v, troncos, x, z) {
  const P = (a, b, c) => new THREE.Vector3(x + a, b, z + c);
  const eje = new THREE.CatmullRomCurve3([P(0, 0, 0), P(0.35, 0.7, 0.1), P(-0.1, 1.5, -0.15), P(-0.55, 2.2, 0.1), P(-0.15, 2.95, 0.15)]);
  troncos.push(tuboAfilado(eje, 22, 0.21, 7, 0.35));
  for (const [u, dx, dy, dz, r] of [
    [0.32, 1.25, 1.35, 0.35, 0.78], [0.5, -1.25, 1.75, -0.45, 0.72], [0.62, 0.5, 2.15, -0.95, 0.6],
    [0.8, -1.2, 2.65, 0.5, 0.62], [0.88, 0.62, 2.85, 0.35, 0.55], [1, -0.1, 3.3, 0.1, 0.68],
  ]) {
    const d = eje.getPointAt(u);
    const f = P(dx, dy - 0.08, dz);
    const medio = d.clone().lerp(f, 0.55).add(new THREE.Vector3(0, -0.14, 0));
    troncos.push(tuboAfilado(new THREE.CatmullRomCurve3([d, medio, f]), 8, 0.085, 5, 0.5));
    mata(v, x + dx, dy, z + dz, r, r * 0.36, 420, 0x1f4d37, 0x5f9a4a);
  }
}

/** Una caña con sus nudos y sus hojas; se repite instanciada. */
function canaGeometry(seed) {
  const v = new Taller(seed);
  const verde = new THREE.Color(0x4f8a3c);
  const claro = new THREE.Color(0x9cc35a);
  const eje = (y) => [((y / 7) ** 2) * 0.75, y, ((y / 7) ** 2) * 0.2];
  const TRAMOS = 13;
  for (let i = 0; i < TRAMOS; i++) {
    const y0 = (i / TRAMOS) * 7;
    const y1 = ((i + 1) / TRAMOS) * 7;
    const r = 0.068 * (1 - (i / TRAMOS) * 0.65);
    const k = verde.clone().lerp(claro, (i % 3) * 0.16 + (i / TRAMOS) * 0.3);
    const nudo = claro.clone().multiplyScalar(1.15);
    const [a, b] = [eje(y0), eje(y1)];
    for (let s = 0; s < 6; s++) {
      const p = (c, rr, dy, q) => [c[0] + Math.cos((q / 6) * Math.PI * 2) * rr, c[1] + dy, c[2] + Math.sin((q / 6) * Math.PI * 2) * rr];
      v.quad(p(a, r, 0.04, s), p(b, r * 0.95, 0, s), p(b, r * 0.95, 0, s + 1), p(a, r, 0.04, s + 1), k);
      v.quad(p(a, r * 1.28, 0, s), p(a, r, 0.05, s), p(a, r, 0.05, s + 1), p(a, r * 1.28, 0, s + 1), nudo);
    }
  }
  for (let i = 0; i < 26; i++) {
    const y = 2.6 + v.random() * 4.5;
    const c = eje(Math.min(7, y));
    const th = v.random() * Math.PI * 2;
    const lejos = 0.25 + v.random() * 0.75;
    const base = [c[0] + Math.cos(th) * lejos, y + 0.1, c[2] + Math.sin(th) * lejos];
    v.quad([c[0], y - 0.1, c[2]], [c[0], y - 0.08, c[2]], [base[0], base[1] + 0.012, base[2]], base, verde);
    for (let h = 0; h < 6; h++) {
      const a = th + (h - 2.5) * 0.42 + (v.random() - 0.5) * 0.3;
      const L = 0.34 + v.random() * 0.26;
      const [cx, sz] = [Math.cos(a), Math.sin(a)];
      const m = [base[0] + cx * L * 0.42, base[1] - L * 0.08, base[2] + sz * L * 0.42];
      const w = 0.042;
      const k = verde.clone().lerp(claro, v.random());
      const punta = [base[0] + cx * L, base[1] - L * 0.42, base[2] + sz * L];
      v.quad(base, [m[0] - sz * w, m[1], m[2] + cx * w], punta, [m[0] + sz * w, m[1], m[2] - cx * w], k);
    }
  }
  return v.geometria();
}

/**
 * Grava rastrillada.
 *
 * Los surcos van en la TEXTURA y no en la malla: surcos de un palmo hechos de
 * triángulos hierven en cuanto la cámara se aleja, y la textura trae sus mapas
 * reducidos. Líneas rectas en el llano y anillos en torno a cada piedra, que es
 * como se rastrilla: el agua que rodea las islas.
 */
function gravaMesh(b, seed) {
  const random = makeRandom(seed);
  const [w, h] = [b.x1 - b.x0, b.z1 - b.z0];
  const W = 768;
  const alto = Math.round((W * h) / w);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = alto;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, alto);
  const PASO = 0.235;
  for (let j = 0; j < alto; j++) {
    for (let i = 0; i < W; i++) {
      const x = b.x0 + ((i + 0.5) / W) * w;
      const z = b.z0 + ((j + 0.5) / alto) * h;
      let d = Infinity;
      let nx = 0;
      let nz = 0;
      for (const [cx, cz, r] of b.corros) {
        const l = Math.hypot(x - cx, z - cz);
        if (l - r < d) { d = l - r; nx = (x - cx) / l; nz = (z - cz) / l; }
      }
      // Cuatro anillos justos, y fuera el llano.
      const anillo = d < PASO * 4;
      const fase = anillo ? d : z;
      if (!anillo) { nx = 0; nz = 1; }
      const pend = Math.cos((fase / PASO) * Math.PI * 2) * (nx * 0.55 + nz * 0.83);
      const surco = Math.sin((fase / PASO) * Math.PI * 2);
      const v = 0.86 + pend * 0.1 + surco * 0.05 + (random() - 0.5) * 0.11;
      const q = (j * W + i) * 4;
      img.data[q] = clamp(v * 240, 0, 255);
      img.data[q + 1] = clamp(v * 233, 0, 255);
      img.data[q + 2] = clamp(v * 216, 0, 255);
      img.data[q + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 1 });
  applyToonShading(mat, { ...TOON_PRESETS.paving, key: 'zen-grava' });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), mat);
  m.position.set((b.x0 + b.x1) / 2, 0.075, (b.z0 + b.z1) / 2);
  m.name = 'zen-grava';
  m.receiveShadow = true;
  return m;
}

/** Pétalos que caen del cerezo: una sola llamada, movidos en el vértice. */
function petalos(origenes, seed) {
  const random = makeRandom(seed);
  const base = new THREE.PlaneGeometry(0.13, 0.085);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  const N = 130;
  const sitio = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const o = origenes[i % 3 ? 0 : origenes.length - 1];
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * o.r;
    sitio.set([o.x + Math.cos(a) * r, o.y * (0.7 + random() * 0.3), o.z + Math.sin(a) * r, random()], i * 4);
  }
  g.setAttribute('aSitio', new THREE.InstancedBufferAttribute(sitio, 4));
  g.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uNoche: { value: 0 }, uColor: { value: new THREE.Color(0xf7bcd0) } },
    vertexShader: `
      attribute vec4 aSitio;
      uniform float uTime;
      varying float vLuz;
      varying float vVida;
      void main() {
        float v = fract( aSitio.w + uTime * ( 0.045 + aSitio.w * 0.03 ) );
        float f = aSitio.w * 40.0;
        vec3 c = aSitio.xyz;
        c.y = mix( aSitio.y, 0.1, v );
        // Deriva con el viento y balanceo de hoja.
        c.x += v * 3.2 + sin( uTime * 1.3 + f ) * 0.35;
        c.z += v * 1.1 + cos( uTime * 1.1 + f * 1.7 ) * 0.3;
        float a = uTime * 1.9 + f;
        float b = uTime * 1.3 + f * 2.0;
        vec3 p = position;
        p = vec3( p.x * cos( a ) - p.y * sin( a ), p.x * sin( a ) + p.y * cos( a ), 0.0 );
        p = vec3( p.x * cos( b ), p.y, p.x * sin( b ) );
        vLuz = 0.82 + 0.18 * sin( a );
        vVida = v;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( c + p, 1.0 );
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uNoche;
      varying float vLuz;
      varying float vVida;
      void main() {
        if ( vVida > 0.985 ) discard;
        gl_FragColor = vec4( uColor * vLuz * mix( 1.0, 0.34, uNoche ), 1.0 );
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.name = 'zen-petalos';
  // La malla no sabe por dónde van: la caja de la geometría es un solo pétalo.
  m.frustumCulled = false;
  return m;
}

/** Dónde pisa el suelo y dónde hay fábrica encima. */
function terrenoTemplo(seed) {
  const forma = formaIsla(seed, { radio: TEMPLO_RADIO, quilla: TEMPLO_QUILLA });
  const { borde, ruido } = forma;
  const altura = (x, z) => {
    const k = Math.hypot(x, z) / borde(Math.atan2(z, x));
    return ruido.noise3(x * 0.2, 1.4, z * 0.2) * 0.1 * smoothstep(0.6, 0.8, k) - 0.24 * smoothstep(0.82, 1, k);
  };
  const libre = (x, z, aire = 0) => {
    const fuera = (x0, x1, z0, z1) => x < x0 - aire || x > x1 + aire || z < z0 - aire || z > z1 + aire;
    return (
      fuera(-5.6, 5.6, 1, 10.4) &&
      fuera(-1.5, 1.5, -0.2, 2) &&
      fuera(-1.05, 1.05, -30, 0.4) &&
      fuera(-2.1, 2.1, PORTAL_Z - 0.4, PORTAL_Z + 1.3) &&
      BANCALES.every((b) => fuera(b.x0 - 0.3, b.x1 + 0.3, b.z0 - 0.3, b.z1 + 0.3)) &&
      Math.hypot(x - PILA.x, z - PILA.z) > 1.25 + aire
    );
  };
  return { ...forma, altura, libre, rumboEntrada: -Math.PI / 2, evitar: [-Math.PI / 2] };
}

function jardinZen(g, t, luz, terreno, seed, solidos) {
  const random = makeRandom(seed + 31);
  const verde = new Taller(seed + 32);
  const troncos = [];
  const piedra = [];
  const oscura = [];

  // Podio de sillares bajo el entarimado, y cuatro peldaños.
  const sillar = (x, z, largo, giro) => {
    const s = createStone({ width: largo * 0.98, height: 0.55, depth: 0.7, seed: SEED + 8000 + piedra.length, detail: 3, erosion: 0.05, roundness: 0.16, taper: 0.02 });
    s.rotateY(giro);
    piedra.push(soloForma(s.translate(x, -0.08, z)));
  };
  for (let i = 0; i < 7; i++) for (const l of [-1, 1]) sillar(-4.71 + i * 1.57, CZ + l * 4.15, 1.57, 0);
  for (let i = 0; i < 5; i++) for (const l of [-1, 1]) sillar(l * 5.1, CZ - 3.2 + i * 1.6, 1.6, Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const p = createSlab({ width: 2.9, height: PISO / 4 + 0.12, depth: 0.62, seed: SEED + 8040 + i, detail: 4, erosion: 0.04 });
    piedra.push(soloForma(p.translate(0, (PISO / 4) * i - 0.12, 0.15 + i * 0.39)));
  }

  // El paso: losas en hiladas desiguales, del puente a los peldaños.
  for (let z = -terreno.borde(-Math.PI / 2) + 1.6; z < -0.4; ) {
    const fondo = 0.62 + random() * 0.4;
    const corte = (random() - 0.5) * 0.7;
    for (const [a, b] of [[-0.95, corte], [corte, 0.95]]) {
      const l = createSlab({ width: b - a - 0.07, height: 0.26, depth: fondo - 0.08, seed: SEED + 8100 + piedra.length, erosion: 0.06 });
      piedra.push(soloForma(l.translate((a + b) / 2, terreno.altura(0, z) - 0.17 + random() * 0.03, z + fondo / 2)));
    }
    z += fondo;
  }

  // Bancales: grava, encintado y piedras hincadas.
  BANCALES.forEach((b, i) => {
    g.add(gravaMesh(b, seed + 40 + i));
    const [w, h] = [b.x1 - b.x0, b.z1 - b.z0];
    const cinta = (n, fn, largo, giro) => {
      for (let k = 0; k < n; k++) {
        const [x, z] = fn((k + 0.5) / n);
        const s = createSlab({ width: (largo / n) * 0.96, height: 0.3, depth: 0.26, seed: SEED + 8300 + oscura.length, erosion: 0.06 });
        s.rotateY(giro);
        oscura.push(soloForma(s.translate(x, -0.12, z)));
      }
    };
    for (const z of [b.z0, b.z1]) cinta(7, (u) => [b.x0 + w * u, z], w, 0);
    for (const x of [b.x0, b.x1]) cinta(8, (u) => [x, b.z0 + h * u], h, Math.PI / 2);
    for (const [x, z, r, alto] of b.piedras) {
      const s = createStone({ width: r * 1.7, height: alto + 0.3, depth: r * 1.4, seed: SEED + 8500 + oscura.length, detail: 4, erosion: 0.16, roundness: 0.3, taper: 0.42 });
      s.rotateY(random() * 6);
      oscura.push(soloForma(s.translate(x, -0.25, z)));
      verde.geo(new THREE.IcosahedronGeometry(1, 2), 0x4f8a3c, [x, 0.05, z], [0, 0, 0], [r * 1.12, 0.12, r * 1.0]);
      solidos.push({ x, z, r: r * 0.75, y0: 0, y1: Math.max(1, alto) });
    }
  });

  // Isla de musgo con el pino en nubes.
  verde.geo(new THREE.IcosahedronGeometry(1, 3), 0x4c8a3a, [MUSGO.x, 0.02, MUSGO.z], [0, 0, 0], [MUSGO.r, 0.34, MUSGO.r]);
  mata(verde, MUSGO.x, 0.03, MUSGO.z, MUSGO.r, 0.34, 900, 0x3f7a34, 0x86b84e);
  pinoEnNubes(verde, troncos, MUSGO.x - 0.1, MUSGO.z);
  solidos.push({ x: MUSGO.x, z: MUSGO.z, r: 0.35, y0: 0, y1: 3 });

  // Boj recortado: al pie del podio y en las esquinas de los bancales.
  for (const [x, z, r] of [
    [-2.35, 0.55, 0.62], [-3.35, 0.35, 0.5], [2.4, 0.5, 0.58], [3.25, 0.7, 0.42], [-6.5, 3.4, 0.75], [-6.7, 4.7, 0.55],
    [6.3, 7.6, 0.7], [-9.5, -5.4, 0.7], [-9.9, -4.2, 0.5], [9.6, -4.4, 0.62], [9.7, -6.6, 0.5], [-3.2, -10.6, 0.6], [3.3, -10.4, 0.55],
  ]) mata(verde, x, terreno.altura(x, z) + r * 0.42, z, r, r * 0.72, Math.round(1000 * r * r + 160), 0x24573a, 0x7db253);

  // Faroles: dos en el portal, dos en la escalera y uno perdido al fondo.
  for (const [x, z, k] of [[-1.55, -9.3, 1], [1.55, -9.3, 1], [-1.95, -0.65, 1.1], [1.95, -0.65, 1.1], [-7.6, 7.2, 1.15]]) farol(piedra, luz, x, z, k, solidos);

  // La pila, con su caño, y el bambú que bascula.
  const pila = createStone({ width: 1.15, height: 0.85, depth: 1.05, seed: SEED + 8700, detail: 4, erosion: 0.1, roundness: 0.5, taper: 0.08 });
  oscura.push(soloForma(pila.translate(PILA.x, -0.12, PILA.z)));
  piedra.push(soloForma(new THREE.TorusGeometry(0.37, 0.07, 6, 18).rotateX(Math.PI / 2)).translate(PILA.x, 0.74, PILA.z));
  solidos.push({ x: PILA.x, z: PILA.z, r: 0.5, y0: 0, y1: 1.4 });
  for (let i = 0; i < 9; i++) {
    const a = 0.4 + i * 0.66;
    const r = 0.95 + random() * 0.2;
    oscura.push(soloForma(createBoulder({ radius: 0.17 + random() * 0.16, seed: SEED + 8720 + i, detail: 2 })).translate(PILA.x + Math.cos(a) * r, -0.1, PILA.z + Math.sin(a) * r));
  }
  t.poste(PILA.x + 0.62, 0, PILA.z, 0.065, 0.06, 1.3, C.bambu, 8);
  t.geo(new THREE.CylinderGeometry(0.045, 0.045, 0.85, 8), C.bambu, [PILA.x + 0.28, 1.1, PILA.z], [0, 0, -Math.PI / 2 + 0.22]);
  t.geo(new THREE.SphereGeometry(0.09, 10, 6), C.clara, [PILA.x - 0.2, 0.83, PILA.z + 0.24], [0, 0, 0], [1, 0.7, 1]);
  t.geo(new THREE.CylinderGeometry(0.014, 0.014, 0.7, 5), C.clara, [PILA.x + 0.08, 0.85, PILA.z + 0.3], [0, 0.3, Math.PI / 2]);
  const agua = aguaMesh(0.36);
  agua.name = 'zen-agua';
  agua.position.set(PILA.x, 0.75, PILA.z);
  g.add(agua);

  const eje = { x: PILA.x + 0.2, z: PILA.z + 1.35 };
  for (const l of [-1, 1]) t.poste(eje.x, 0, eje.z + l * 0.13, 0.035, 0.03, 0.75, C.bambu, 6);
  const cano = new Taller(seed + 33);
  cano.geo(new THREE.CylinderGeometry(0.06, 0.065, 1.15, 9), C.bambu, [0.12, 0, 0], [0, 0, Math.PI / 2]);
  for (const o of [-0.4, 0, 0.45]) cano.geo(new THREE.CylinderGeometry(0.072, 0.072, 0.03, 9), 0xb9c878, [0.12 + o, 0, 0], [0, 0, Math.PI / 2]);
  const bascula = cano.malla('zen-bambu', materialFabrica());
  bascula.position.set(eje.x, 0.62, eje.z);
  g.add(bascula);
  oscura.push(soloForma(createBoulder({ radius: 0.24, seed: SEED + 8760, detail: 2 })).translate(eje.x - 0.45, 0, eje.z));

  // Cerezos: el grande sobre la grava y otro menor asomado tras el alero.
  const copas = [];
  for (const [x, z, k, s] of [[-10, 0.4, 0.6, 3], [10.1, 5.6, 0.44, 8]]) {
    const arbol = createTree({ species: 'cerezo', seed: seed + s });
    leafMaterial('cerezo').userData.uniforms.uCanopyTop.value = arbol.height * 1.1;
    for (const [geo, mat, nombre] of [[arbol.trunk, barkMaterial(), 'tronco'], [arbol.canopy, leafMaterial('cerezo'), 'copa']]) {
      const m = new THREE.Mesh(geo, mat);
      m.name = `zen-cerezo-${nombre}`;
      m.position.set(x, terreno.altura(x, z) - 0.1, z);
      m.rotation.y = s;
      m.scale.setScalar(k);
      m.castShadow = true;
      g.add(m);
    }
    solidos.push({ x, z, r: 0.35, y0: 0, y1: 3 });
    copas.push({ x, z, y: arbol.height * k * 0.8, r: 2.6 * (k / 0.6) });
  }
  // Y los que ya cayeron.
  for (let i = 0; i < 520; i++) {
    const o = copas[i % 4 ? 0 : 1];
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * o.r * 1.7;
    const [x, z] = [o.x + 0.8 + Math.cos(a) * r, o.z + Math.sin(a) * r];
    if (Math.hypot(x, z) > terreno.borde(Math.atan2(z, x)) * 0.94) continue;
    const enGrava = BANCALES.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
    t.geo(new THREE.CircleGeometry(0.055, 5), C.petalo, [x, terreno.altura(x, z) + (enGrava ? 0.1 : 0.05), z], [-Math.PI / 2 + (random() - 0.5) * 0.7, random() * 6, 0]);
  }
  const lluvia = petalos(copas, seed + 34);
  g.add(lluvia);

  // El bosquecillo de bambú cierra el fondo: sin él, detrás del templo hay cielo
  // y el edificio parece un decorado.
  const canas = [];
  for (let i = 0; i < 400 && canas.length < 46; i++) {
    const x = (random() - 0.5) * 17;
    const z = 11.5 + random() * 3.2;
    if (Math.hypot(x, z) > terreno.borde(Math.atan2(z, x)) * 0.9) continue;
    if (canas.some((c) => Math.hypot(c.x - x, c.z - z) < 0.55)) continue;
    canas.push({ x, z });
  }
  const matVerde = materialVerde();
  const bambu = new THREE.InstancedMesh(canaGeometry(seed + 35), matVerde, canas.length);
  bambu.name = 'zen-bambudal';
  bambu.castShadow = true;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  canas.forEach((c, i) => {
    const k = 0.72 + random() * 0.42;
    // Vencidas hacia fuera: hacia dentro se meterían en el tejado.
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(c.z, c.x) + (random() - 0.5) * 0.9);
    m4.compose(new THREE.Vector3(c.x, terreno.altura(c.x, c.z) - 0.05, c.z), q, new THREE.Vector3(1, k, 1));
    bambu.setMatrixAt(i, m4);
  });
  g.add(bambu);

  g.add(verde.malla('zen-verde', matVerde));
  const unir = (lista) => { const r = mergeGeometries(lista, false); for (const p of lista) p.dispose(); return r; };
  g.add(stoneMesh(unir(piedra), { name: 'zen-piedra' }));
  g.add(stoneMesh(unir(oscura), { name: 'zen-piedra-oscura', dark: true }));
  const madera = new THREE.Mesh(unir(troncos), barkMaterial());
  madera.name = 'zen-pino-tronco';
  madera.castShadow = true;
  g.add(madera);
  return { agua, bascula, lluvia };
}

/* ── El conjunto ───────────────────────────────────────────────────────── */

/**
 * @param {object} opciones
 * @param {number} opciones.bordeFuente  Radio de la isla de la fuente en el
 *   rumbo del puente: de ahí arranca el tablero.
 */
export function createIslaTemplo({ bordeFuente, seed = SEED + 9119 }) {
  const isla = new THREE.Group();
  isla.name = 'isla-templo';
  const terreno = terrenoTemplo(seed);
  isla.userData.terreno = terreno;

  isla.add(stoneMesh(cuerpoGeometry(terreno, seed), { name: 'zen-quilla' }));
  isla.add(tierraMesh(terreno));
  const cespedMat = cespedMaterial();
  const cesped = new THREE.Mesh(cespedGeometry(terreno), cespedMat);
  cesped.name = 'zen-cesped';
  cesped.receiveShadow = true;
  isla.add(cesped);
  const bruma = nube(seed, { radio: TEMPLO_RADIO, quilla: TEMPLO_QUILLA, motas: 28 });
  const drusas = cristales(terreno, TEMPLO_QUILLA, seed);
  const sueltos = fragmentos(TEMPLO_QUILLA, TEMPLO_RADIO, seed, terreno, cespedMat);
  isla.add(bruma, drusas, sueltos);
  isla.add(espolones(terreno, TEMPLO_QUILLA, seed), raices(terreno, TEMPLO_QUILLA, seed));
  isla.add(hiedra(terreno, seed, (th) => Math.abs(th - Math.PI * 1.5) > 0.16));

  // El tablero apoya un par de metros DENTRO de cada prado: justo en el canto,
  // el borde irregular lo dejaría a medias en el aire.
  const plan = {
    z0: -TEMPLO_LEJOS + Math.min(bordeFuente - 1.7, 13.8),
    z1: -Math.min(terreno.borde(-Math.PI / 2) - 1.7, TEMPLO_RADIO - 2),
    y0: -TEMPLO_SUBE + 0.1,
    y1: 0.1,
  };
  isla.userData.plan = plan;

  const solidos = [];
  const t = new Taller(seed + 1);
  const luz = new Taller(seed + 2);
  edificio(t, luz, solidos);
  portal(t, solidos);
  puente(t, plan);
  const vivo = jardinZen(isla, t, luz, terreno, seed, solidos);
  isla.add(t.malla('zen-templo', materialFabrica()));
  const papel = luz.malla('zen-papel', materialPapel());
  papel.castShadow = false;
  isla.add(papel);

  // Una sola luz de verdad, dentro: sale por el vano y cae en los peldaños. Los
  // faroles sólo brillan; con una luz por farol pagaría toda la escena.
  const lumbre = new THREE.PointLight(PALETTE.ember ?? 0xffa24a, 0, 26, 1.5);
  lumbre.position.set(0, 2.7, CZ - 1.2);
  lumbre.name = 'zen-luz';
  isla.add(lumbre);

  // Las piezas comunes vienen con el nombre de la otra isla: con dos nodos
  // iguales, quien busque «isla-quilla» se lleva la que no es.
  isla.traverse((o) => { if (o !== isla && o.name.startsWith('isla-')) o.name = o.name.replace('isla-', 'zen-'); });

  isla.userData.solidos = solidos;
  isla.userData.vivo = { ...vivo, papel, lumbre, drusas, sueltos, bruma, reloj: 0 };
  return isla;
}

/**
 * Declara contra qué se choca, en coordenadas de mundo.
 *
 * Una caja por muro no vale: el templo va girado y las cajas del paseo no, así
 * que la de un muro en diagonal taparía la puerta. Van muchas y pequeñas, que
 * giradas ocupan casi lo mismo.
 */
export function declararCuerpos(isla) {
  isla.updateWorldMatrix(true, false);
  const p = new THREE.Vector3();
  isla.userData.cuerpos = isla.userData.solidos.map(({ x, z, r, y0, y1 }) => {
    p.set(x, 0, z).applyMatrix4(isla.matrixWorld);
    return { minX: p.x - r, maxX: p.x + r, minY: p.y + y0, maxY: p.y + y1, minZ: p.z - r, maxZ: p.z + r };
  });
}

/**
 * Lo que se pisa: el prado, el puente, los peldaños y la tarima.
 *
 * El paseo elige el tramo cuya línea pasa MÁS CERCA. El prado es un disco que
 * mide al centro de la isla, y el templo está casi en ese centro: un solo tramo
 * ancho para la tarima perdería contra él. De ahí las líneas paralelas, cada
 * una con su franja de dos palmos.
 *
 * @param {(x:number,z:number)=>{x:number,z:number}} aMundo
 * @param {number} base  Cota de mundo del prado del templo.
 */
export function temploWalkways(isla, aMundo, base) {
  const { plan, terreno } = isla.userData;
  const tramo = (x0, z0, x1, z1, y0, y1, halfWidth) => {
    const a = aMundo(x0, z0);
    const b = aMundo(x1, z1);
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, floorA: base + y0, floorB: base + y1, halfWidth };
  };
  let radio = Infinity;
  for (let i = 0; i < 180; i++) radio = Math.min(radio, terreno.borde((i / 180) * Math.PI * 2));
  const salida = [tramo(0, 0, 0, 0, 0, 0, radio - 0.5)];
  const N = 18;
  const z = (u) => lerp(plan.z0, plan.z1, u);
  for (let i = 0; i < N; i++) {
    const [u, v] = [i / N, (i + 1) / N];
    salida.push(tramo(0, z(u), 0, z(v), tablero(plan, u), tablero(plan, v), 1.2));
  }
  salida.push(tramo(0, -0.15, 0, CZ - TARIMA.z, 0, PISO, 1.35));
  for (let d = -TARIMA.z + 0.25; d <= TARIMA.z - 0.2; d += 0.5) {
    salida.push(tramo(-TARIMA.x + 0.2, CZ + d, TARIMA.x - 0.2, CZ + d, PISO, PISO, 0.32));
  }
  return salida;
}

/** Enciende el templo al anochecer y mueve lo que se mueve. */
export function prenderTemplo(isla, noche, dt = 0) {
  const n = isla?.userData?.vivo;
  if (!n) return;
  const k = clamp(noche, 0, 1);
  n.reloj += dt;
  n.papel.material.emissiveIntensity = k * 0.95;
  n.lumbre.intensity = k * 20;
  n.drusas.material.emissiveIntensity = 0.05 + k * 0.85;
  for (const m of [n.agua, n.lluvia]) {
    m.material.uniforms.uTime.value = n.reloj;
    m.material.uniforms.uNoche.value = k;
  }
  // El bambú se llena despacio, vuelca de golpe y vuelve con un rebote.
  const c = (n.reloj % 7) / 7;
  const vuelca = smoothstep(0.8, 0.85, c) - smoothstep(0.91, 0.96, c);
  n.bascula.rotation.z = 0.32 - c * 0.05 - vuelca * 0.75 + (c > 0.96 ? Math.sin((c - 0.96) * 240) * 0.05 * (1 - (c - 0.96) / 0.04) : 0);
  mecer(n.sueltos, n.reloj, dt);
  apagarNube(n.bruma, k);
}
