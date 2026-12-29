/**
 * La isla flotante que corona el Camino del Viajero.
 *
 * El sendero de la trayectoria ya ascendía —sube 11,3 m reales a lo largo de
 * 47,6 m— pero moría en el prado, sin llegar a ninguna parte. Esta isla es su
 * destino: lo que se ha recorrido termina en un sitio que no toca el suelo.
 *
 * ── Por qué esto NO es terreno ─────────────────────────────────────────────
 *
 * Es la restricción que decide toda la forma del fichero. `TerrainField` es un
 * CAMPO DE ALTURAS: guarda una elevación por cada (x, z). Suelo sobre suelo no
 * se puede expresar ahí — no es que quede feo, es que no cabe en la estructura.
 * Una isla flotante es, por definición, terreno encima de terreno.
 *
 * Así que la isla es un MODELO, y para poder andar por ella se declara aparte:
 * `islaWalkways` publica su cubierta como pasarela y el cuerpo se declara como
 * cuerpo de colisión. Es el mismo camino que ya recorrieron la calzada al
 * islote y la atalaya, que tropezaron con esta misma pared.
 *
 * ── La silueta es el modelo ────────────────────────────────────────────────
 *
 * A una isla flotante se le mira por debajo: es lo único que la distingue de
 * una meseta. Por eso la quilla se lleva la mayor parte de los triángulos —
 * anillos que se estrechan hasta una punta, con repisas que sobresalen y una
 * cornisa que vuela sobre el primer anillo. Sin ese vuelo la pieza se lee como
 * un cono, y un cono no flota: se apoya.
 *
 * ── El origen está en la HIERBA ────────────────────────────────────────────
 *
 * `y = 0` es la superficie por la que se anda, no el centro ni el fondo. Es lo
 * que hace que colocarla sea decir a qué altura queda la cubierta, que es el
 * único número que importa cuando se pone algo encima y cuando se declara la
 * pasarela.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBoulder, createSlab, createStone, rockMaterial, stoneMesh } from './StoneFactory.js';
import { createTree, barkMaterial, leafMaterial } from './Tree.js';
import { runeStone } from './Carving.js';
import { createTrilithon } from './Megaliths.js';
import { acequia, cristales, espolones, fragmentos, hiedra, jardin, raices } from './IslaDetalles.js';
import { glyphDecal } from '../vfx/Glyphs.js';
import { RUNES } from '../utils/runes.js';
import { radialSprite, turf } from '../utils/textures.js';
import { applyToonShading, TOON_PRESETS } from '../vfx/toon.js';
import { PALETTE, SEED } from '../config.js';
import { makeRandom, SimplexNoise, clamp, lerp, smoothstep } from '../utils/noise.js';

/** Radio de la cubierta: lo que se pisa. */
export const ISLA_RADIO = 16;

/**
 * Cuánto cuelga la quilla por debajo de la hierba.
 *
 * Holgada respecto al radio. Una peña tan honda como ancha se lee como un
 * peñasco arrancado; con la quilla corta se lee como una tarta, y una tarta no
 * flota — parece apoyada en algo que no se ve.
 */
export const ISLA_QUILLA = 23;

/** Radio libre alrededor de la fuente, para que quede sitio por donde rodearla. */
export const FUENTE_RADIO = 3.4;

/**
 * Perfil de la quilla, de la cornisa a la punta.
 *
 * El primer anillo es MÁS ANCHO que la cubierta a propósito: esa cornisa es la
 * que proyecta sombra sobre la roca y la que dice, desde abajo, que la hierba
 * vuela por encima del vacío.
 */
// Profundidades en FRACCIÓN de la quilla, no en metros.
//
// Estaban en metros y la quilla pasó de 17 a 23: los diez primeros anillos se
// quedaron donde estaban y el último se fue solo, así que la peña era un cono
// normal rematado por una aguja larguísima. Un perfil escrito en absolutos deja
// de ser un perfil en cuanto se toca el tamaño.
//
// Y estrecha DEPRISA desde la cornisa. Con los primeros anillos por encima del
// 0,8 del radio hasta un tercio de la profundidad, lo que se veía por debajo
// era un plato ancho y plano; una peña arrancada se estrecha desde el primer
// palmo.
const PERFIL = [
  [0.06, 1.06],
  [0.13, 0.98],
  [0.17, 1.02], // repisa: el radio VUELVE A CRECER, y eso es un alero
  [0.28, 0.78],
  [0.33, 0.84], // segunda repisa
  [0.46, 0.55],
  [0.58, 0.38],
  [0.64, 0.43], // tercera, ya menuda
  [0.78, 0.22],
  [0.9, 0.1],
  [1, 0],
];

/**
 * Radio del BORDE de la isla en un ángulo dado.
 *
 * Lo comparten la roca y la hierba, y ese es todo el asunto. Antes cada una
 * sacaba su irregularidad de un ruido propio —semillas distintas— así que ni
 * casaban entre sí ni hacía falta que casaran: para disimularlo, las dos iban
 * casi circulares. Y un disco perfecto es lo que delata que algo está hecho por
 * una máquina; en un promontorio de verdad no hay ni un canto redondo.
 *
 * Con un solo borde se puede morder de verdad: entrantes, salientes y algún
 * lóbulo, sabiendo que la hierba acaba exactamente donde empieza la peña.
 */
function radioBorde(ruido, th, radio) {
  const c = Math.cos(th);
  const s = Math.sin(th);
  const n = ruido.noise3(c * 1.55, 0, s * 1.55);
  const m = ruido.noise3(c * 3.9, 0, s * 3.9) * 0.42;
  return radio * (1 + (n + m) * 0.15);
}

/** Radio de la quilla —en fracción del radio de la isla— a una profundidad. */
export function radioEnProfundidad(y, quilla = ISLA_QUILLA) {
  const k = Math.min(1, Math.max(0, -y / quilla));
  let a = [0, 1];
  for (const par of PERFIL) {
    if (par[0] >= k) {
      const t = (k - a[0]) / (par[0] - a[0] || 1);
      return a[1] + (par[1] - a[1]) * t;
    }
    a = par;
  }
  return 0;
}

const SEGMENTOS = 112;
const FILAS_ROCA = 46;

/** Escalón con rampa corta: la roca se parte en paños, no ondula. */
const escalon = (v, pasos) => {
  const s = v * pasos;
  const f = Math.floor(s);
  return (f + smoothstep(0.32, 0.68, s - f)) / pasos;
};

/**
 * La forma de una isla, en un solo sitio. La usan las dos: la de la fuente y la
 * del templo salen de la misma cantera con otra semilla.
 *
 * Todo lo que se planta, cuelga o corre por la isla pregunta aquí. Antes cada
 * pieza usaba el perfil NOMINAL —un círculo de radio 16— mientras que la malla
 * llevaba su ruido: de ahí las raíces en el aire y los helechos enterrados.
 *
 * @param {number} seed
 */
export function formaIsla(seed, { radio = ISLA_RADIO, quilla = ISLA_QUILLA } = {}) {
  const ruido = new SimplexNoise(seed);
  const borde = (th) => radioBorde(ruido, th, radio);

  /**
   * Radio de la peña en un rumbo y a una profundidad.
   *
   * Tres escalas, y las dos grandes van ESCALONADAS: contrafuertes que bajan,
   * estratos que vuelan unos sobre otros, y el picado. Siempre es un radio por
   * (rumbo, altura), así que ninguna cara puede mirar hacia dentro.
   */
  const roca = (th, y) => {
    const c = Math.cos(th);
    const s = Math.sin(th);
    const k = clamp(-y / quilla, 0, 1);
    const contrafuerte = escalon(ruido.noise3(c * 2.1, y * 0.045, s * 2.1), 2.2);
    const grieta = Math.abs(ruido.noise3(c * 5.2, y * 0.07 + 20, s * 5.2));
    // El estrato bucea: su cota cambia con el rumbo, o serían aros de barril.
    const capa = y * 0.52 + ruido.noise3(c * 1.1, 4.2, s * 1.1) * 1.5;
    const vuelo = 1 - smoothstep(0.1, 0.95, capa - Math.floor(capa));
    const picado = ruido.noise3(c * 9, y * 0.9, s * 9);
    const pliegue =
      contrafuerte * (0.13 + k * 0.16) -
      (1 - smoothstep(0, 0.16, grieta)) * 0.07 +
      (0.45 - vuelo) * 0.1 +
      picado * 0.025;
    // Arriba manda el borde del prado; el relieve entra poco a poco.
    return borde(th) * radioEnProfundidad(y, quilla) * (1 + pliegue * smoothstep(0.3, 2.2, -y));
  };
  return { ruido, borde, roca, radio, quilla };
}

/**
 * La isla de la fuente: su forma, más lo que le es propio —cauce, sendas y
 * dónde se puede plantar—.
 *
 * @param {number} seed
 * @param {{x:number,z:number}} entrada
 */
export function terrenoIsla(seed, entrada) {
  const forma = formaIsla(seed);
  const { ruido, borde } = forma;
  const rumboEntrada = Math.atan2(entrada.z, entrada.x);

  // ── El cauce ────────────────────────────────────────────────────────────
  // Sale de la fuente por el costado que da al mar, lejos de la llegada, y con
  // una ese floja: recto se lee como una zanja.
  const rumboCauce = rumboEntrada + 1.9;
  const fin = borde(rumboCauce) + 0.75;
  const puntos = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const r = 2.6 + (fin - 2.6) * t;
    const lado = Math.sin(t * Math.PI * 2) * 0.85 * (1 - t * 0.4);
    const c = Math.cos(rumboCauce);
    const s = Math.sin(rumboCauce);
    puntos.push(new THREE.Vector3(c * r - s * lado, 0.23 - 0.2 * smoothstep(0.25, 1, t), s * r + c * lado));
  }
  const cauce = { puntos, rumbo: rumboCauce };
  const alCauce = (x, z) => {
    let d = Infinity;
    let y = 0;
    for (const p of puntos) {
      const q = Math.hypot(p.x - x, p.z - z);
      if (q < d) { d = q; y = p.y; }
    }
    return { d, y };
  };

  /** Cota del prado, cauce excavado incluido. */
  const altura = (x, z) => {
    const r = Math.hypot(x, z);
    const k = r / borde(Math.atan2(z, x));
    const y = cotaCesped(k) + ruido.noise3(x * 0.2, 1.4, z * 0.2) * 0.16 * Math.max(0, 1 - k);
    if (r < FUENTE_RADIO) return y;
    const a = alCauce(x, z);
    return lerp(a.y - 0.28, y, smoothstep(0.5, 1.05, a.d));
  };

  // ── Lo que está ocupado por piedra ──────────────────────────────────────
  const dist = Math.hypot(entrada.x, entrada.z);
  const ux = entrada.x / dist;
  const uz = entrada.z / dist;
  /**
   * Distancia al eje de las sendas: la de llegada y, enfrente, la del puente.
   * Son la misma recta —se entra por un lado de la fuente y se sale por el
   * otro—, así que basta con no recortarla.
   */
  const aLaSenda = (x, z) => {
    const t = x * ux + z * uz;
    return Math.hypot(x - ux * t, z - uz * t);
  };
  /** El último tramo de la escalinata, que llega de través a la senda. */
  const alDesembarco = (x, z) => {
    const t = clamp((x - entrada.x) * 0.3 - (z - entrada.z) * 0.954, -0.4, 9);
    return Math.hypot(x - entrada.x - 0.3 * t, z - entrada.z + 0.954 * t);
  };
  /** ¿Se puede plantar aquí? `aire` es el radio de lo que se planta. */
  const libre = (x, z, aire = 0) =>
    Math.hypot(x, z) > CORRO_FUERA + aire &&
    aLaSenda(x, z) > 1.75 + aire &&
    // Más ancho que la senda: la escalinata mide 4,6 m y esto es su mitad larga.
    alDesembarco(x, z) > 2.7 + aire &&
    alCauce(x, z).d > 0.95 + aire;

  // Rumbos por los que se pasa o cae agua: ahí no puede flotar un pedrusco.
  const evitar = [rumboEntrada, rumboEntrada + Math.PI, rumboCauce];
  return { ...forma, altura, libre, cauce, alCauce, rumboEntrada, evitar, ux, uz, dist };
}

/** Hasta dónde llega el enlosado que rodea la fuente. */
const CORRO_FUERA = 6.1;

/**
 * La peña, como una sola malla.
 *
 * Se genera a mano y no con `LatheGeometry` porque el radio sale de
 * `terreno.roca`, que cambia con el rumbo: torneada saldría una peonza.
 */
export function cuerpoGeometry(terreno, seed) {
  const { quilla } = terreno;
  const random = makeRandom(seed + 17);
  const pos = [];
  const idx = [];
  for (let f = 0; f < FILAS_ROCA; f++) {
    // Más filas arriba, que es donde están los estratos anchos y lo que se mira.
    const y = -quilla * 0.985 * (f / (FILAS_ROCA - 1)) ** 1.25;
    for (let i = 0; i < SEGMENTOS; i++) {
      // Al tresbolillo: con las filas alineadas la malla se delata en columnas.
      const th = ((i + (f % 2) * 0.5) / SEGMENTOS) * Math.PI * 2;
      const r = terreno.roca(th, y);
      pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
    }
  }
  for (let f = 0; f + 1 < FILAS_ROCA; f++) {
    for (let i = 0; i < SEGMENTOS; i++) {
      const j = (i + 1) % SEGMENTOS;
      const a = f * SEGMENTOS + i;
      const b = f * SEGMENTOS + j;
      const c = (f + 1) * SEGMENTOS + i;
      const d = (f + 1) * SEGMENTOS + j;
      // Cara HACIA FUERA. Del revés, con recorte por cara trasera, se ve el
      // interior del otro lado y la peña parece un cuenco oscuro. La diagonal
      // sigue al tresbolillo: siempre la corta de las dos.
      if (f % 2) idx.push(a, b, d, a, d, c);
      else idx.push(a, b, c, b, d, c);
    }
  }
  // La punta, cerrando el último anillo en un solo vértice.
  const punta = pos.length / 3;
  pos.push((random() - 0.5) * 0.2, -quilla, (random() - 0.5) * 0.2);
  const ultimo = (FILAS_ROCA - 1) * SEGMENTOS;
  for (let i = 0; i < SEGMENTOS; i++) idx.push(ultimo + i, ultimo + ((i + 1) % SEGMENTOS), punta);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * La capa de tierra entre la hierba y la roca.
 *
 * Es la banda que faltaba: el prado pasaba a granito sin nada en medio, y
 * ningún prado crece sobre granito pelado. El borde de abajo va roto a mordiscos.
 */
export function tierraMesh(terreno) {
  const pos = [];
  const idx = [];
  const col = [];
  const clara = new THREE.Color(PALETTE.earth).multiplyScalar(0.62);
  const honda = new THREE.Color(PALETTE.earth).multiplyScalar(0.3);
  const c = new THREE.Color();
  const FILAS = 7;
  for (let f = 0; f <= FILAS; f++) {
    const t = f / FILAS;
    for (let i = 0; i < SEGMENTOS; i++) {
      const th = (i / SEGMENTOS) * Math.PI * 2;
      const cx = Math.cos(th);
      const cz = Math.sin(th);
      const hondo = 1.05 + terreno.ruido.noise3(cx * 6, 8.8, cz * 6) * 0.5 + terreno.ruido.noise3(cx * 17, 2.2, cz * 17) * 0.28;
      const y = -0.03 - hondo * t;
      const bulto = terreno.ruido.noise3(cx * 13, t * 1.8, cz * 13) * 0.16 + terreno.ruido.noise3(cx * 30, t * 4, cz * 30) * 0.08;
      // La última fila se mete en la peña: así no hay costura que ver.
      const r = f === FILAS ? terreno.roca(th, y) - 0.4 : Math.max(terreno.roca(th, y), terreno.borde(th)) + 0.1 + bulto * Math.sin(t * Math.PI);
      pos.push(cx * r, y, cz * r);
      const veta = terreno.ruido.noise3(cx * 24, t * 5, cz * 24) * 0.3;
      c.copy(clara).lerp(honda, clamp(t * 0.9 + bulto * 2 + veta, 0, 1));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let f = 0; f < FILAS; f++) {
    for (let i = 0; i < SEGMENTOS; i++) {
      const j = (i + 1) % SEGMENTOS;
      const a = f * SEGMENTOS;
      const b = a + SEGMENTOS;
      idx.push(a + i, a + j, b + i, a + j, b + j, b + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  applyToonShading(mat, { ...TOON_PRESETS.terrain, key: 'isla-tierra' });
  const m = new THREE.Mesh(g, mat);
  m.name = 'isla-tierra';
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * La loma de hierba, con el cauce excavado y el canto vencido hacia fuera.
 *
 * Va en malla APARTE de la peña porque lleva otro material. El último anillo
 * pasa el borde y cae a mechones: un prado cortado a ras parece serrado.
 */
export function cespedGeometry(terreno) {
  const pos = [0, terreno.altura(0, 0.001), 0];
  const idx = [];
  const ANILLOS = 40;
  for (let a = 1; a <= ANILLOS + 1; a++) {
    const labio = a > ANILLOS;
    for (let i = 0; i < SEGMENTOS; i++) {
      const th = (i / SEGMENTOS) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      if (labio) {
        const cae = 0.3 + Math.abs(terreno.ruido.noise3(c * 21, 5.5, s * 21)) * 0.55;
        const r = terreno.borde(th) + 0.3;
        pos.push(c * r, -cae, s * r);
        continue;
      }
      const r = terreno.borde(th) * (a / ANILLOS);
      pos.push(c * r, terreno.altura(c * r, s * r), s * r);
    }
  }
  for (let i = 0; i < SEGMENTOS; i++) idx.push(0, 1 + ((i + 1) % SEGMENTOS), 1 + i);
  for (let a = 1; a <= ANILLOS; a++) {
    for (let i = 0; i < SEGMENTOS; i++) {
      const j = (i + 1) % SEGMENTOS;
      const p = 1 + (a - 1) * SEGMENTOS;
      const q = 1 + a * SEGMENTOS;
      // Cara arriba: del revés se ve el interior de la peña.
      idx.push(p + i, p + j, q + i, p + j, q + j, q + i);
    }
  }

  // El verde lo pone la textura del prado del mundo; aquí sólo se matiza a
  // manchas grandes. Y la UV va en metros partidos por la baldosa del terreno
  // (700), así que la mata mide lo mismo aquí que cuarenta metros más abajo.
  const col = [];
  const uv = [];
  for (let i = 0; i < pos.length; i += 3) {
    const n = terreno.ruido.noise3(pos[i] * 0.14, 3.7, pos[i + 2] * 0.14);
    const t = 0.95 + n * 0.16;
    col.push(t * (1 + n * 0.05), t, t * 0.96);
    uv.push(pos[i] / 700, pos[i + 2] / 700);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * El césped, con el MISMO sombreado y la MISMA textura que el prado del mundo.
 *
 * Fue el único material que no pasaba por `applyToonShading`, y de noche la
 * cubierta se quedaba de un verde de rotulador mientras el prado de abajo se
 * apagaba: no era el tono, era que no se enteraba de qué hora es. `estacion:
 * 'hierba'` lo mete además en la tabla de estaciones, y la sombra de nubes lo
 * ata a la luz que barre el prado.
 */
export function cespedMaterial() {
  const prado = turf({ seed: SEED + 4, repeat: 46 });
  const mat = new THREE.MeshStandardMaterial({
    map: prado.map,
    normalMap: prado.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    vertexColors: true,
    roughness: 0.95,
  });
  applyToonShading(mat, { ...TOON_PRESETS.terrain, cloudShadow: 0.42, key: 'isla-cesped', estacion: 'hierba' });
  return mat;
}

/**
 * El prado de la isla visto como campo de alturas, en coordenadas de MUNDO.
 *
 * Es lo que pide `createGrass`: con esto la isla lleva la MISMA hierba que el
 * promontorio, no una parecida. Donde hay piedra o agua responde bajo el nivel
 * del mar, que es como el sembrador entiende «aquí no».
 */
export function campoIsla(isla) {
  const { terreno } = isla.userData;
  isla.updateWorldMatrix(true, false);
  const inversa = isla.matrixWorld.clone().invert();
  const origen = new THREE.Vector3().setFromMatrixPosition(isla.matrixWorld);
  const p = new THREE.Vector3();
  const normal = new THREE.Vector3(0, 1, 0);
  return {
    centro: { x: origen.x, z: origen.z },
    height(x, z) {
      p.set(x, origen.y, z).applyMatrix4(inversa);
      if (Math.hypot(p.x, p.z) > terreno.borde(Math.atan2(p.z, p.x)) * 0.985) return -1;
      if (!terreno.libre(p.x, p.z)) return -1;
      return origen.y + terreno.altura(p.x, p.z);
    },
    normal: () => normal,
    rockiness: () => 0,
  };
}

/**
 * Cota de la loma de hierba a un radio normalizado `k`.
 *
 * Vive fuera de `cespedGeometry` porque hay tres cosas que necesitan saber a
 * qué altura queda el prado y sólo una de ellas es el prado: los árboles y las
 * piedras se plantan sobre él, y a ojo quedan flotando o enterrados.
 */
export function cotaCesped(k) {
  return 0.3 * (1 - k * k) - 0.58 * Math.exp(-((k / 0.27) ** 2));
}

/**
 * La fuente: un brocal de piedra con un menhir en el eje.
 *
 * Es lo que la sección quiere decir. La experiencia no es un montón que crece:
 * es agua que sigue manando, siempre la misma y nunca la misma. Por eso está en
 * el centro y por eso no se le pone tapa.
 */
function fuenteGrupo(terreno, seed) {
  const g = new THREE.Group();
  g.name = 'fuente';
  const random = makeRandom(seed + 404);

  const rumboCauce = terreno.cauce.rumbo;
  const lejosDelCauce = (th) => Math.abs(Math.atan2(Math.sin(th - rumboCauce), Math.cos(th - rumboCauce)));

  // Brocal en dos hiladas: sillares a tope y albardilla volada, a matajunta.
  //
  // Los sillares iban con el largo hacia el CENTRO, no siguiendo la corona, y
  // por eso parecían trece piedras puestas alrededor de un charco. Se abre un
  // solo hueco: por donde sale el agua.
  const sillares = [];
  const N = 18;
  const cuerda = (2 * Math.PI * FUENTE_RADIO) / N;
  for (let i = 0; i < N; i++) {
    const th = rumboCauce + ((i + 0.5) / N) * Math.PI * 2;
    const poner = (geo, a, r, y) => {
      geo.rotateY(Math.PI / 2 - a);
      geo.translate(Math.cos(a) * r, y, Math.sin(a) * r);
      sillares.push(geo);
    };
    if (lejosDelCauce(th) > 0.2) {
      poner(
        createStone({ width: cuerda * 0.97, height: 0.86 + random() * 0.06, depth: 0.74, seed: SEED + 6100 + i, detail: 4, erosion: 0.06, roundness: 0.2, taper: 0.02 }),
        th, FUENTE_RADIO, -0.32
      );
    }
    const th2 = rumboCauce + (i / N) * Math.PI * 2;
    if (lejosDelCauce(th2) > 0.3) {
      poner(
        createSlab({ width: cuerda * 1.02, height: 0.23, depth: 1.02, seed: SEED + 6150 + i, detail: 4, erosion: 0.09 }),
        th2, FUENTE_RADIO + 0.03, 0.5 + random() * 0.03
      );
    }
  }
  const brocal = stoneMesh(mergeGeometries(sillares, false), { name: 'fuente-brocal' });
  g.add(brocal);
  for (const s of sillares) s.dispose();

  // El corro: dos vueltas de losa a ras de hierba, como los estrados de abajo.
  const losas = [];
  for (const [r, ancho, n] of [[4.45, 1.0, 19], [5.55, 1.05, 24]]) {
    for (let i = 0; i < n; i++) {
      const th = ((i + random() * 0.12) / n) * Math.PI * 2;
      const x = Math.cos(th) * r;
      const z = Math.sin(th) * r;
      if (terreno.alCauce(x, z).d < 1.15) continue;
      const losa = createSlab({
        width: ((2 * Math.PI * r) / n) * (0.88 + random() * 0.07),
        height: 0.3,
        depth: ancho * (0.92 + random() * 0.08),
        seed: SEED + 6300 + losas.length,
        erosion: 0.05,
      });
      losa.rotateY(Math.PI / 2 - th);
      losa.translate(x, terreno.altura(x, z) - 0.2 + random() * 0.05, z);
      losas.push(losa);
    }
  }
  g.add(stoneMesh(mergeGeometries(losas, false), { name: 'fuente-corro' }));
  for (const l of losas) l.dispose();

  // Suelo del pilón, un poco hundido: el agua tiene que tener fondo.
  const fondo = new THREE.Mesh(
    new THREE.CircleGeometry(FUENTE_RADIO + 0.3, 40).rotateX(-Math.PI / 2),
    rockMaterial({ dark: true })
  );
  fondo.position.y = -0.45;
  fondo.receiveShadow = true;
  fondo.name = 'fuente-fondo';
  g.add(fondo);

  // El menhir del eje, del que mana, sobre un pedestal de cantos.
  const ALTO = 3.9;
  const menhir = stoneMesh(
    createStone({ width: 1.3, height: ALTO, depth: 1.15, seed: SEED + 6200, detail: 4, erosion: 0.11, taper: 0.3, roundness: 0.24 }),
    { name: 'fuente-menhir' }
  );
  menhir.position.y = -0.45;
  g.add(menhir);
  const pie = [];
  for (let i = 0; i < 8; i++) {
    const th = (i / 8) * Math.PI * 2 + random() * 0.4;
    const r = 0.85 + random() * 0.2;
    const canto = createBoulder({ radius: 0.34 + random() * 0.2, seed: SEED + 6220 + i, detail: 2 });
    canto.rotateY(random() * 6);
    canto.translate(Math.cos(th) * r, -0.2 - random() * 0.12, Math.sin(th) * r);
    pie.push(canto);
  }
  g.add(stoneMesh(mergeGeometries(pie, false), { name: 'fuente-pie', dark: true }));
  for (const c of pie) c.dispose();

  // Una runa por cara: agua, viaje, cosecha y protección.
  g.userData.runas = ['laguz', 'raidho', 'jera', 'algiz'].map((nombre, i) => {
    const runa = glyphDecal(RUNES[nombre] ?? RUNES.dagaz, {
      size: 0.95, color: PALETTE.arcane, intensity: 0.7, pulse: 0.3, speed: 0.6, lineWidth: 0.045, glow: 0.06,
    });
    const a = (i / 4) * Math.PI * 2;
    const fondo = i % 2 ? 0.66 : 0.6;
    runa.position.set(Math.sin(a) * fondo, 1.75, Math.cos(a) * fondo);
    runa.rotation.y = a;
    g.add(runa);
    return runa;
  });

  return g;
}

/**
 * La lámina de agua del manantial.
 *
 * Con el mismo vocabulario que el mar de abajo, porque es el mismo mundo: red
 * de cáusticas de Worley, bandas de color por profundidad y espuma de orilla.
 * Antes era un disco translúcido de un solo tono — correcto y mudo, la clase de
 * pieza que no se mira dos veces.
 *
 * ── Lo que NO se copia del mar ─────────────────────────────────────────────
 *
 * El oleaje. Un mar tiene viento y kilómetros; un pilón de tres metros tiene
 * una piedra en el centro de la que mana. Así que las olas de Gerstner se
 * cambian por ondas CONCÉNTRICAS que salen del eje, que es lo que hace el agua
 * cuando brota, y por unas pocas gotas que caen y abren su propio anillo.
 *
 * Esas ondas hacen tres trabajos con una sola cuenta: mueven la superficie de
 * verdad en el vértice, deforman la red de cáusticas del fondo y quiebran el
 * reflejo. Calcularlas tres veces por separado habría dado tres aguas distintas
 * superpuestas.
 *
 * ── La malla es de anillos, no un abanico ──────────────────────────────────
 *
 * `CircleGeometry` es un abanico: todos los triángulos comparten el vértice del
 * centro y sólo hay vértices en el borde. Con eso el desplazamiento vertical no
 * tiene dónde ocurrir — el agua se movería sólo en el canto. De ahí el disco de
 * anillos.
 */
function discoDeAnillos(radio, anillos, segmentos) {
  const pos = [];
  const idx = [];
  pos.push(0, 0, 0);
  for (let a = 1; a <= anillos; a++) {
    const r = (a / anillos) * radio;
    for (let i = 0; i < segmentos; i++) {
      const th = (i / segmentos) * Math.PI * 2;
      pos.push(Math.cos(th) * r, 0, Math.sin(th) * r);
    }
  }
  for (let i = 0; i < segmentos; i++) idx.push(0, 1 + ((i + 1) % segmentos), 1 + i);
  for (let a = 1; a < anillos; a++) {
    for (let i = 0; i < segmentos; i++) {
      const j = (i + 1) % segmentos;
      const p = 1 + (a - 1) * segmentos;
      const q = 1 + a * segmentos;
      idx.push(p + i, q + i, p + j, p + j, q + i, q + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const AGUA_VERTEX = `
  uniform float uTime;
  uniform float uRadio;
  varying vec2 vPos;
  varying float vAltura;

  // Las mismas ondas que el fragmento, calculadas una vez.
  float ondas( vec2 p, float t ) {
    float r = length( p );
    // El pulso del manantial: anillos que salen del eje.
    float h = sin( r * 7.5 - t * 2.1 ) * 0.020 * smoothstep( 0.0, 0.5, r );
    h += sin( r * 15.0 - t * 3.4 ) * 0.008;
    // Tres gotas, cada una con su sitio y su compás.
    vec2 g1 = vec2( 0.42, -0.30 );
    vec2 g2 = vec2( -0.55, 0.18 );
    vec2 g3 = vec2( 0.10, 0.62 );
    h += sin( length( p - g1 ) * 22.0 - t * 5.0 ) * 0.006 * exp( -length( p - g1 ) * 1.6 );
    h += sin( length( p - g2 ) * 19.0 - t * 4.1 ) * 0.005 * exp( -length( p - g2 ) * 1.5 );
    h += sin( length( p - g3 ) * 25.0 - t * 6.2 ) * 0.004 * exp( -length( p - g3 ) * 1.8 );
    return h;
  }

  void main() {
    vPos = position.xz / uRadio;
    vAltura = ondas( position.xz, uTime );
    vec3 p = position;
    p.y += vAltura;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
  }
`;

const AGUA_FRAGMENT = `
  uniform float uTime;
  uniform vec3 uHondo;
  uniform vec3 uSomero;
  uniform vec3 uEspuma;
  uniform vec3 uCaustica;
  uniform vec3 uBrillo;
  uniform float uNoche;
  varying vec2 vPos;
  varying float vAltura;

  vec2 hash22( vec2 p ) {
    p = vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) );
    return fract( sin( p ) * 43758.5453 );
  }

  // Red de cáusticas: distancia al borde entre celdas de Worley, F2 - F1.
  // F1 solo da manchas redondas; la diferencia es la que da la MALLA.
  float causticEdge( vec2 p, float t ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    float d1 = 8.0;
    float d2 = 8.0;
    for ( int y = -1; y <= 1; y++ ) {
      for ( int x = -1; x <= 1; x++ ) {
        vec2 g = vec2( float( x ), float( y ) );
        vec2 o = hash22( i + g );
        o = 0.5 + 0.42 * sin( t * 0.85 + 6.2831 * o );
        float d = length( g + o - f );
        if ( d < d1 ) { d2 = d1; d1 = d; }
        else if ( d < d2 ) { d2 = d; }
      }
    }
    return d2 - d1;
  }

  void main() {
    float r = length( vPos );
    if ( r > 1.0 ) discard;

    // Profundidad: honda en la corona entre el menhir y el brocal, somera en
    // los dos bordes. Un pilón no es un cuenco liso.
    float hondura = smoothstep( 0.15, 0.55, r ) * ( 1.0 - smoothstep( 0.72, 1.0, r ) );
    vec3 color = mix( uSomero, uHondo, hondura * 0.85 );

    // La red del fondo, arrastrada por las ondas de la superficie. Es lo que
    // hace que el fondo se retuerza en vez de limitarse a desplazarse.
    // A escala de PILÓN, no de mar. Con 4,6 las celdas de Worley medían medio
    // metro sobre un charco de tres, así que la red salía como vetas de mármol:
    // no eran cáusticas, era el mismo patrón mirado demasiado de cerca.
    vec2 cp = vPos * 13.0 + vAltura * 34.0;
    float e1 = causticEdge( cp, uTime * 0.9 );
    float e2 = causticEdge( cp * 2.3 + 3.1, uTime * 1.3 );
    float red = pow( clamp( e1, 0.0, 1.0 ), 2.2 ) + 0.45 * pow( clamp( e2, 0.0, 1.0 ), 2.6 );
    // Más marcada donde hay poca agua, que es donde de verdad se ven.
    red *= mix( 1.0, 0.35, hondura );
    color += uCaustica * red * 0.55;

    // Espuma de orilla contra el brocal, y en las crestas de las ondas. Recorte
    // duro y no degradado: la espuma pintada tiene contorno; difuminada se
    // convierte en niebla.
    // Un filete contra la piedra, no una banda. Iba de 0,88 a 1,0 —un doce por
    // ciento del radio, veinte centímetros de espuma en un pilón de tres
    // metros— y con la cresta de cada onda encendida por encima: el agua salía
    // con un aro blanco de plástico y anillos de nata.
    float orilla = smoothstep( 0.945, 1.0, r );
    float cresta = smoothstep( 0.017, 0.025, vAltura );
    float espuma = smoothstep( 0.4, 0.7, orilla * 0.95 + cresta * 0.35 );
    color = mix( color, uEspuma, espuma * 0.55 );

    // De noche el manantial es lo único que alumbra ahí arriba, y alumbra en
    // ARCANO. Sumando el color de las cáusticas —que es casi blanco— el pilón
    // se convertía en una caja de luz: brillaba, pero podría haber sido una
    // farola. Lo que tiene que decir es que el agua es de otro mundo.
    color += uBrillo * uNoche * ( 0.14 + red * 0.42 );

    // Más opaca en el centro y más translúcida en el canto: así se adivina la
    // piedra del fondo junto al brocal y no parece una tapa.
    // Se tiene que adivinar la piedra del fondo: opaca del todo es una tapa.
    float alfa = mix( 0.7, 0.42, smoothstep( 0.5, 1.0, r ) );
    gl_FragColor = vec4( color, alfa );
    #include <colorspace_fragment>
  }
`;

export function aguaMesh(RADIO = FUENTE_RADIO - 0.62) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uRadio: { value: RADIO },
      uHondo: { value: new THREE.Color(PALETTE.oceanDeep) },
      uSomero: { value: new THREE.Color(PALETTE.oceanShallow) },
      uEspuma: { value: new THREE.Color(PALETTE.foam) },
      uCaustica: { value: new THREE.Color(PALETTE.caustic) },
      uBrillo: { value: new THREE.Color(PALETTE.arcane) },
      uNoche: { value: 0 },
    },
    vertexShader: AGUA_VERTEX,
    fragmentShader: AGUA_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(discoDeAnillos(RADIO, 14, 56), mat);
  m.name = 'fuente-agua';
  m.position.y = 0.26;
  m.renderOrder = 2;
  return m;
}

/**
 * El arbolado de la cubierta.
 *
 * Es lo que ata la isla al resto del mundo. Una peña con hierba y una fuente se
 * lee como una maqueta; con los mismos carballos y el mismo matorral que crecen
 * cuarenta metros más abajo, se lee como un trozo de la isla grande que se
 * soltó. No hace falta que sean parecidos: tienen que ser LOS MISMOS, del mismo
 * `createTree` y con los mismos materiales.
 *
 * Se instancian por especie —dos llamadas de dibujo cada una— y no se plantan
 * sueltos, que siete árboles sueltos son catorce llamadas por lo mismo.
 */
function arbolado(terreno, seed) {
  const g = new THREE.Group();
  g.name = 'isla-arbolado';
  const random = makeRandom(seed + 777);

  // Rumbo por el que llega la escalinata: por ahí no se planta nada. Un
  // carballo en la boca de la escalera tapa la llegada y, peor, tapa la fuente
  // justo desde donde se la ve por primera vez.
  const { rumboEntrada } = terreno;

  const lotes = new Map();
  const PLANTAS = [
    ['carballo', 0.52, 0.72, 4],
    ['arbusto', 0.62, 0.86, 5],
    ['helecho', 0.5, 0.8, 4],
  ];

  // Por SECTORES y a zancadas COPRIMAS.
  //
  // Con ángulos al azar los trece se apelotonaron en un tercio de la cubierta:
  // el azar uniforme se agrupa, y un prado que se ha dejado crecer no. Y con
  // sectores consecutivos pasaba otra cosa peor de ver que de explicar — cada
  // especie cogía un arco seguido, así que había un rincón de carballos, otro
  // de matorral y otro de helechos, como un vivero.
  //
  // Avanzando de cinco en cinco sobre trece sectores —y 5 y 13 no tienen
  // divisores comunes— se recorren los trece antes de repetir ninguno, y las
  // tres especies se entrelazan.
  let sector = 0;
  const SECTORES = 13;
  const ZANCADA = 5;
  for (const [especie, kMin, kMax, cuantos] of PLANTAS) {
    const puestos = [];
    let intentos = 0;
    while (puestos.length < cuantos && intentos++ < 60) {
      const th = ((sector % SECTORES) / SECTORES) * Math.PI * 2 + (random() - 0.5) * 0.4;
      // Diferencia angular con la entrada, en [-π, π].
      let d = th - rumboEntrada;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (Math.abs(d) < 0.75) { sector += ZANCADA; continue; }
      const k = kMin + random() * (kMax - kMin);
      const r = ISLA_RADIO * k;
      const x = Math.cos(th) * r;
      const z = Math.sin(th) * r;
      sector += ZANCADA;
      if (!terreno.libre(x, z, especie === 'carballo' ? 1.5 : 0.3)) continue;
      if (puestos.some((p) => Math.hypot(p.x - x, p.z - z) < 3.4)) continue;
      puestos.push({ x, z, y: terreno.altura(x, z) - 0.05, giro: random() * Math.PI * 2, escala: 0.42 + random() * 0.2 });
    }
    if (puestos.length) lotes.set(especie, puestos);
  }

  const m4 = new THREE.Matrix4();
  for (const [especie, puestos] of lotes) {
    const planta = createTree({ species: especie, seed: seed + especie.length * 31 });
    const tronco = new THREE.InstancedMesh(planta.trunk, barkMaterial(), puestos.length);
    const copa = new THREE.InstancedMesh(planta.canopy, leafMaterial(especie), puestos.length);
    tronco.name = `isla-${especie}-tronco`;
    copa.name = `isla-${especie}-copa`;
    tronco.castShadow = true;
    copa.castShadow = true;
    puestos.forEach((p, i) => {
      m4.compose(
        new THREE.Vector3(p.x, p.y, p.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.giro, 0)),
        new THREE.Vector3(p.escala, p.escala, p.escala)
      );
      tronco.setMatrixAt(i, m4);
      copa.setMatrixAt(i, m4);
    });
    tronco.instanceMatrix.needsUpdate = true;
    copa.instanceMatrix.needsUpdate = true;
    g.add(tronco, copa);
  }
  return g;
}

/**
 * Tres piedras runadas, el trilito de la llegada y el menhir caído.
 *
 * La isla es el final del Camino del Viajero y todo el camino está jalonado de
 * piedra hincada: sin ninguna arriba, el remate no pertenece a la serie. Las
 * runadas miran a la fuente y ceden un poco, que llevan ahí más tiempo que la
 * escalinata. El caído es lo único que cuenta que aquí ha pasado tiempo: los de
 * pie son un lugar, el tumbado es una historia.
 */
function piedras(terreno, seed) {
  const g = new THREE.Group();
  g.name = 'isla-piedras';
  const random = makeRandom(seed + 313);
  const { rumboEntrada, ux, uz } = terreno;
  const glifos = [];

  [[0.95, 'espirales'], [2.5, 'triskel'], [4.6, 'espirales']].forEach(([giro, motif], i) => {
    const th = rumboEntrada + giro;
    const r = ISLA_RADIO * 0.72;
    const x = Math.cos(th) * r;
    const z = Math.sin(th) * r;
    const piedra = runeStone({
      width: 1.75, height: 4.0 + random() * 1.3, depth: 1.05, motif, seed: SEED + 6400 + i * 7, glow: 0.5,
    });
    piedra.position.set(x, terreno.altura(x, z) - 0.3, z);
    piedra.rotation.set(0, Math.atan2(-x, -z), (random() - 0.5) * 0.12);
    if (piedra.userData.glyph) glifos.push(piedra.userData.glyph);
    g.add(piedra);
  });

  // La puerta. Se pasa por debajo: es el umbral entre el camino y el sitio.
  const R = 8.7;
  const puerta = createTrilithon({
    height: 4.7, gap: 3.7, postWidth: 1.15, postDepth: 1.0, lintelOverhang: 0.55, lintelHeight: 0.85, seed: 77,
  });
  puerta.position.set(ux * R, terreno.altura(ux * R, uz * R) - 0.3, uz * R);
  puerta.rotation.y = Math.atan2(ux, uz);
  g.add(puerta);

  const caido = stoneMesh(
    (() => {
      const geo = createStone({ width: 1.2, height: 4.4, depth: 1.0, seed: SEED + 6900, erosion: 0.18 });
      geo.rotateZ(Math.PI / 2 + 0.06);
      geo.rotateY(1.1);
      return geo;
    })(),
    { name: 'isla-menhir-caido' }
  );
  const th = rumboEntrada + 3.85;
  const cx = Math.cos(th) * ISLA_RADIO * 0.6;
  const cz = Math.sin(th) * ISLA_RADIO * 0.6;
  caido.position.set(cx, terreno.altura(cx, cz) + 0.2, cz);
  g.add(caido);

  g.userData.glifos = glifos;
  return g;
}

/**
 * La nube que la sostiene sin sostenerla.
 *
 * No es adorno: es lo que da ESCALA. Sin nada debajo, una peña en el aire puede
 * medir tres metros o trescientos, y el ojo elige lo pequeño. Con una nube por
 * debajo, la peña mide lo que mide una nube.
 *
 * ── Por qué motas y no poliedros ───────────────────────────────────────────
 *
 * La primera versión era un montón de icosaedros achatados. Tenía todos los
 * papeles en regla —color de nube, caras planas como el resto del mundo— y se
 * leía como poliespán: una nube no tiene silueta, y aquello tenía once.
 *
 * Esto son motas sueltas orientadas a cámara con una caída suave. Al girar
 * alrededor no hay ninguna cara que se ponga de perfil, y donde dos se
 * superponen la densidad se suma sola. Es lo que hace que parezca que tiene
 * dentro.
 *
 * ── El truco del volumen es el TONO, no la forma ───────────────────────────
 *
 * Las motas no reciben luz, así que un cúmulo de un solo blanco sale plano por
 * mucha mota que lleve. Las de abajo van del color de sombra de nube del mundo
 * y las de arriba del de luz: eso solo ya dibuja un cúmulo iluminado desde
 * arriba, que es de donde viene el sol.
 */
export function nube(seed, { radio = ISLA_RADIO, quilla = ISLA_QUILLA, motas = 46 } = {}) {
  const g = new THREE.Group();
  g.name = 'isla-nube';
  const random = makeRandom(seed + 55);
  const textura = radialSprite({ size: 128, falloff: 2.1 });
  const oscuro = new THREE.Color(PALETTE.cloudShade);
  const claro = new THREE.Color(PALETTE.cloudLight);

  // Arrimada a la punta de la quilla. Colgada a una quilla entera por debajo no
  // se veía desde el prado, que es desde donde hace su trabajo: dar escala.
  const TECHO = -quilla * 0.66;
  const HONDO = 13;
  for (let i = 0; i < motas; i++) {
    const th = random() * Math.PI * 2;
    // Repartidas en un disco achatado más ancho que la isla: una nube que cabe
    // dentro de la silueta de la peña no se ve desde ningún sitio útil.
    const r = Math.sqrt(random()) * radio * 1.65;
    const alto = random();
    const y = TECHO - alto * HONDO;
    const tam = 7 + random() * 11;

    const mat = new THREE.SpriteMaterial({
      map: textura,
      color: oscuro.clone().lerp(claro, 1 - alto * 0.85),
      transparent: true,
      opacity: 0.26 + random() * 0.2,
      depthWrite: false,
      fog: true,
    });
    const m = new THREE.Sprite(mat);
    m.position.set(Math.cos(th) * r, y, Math.sin(th) * r);
    m.scale.set(tam, tam * 0.72, 1);
    g.add(m);
  }
  g.renderOrder = -1;
  return g;
}

/**
 * Cantos sueltos sobre el prado.
 *
 * Sin ellos la cubierta es un fieltro verde: catorce metros de un solo tono con
 * los árboles plantados encima, y el ojo lee moqueta. Los mismos cantos que
 * salpican el prado de la isla grande dicen que esto es terreno y no una
 * superficie.
 */
function cantos(terreno, seed) {
  const random = makeRandom(seed + 1201);
  const geos = [];
  for (let i = 0; i < 90 && geos.length < 26; i++) {
    const th = random() * Math.PI * 2;
    const r = terreno.borde(th) * (0.4 + random() * 0.56);
    const x = Math.cos(th) * r;
    const z = Math.sin(th) * r;
    const radio = 0.2 + random() ** 2 * 0.75;
    if (!terreno.libre(x, z, radio)) continue;
    const g = createBoulder({ radius: radio, seed: SEED + 6600 + i, detail: 2 });
    g.scale(1, 0.6 + random() * 0.4, 1);
    g.rotateY(random() * Math.PI * 2);
    // Medio enterrados: posados encima parecen caídos de un camión.
    g.translate(x, terreno.altura(x, z) - radio * 0.4, z);
    geos.push(g);
  }
  const m = stoneMesh(mergeGeometries(geos, false), { name: 'isla-cantos', dark: true });
  m.castShadow = true;
  m.receiveShadow = true;
  for (const g of geos) g.dispose();
  return m;
}


/**
 * Cubierta vegetal: mata menuda repartida por todo el prado.
 *
 * Es lo que separa un prado de una alfombra. El arbolado da silueta y los
 * cantos dan textura, pero entre unos y otros quedaban descampados de verde
 * liso donde no crece nada, y eso en un sitio que lleva ahí siglos no pasa.
 *
 * Va en su propia pasada y no dentro de `arbolado` porque la regla es otra:
 * aquel se reparte por sectores para que se vea equilibrado, y ésta se
 * amontona donde puede, que es como crece el brezo.
 */
function matorral(terreno, seed) {
  const g = new THREE.Group();
  g.name = 'isla-matorral';
  const random = makeRandom(seed + 2024);
  const { rumboEntrada } = terreno;

  // Los del CANTO van vencidos hacia fuera: asoman por encima del borde y
  // rompen la línea del prado contra el cielo, que era un corte de tijera.
  for (const [especie, cuantos, escMin, escMax, canto] of [
    ['brezo', 40, 0.3, 0.62, false],
    ['helecho', 30, 0.26, 0.5, false],
    ['helecho', 34, 0.35, 0.65, true],
    ['brezo', 26, 0.4, 0.7, true],
  ]) {
    const puestos = [];
    for (let i = 0; i < cuantos * 3 && puestos.length < cuantos; i++) {
      const th = random() * Math.PI * 2;
      const r = terreno.borde(th) * (canto ? 0.955 + random() * 0.04 : 0.3 + Math.sqrt(random()) * 0.64);
      const x = Math.cos(th) * r;
      const z = Math.sin(th) * r;
      if (!terreno.libre(x, z, 0.25)) continue;
      const d = Math.atan2(Math.sin(th - rumboEntrada), Math.cos(th - rumboEntrada));
      if (Math.abs(d) < 0.28) continue;
      const giro = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), random() * Math.PI * 2);
      if (canto) {
        // Vencer hacia fuera es girar alrededor de la tangente al borde.
        const tangente = new THREE.Vector3(Math.sin(th), 0, -Math.cos(th));
        giro.premultiply(new THREE.Quaternion().setFromAxisAngle(tangente, 0.45 + random() * 0.5));
      }
      puestos.push({ x, z, y: terreno.altura(x, z) - 0.04, giro, escala: escMin + random() * (escMax - escMin) });
    }
    if (!puestos.length) continue;
    const planta = createTree({ species: especie, seed: seed + especie.length * 17 });
    const m4 = new THREE.Matrix4();
    for (const [geo, mat, sufijo] of [
      [planta.trunk, barkMaterial(), 'tallo'],
      [planta.canopy, leafMaterial(especie), 'mata'],
    ]) {
      const inst = new THREE.InstancedMesh(geo, mat, puestos.length);
      inst.name = `isla-${especie}-${canto ? 'canto-' : ''}${sufijo}`;
      inst.castShadow = true;
      puestos.forEach((p, i) => {
        m4.compose(
          new THREE.Vector3(p.x, p.y, p.z),
          p.giro,
          new THREE.Vector3(p.escala, p.escala, p.escala)
        );
        inst.setMatrixAt(i, m4);
      });
      inst.instanceMatrix.needsUpdate = true;
      g.add(inst);
    }
  }
  return g;
}

/**
 * La senda de losas, del último peldaño al corro de la fuente.
 *
 * Hace un trabajo que no es decorativo: dice POR DÓNDE. Va en hiladas de dos o
 * tres piezas con junta, no en fila india: nueve losas en zigzag que se tocaban
 * se leían desde arriba como una oruga.
 */
function senda(terreno, seed) {
  const random = makeRandom(seed + 3131);
  const geos = [];
  const ANCHO = 2.9;
  // Dos tramos en la misma recta: el que llega y, pasada la fuente, el que va
  // al puente del templo.
  const { rumboEntrada, dist } = terreno;
  const alPuente = rumboEntrada + Math.PI;
  for (const [ux, uz, hasta] of [
    [terreno.ux, terreno.uz, dist + 0.6],
    [-terreno.ux, -terreno.uz, terreno.borde(alPuente) - 2.6],
  ]) for (let r = CORRO_FUERA + 0.45; r < hasta; ) {
    const fondo = 0.85 + random() * 0.35;
    const piezas = random() < 0.5 ? 2 : 3;
    // Reparto desigual del ancho, para que las juntas no se alineen.
    const pesos = Array.from({ length: piezas }, () => 0.75 + random() * 0.6);
    const suma = pesos.reduce((a, b) => a + b, 0);
    let lado = -ANCHO / 2 + (random() - 0.5) * 0.25;
    for (const p of pesos) {
      const ancho = (p / suma) * ANCHO;
      const o = lado + ancho / 2;
      lado += ancho;
      const x = ux * (r + fondo / 2) - uz * o;
      const z = uz * (r + fondo / 2) + ux * o;
      const losa = createSlab({
        width: ancho - 0.13, height: 0.3, depth: fondo - 0.12, seed: SEED + 6800 + geos.length, erosion: 0.07,
      });
      losa.rotateY(Math.atan2(ux, uz) + (random() - 0.5) * 0.08);
      // Hundidas: una losa apoyada encima de la hierba parece caída de un camión.
      losa.translate(x, terreno.altura(x, z) - 0.19 + random() * 0.05, z);
      geos.push(losa);
    }
    r += fondo;
  }
  const m = stoneMesh(mergeGeometries(geos, false), { name: 'isla-senda' });
  for (const g of geos) g.dispose();
  return m;
}

/**
 * Monta la isla entera.
 *
 * @param {object} opciones
 * @param {number} opciones.base   Altura de MUNDO de la cubierta: lo que se pisa.
 * @param {{x:number,z:number}} opciones.entrada  Dónde aterriza la escalinata,
 *   en coordenadas de la isla. No se adivina: lo sabe quien traza la escalinata,
 *   y sin él el arbolado planta un carballo en la boca de la escalera.
 * @param {number} opciones.seed
 */
export function createIslaFlotante({ base = 0, entrada = { x: 0, z: -11 }, seed = SEED + 7331 } = {}) {
  const isla = new THREE.Group();
  isla.name = 'isla-flotante';
  isla.position.y = base;

  const terreno = terrenoIsla(seed, entrada);
  isla.userData.terreno = terreno;

  isla.add(stoneMesh(cuerpoGeometry(terreno, seed), { name: 'isla-quilla' }));
  isla.add(tierraMesh(terreno));

  const cespedMat = cespedMaterial();
  const cesped = new THREE.Mesh(cespedGeometry(terreno), cespedMat);
  cesped.name = 'isla-cesped';
  cesped.receiveShadow = true;
  isla.add(cesped);

  isla.add(nube(seed));
  isla.add(espolones(terreno, ISLA_QUILLA, seed));
  isla.add(raices(terreno, ISLA_QUILLA, seed));
  // Ni sobre los peldaños ni bajo la cascada.
  const lejosDe = (th, eje) => Math.abs(Math.atan2(Math.sin(th - eje), Math.cos(th - eje)));
  isla.add(hiedra(terreno, seed, (th) => terreno.evitar.every((r) => lejosDe(th, r) > 0.14)));
  const drusas = cristales(terreno, ISLA_QUILLA, seed);
  isla.add(drusas);
  const sueltos = fragmentos(ISLA_QUILLA, ISLA_RADIO, seed, terreno, cespedMat);
  isla.add(sueltos);
  isla.add(piedras(terreno, seed));
  isla.add(cantos(terreno, seed));
  isla.add(arbolado(terreno, seed));
  isla.add(matorral(terreno, seed));
  isla.add(senda(terreno, seed));
  isla.add(jardin(terreno, FUENTE_RADIO, seed));
  isla.add(fuenteGrupo(terreno, seed));
  const cauce = acequia(terreno.cauce, seed);
  isla.add(cauce);
  const agua = aguaMesh();
  isla.add(agua);

  // La luz del manantial. De día no existe; de noche es lo único que se ve de
  // la isla desde el prado, y lo que dice que allí arriba hay algo.
  // Largo alcance a propósito: tiene que llegar a las copas y a la cara interna
  // de la cornisa. Con veintiséis metros sólo alumbraba el brocal, y desde el
  // prado —que es desde donde se mira— la isla se quedaba negra: el manantial
  // se veía sólo si ya habías subido, o sea justo cuando ya no hace falta que
  // te llame.
  const luz = new THREE.PointLight(PALETTE.arcane, 0, 46, 1.6);
  luz.position.set(0, 2.2, 0);
  luz.name = 'fuente-luz';
  isla.add(luz);

  isla.userData.nocturno = { agua, luz, nube: isla.getObjectByName('isla-nube'), cauce, drusas, sueltos };
  return isla;
}

/**
 * La cubierta de la isla, como una sola pasarela degenerada.
 *
 * Los dos extremos del tramo son el mismo punto, así que `_onSegment` mide
 * distancia al CENTRO y el corredor sale circular: un disco de radio
 * `ISLA_RADIO - margen`. Es el mismo truco con el que se resolvió el adarve de
 * la atalaya, y aquí hace dos trabajos de una vez.
 *
 * El primero es evidente: da suelo a veintiún metros de altura, donde el campo
 * de alturas no tiene nada que ofrecer.
 *
 * El segundo es que hace de PRETIL sin dibujar ninguno. Fuera del disco la
 * pasarela deja de contar y el suelo vuelve a ser el mar, que el paseo revierte
 * por su cuenta; así el borde de la isla no se puede cruzar y no ha habido que
 * levantar una tapia alrededor de una pradera que se quiere abierta.
 */
export function islaWalkways(centro, base, { margen = 1.4 } = {}) {
  return [
    {
      ax: centro.x,
      az: centro.z,
      bx: centro.x,
      bz: centro.z,
      floorA: base,
      floorB: base,
      halfWidth: ISLA_RADIO - margen,
    },
  ];
}

/**
 * Enciende el manantial al caer la noche.
 *
 * El mismo trato que las velas de la atalaya, y por la misma razón: una isla
 * que flota a veintiún metros y de noche se apaga entera deja de existir, y con
 * ella el final del camino. Lo que se enciende es el agua, no un foco: la
 * fuente es lo que la sección quiere decir, así que es lo que alumbra.
 *
 * @param {THREE.Group} isla
 * @param {number} noche  0 de día, 1 de noche.
 */
export function prenderFuente(isla, noche, dt = 0) {
  const n = isla?.userData?.nocturno;
  if (!n) return;
  const k = Math.min(1, Math.max(0, noche));
  const u = n.agua.material.uniforms;
  // El agua corre siempre: es lo único que se mueve ahí arriba, y una fuente
  // quieta es un charco.
  u.uTime.value += dt;
  u.uNoche.value = k;
  n.luz.intensity = k * 16;
  for (const m of n.cauce.userData.aguas) {
    m.material.uniforms.uTime.value += dt;
    m.material.uniforms.uNoche.value = k;
  }
  for (const s of n.cauce.userData.rocio) s.material.opacity = 0.2 * (1 - k * 0.7);
  n.drusas.material.emissiveIntensity = 0.05 + k * 0.85;
  mecer(n.sueltos, u.uTime.value, dt);
  if (n.nube) apagarNube(n.nube, k);
}

/** Los pedazos sueltos se mecen, cada uno a su compás. */
export function mecer(sueltos, tiempo, dt) {
  for (const p of sueltos.children) {
    const d = p.userData.deriva;
    p.position.y = d.y + Math.sin(tiempo * d.vel + d.fase) * d.amp;
    p.rotation.y += dt * d.vel * 0.08;
  }
}

/**
 * La nube también se apaga. Un cúmulo blanco a plena opacidad sobre un mar
 * nocturno se lee como un agujero en la pantalla.
 */
export function apagarNube(nube, k) {
  for (const mota of nube.children) {
    if (mota.userData.opacidadDia === undefined) mota.userData.opacidadDia = mota.material.opacity;
    mota.material.opacity = mota.userData.opacidadDia * (1 - k * 0.55);
  }
}

