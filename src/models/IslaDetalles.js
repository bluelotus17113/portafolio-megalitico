/**
 * Lo que cuelga, cae y flota alrededor de la isla.
 *
 * `IslaFlotante.js` hace el SITIO —la peña, el prado, la fuente— y aquí vive lo
 * que se le agarra: espolones, cristales, hiedra, la acequia con su cascada y
 * los pedazos que se soltaron. Va aparte porque nada de esto decide la forma de
 * la isla: todo le pregunta a `terreno` dónde está la superficie.
 *
 * `terreno` es lo que devuelve `terrenoIsla()`: `roca(th, y)` da el radio de la
 * peña y `altura(x, z)` la cota del prado. Con una sola fuente para las dos,
 * una raíz no puede quedarse flotando a un palmo de la roca que dice agarrar.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBoulder, createSlab, createStone, stoneMesh } from './StoneFactory.js';
import { barkMaterial } from './Tree.js';
import { applyToonShading, TOON_PRESETS } from '../vfx/toon.js';
import { radialSprite } from '../utils/textures.js';
import { makeRandom, SimplexNoise } from '../utils/noise.js';
import { PALETTE, SEED } from '../config.js';

const ARRIBA = new THREE.Vector3(0, 1, 0);

/** Une y suelta las piezas sueltas: ninguna vuelve a hacer falta. */
function fundir(geos) {
  const g = mergeGeometries(geos, false);
  for (const p of geos) p.dispose();
  return g;
}

/**
 * Espolones: agujas de roca que cuelgan de la quilla.
 *
 * Con una sola punta la peña es un cono invertido por muchos estratos que
 * lleve. Lo que rompe la silueta es que haya VARIAS puntas a distinta altura.
 */
export function espolones(terreno, quilla, seed) {
  const random = makeRandom(seed + 611);
  const ruido = new SimplexNoise(seed + 612);
  const geos = [];
  const CUANTOS = 17;
  const LADOS = 9;
  const FILAS = 8;
  for (let i = 0; i < CUANTOS; i++) {
    const th = (i / CUANTOS) * Math.PI * 2 + (random() - 0.5) * 0.3;
    const y0 = -quilla * (0.16 + random() * 0.46);
    const grueso = 0.8 + random() * 1.15;
    const largo = grueso * (2.6 + random() * 2.2);
    // Metido en la roca más de medio cuerpo: tiene que nacer de ella.
    const r0 = Math.max(0, terreno.roca(th, y0) - grueso * 0.75);
    const pos = [];
    const idx = [];
    for (let f = 0; f <= FILAS; f++) {
      const t = f / FILAS;
      // Escalonado como la peña, no un cono liso.
      const k = (1 - t) ** 0.8 * (1 + (f % 2 ? 0.1 : -0.06));
      for (let s = 0; s < LADOS; s++) {
        const a = (s / LADOS) * Math.PI * 2;
        const n = ruido.noise3(Math.cos(a) * 1.3 + i * 7, t * 2.4, Math.sin(a) * 1.3);
        const r = grueso * Math.max(0.02, k) * (1 + n * 0.32);
        // La punta cede hacia el eje de la isla.
        const eje = r0 * (1 - t * 0.12);
        pos.push(
          Math.cos(th) * eje + Math.cos(a) * r,
          y0 + 1.2 - t * (largo + 1.2),
          Math.sin(th) * eje + Math.sin(a) * r
        );
      }
    }
    for (let f = 0; f < FILAS; f++) {
      for (let s = 0; s < LADOS; s++) {
        const j = (s + 1) % LADOS;
        const a = f * LADOS + s;
        const b = f * LADOS + j;
        idx.push(a, b, a + LADOS, b, b + LADOS, a + LADOS);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    geos.push(g);
  }
  return stoneMesh(fundir(geos), { name: 'isla-espolones' });
}

/** Tubo que ADELGAZA hacia la punta. `TubeGeometry` sólo sabe de grosor fijo. */
export function tuboAfilado(curva, tramos, grueso, lados, punta = 0.15) {
  const g = new THREE.TubeGeometry(curva, tramos, grueso, lados, false);
  const pos = g.attributes.position;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let f = 0; f <= tramos; f++) {
    curva.getPointAt(f / tramos, c);
    const k = 1 + (punta - 1) * (f / tramos);
    for (let l = 0; l <= lados; l++) {
      const i = f * (lados + 1) + l;
      v.fromBufferAttribute(pos, i).sub(c).multiplyScalar(k).add(c);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
  }
  return g;
}

/**
 * Las raíces que se agarran a la peña.
 *
 * Una peña con el corte limpio parece serrada, y una de la que cuelgan raíces
 * parece ARRANCADA. Siguen `terreno.roca`, la superficie de verdad: con el
 * perfil nominal se quedaban a un metro de la piedra y parecían alambres.
 * Cada una se abre en dos ramales, que es lo que separa una raíz de un cable.
 */
export function raices(terreno, quilla, seed) {
  const random = makeRandom(seed + 909);
  const geos = [];
  const CUANTAS = 24;
  const trazar = (th, desde, largo, grueso, deriva) => {
    const puntos = [];
    const TRAMOS = 9;
    for (let t = 0; t <= TRAMOS; t++) {
      const u = t / TRAMOS;
      const y = desde - largo * u;
      const giro = th + deriva * u + Math.sin(u * 5 + th * 9) * 0.035;
      const r = terreno.roca(giro, y) + grueso * 0.35;
      puntos.push(new THREE.Vector3(Math.cos(giro) * r, y, Math.sin(giro) * r));
    }
    // La punta se despega: es lo único que cuelga libre.
    const ult = puntos[puntos.length - 1];
    puntos.push(new THREE.Vector3(ult.x * 0.97, ult.y - 0.7 - random() * 1.3, ult.z * 0.97));
    geos.push(tuboAfilado(new THREE.CatmullRomCurve3(puntos), 26, grueso, 5));
  };
  for (let i = 0; i < CUANTAS; i++) {
    const th = (i / CUANTAS) * Math.PI * 2 + random() * 0.22;
    const largo = quilla * (0.14 + random() * 0.3);
    const grueso = 0.13 + random() * 0.15;
    trazar(th, -0.45, largo, grueso, (random() - 0.5) * 0.16);
    for (const lado of [-1, 1]) {
      trazar(
        th,
        -0.45 - largo * (0.12 + random() * 0.2),
        largo * (0.4 + random() * 0.3),
        grueso * 0.55,
        lado * (0.1 + random() * 0.14)
      );
    }
  }
  const m = new THREE.Mesh(fundir(geos), barkMaterial());
  m.name = 'isla-raices';
  return m;
}

/**
 * Hiedra que se descuelga del canto.
 *
 * Es lo que cose el prado con la peña: sin nada que cruce esa línea, son dos
 * piezas puestas una encima de otra.
 */
export function hiedra(terreno, seed, libre) {
  const random = makeRandom(seed + 4242);
  const tallos = [];
  const pos = [];
  const col = [];
  const verdes = [0x2f7a3a, 0x4f9a38, 0x73bd42].map((h) => new THREE.Color(h));
  const v = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  // Hoja doblada por el nervio: cuatro triángulos, con canto claro y canto oscuro.
  const HOJA = [
    [0, 0, 0], [-0.5, -0.45, 0.16], [0, -0.5, 0],
    [0, 0, 0], [0, -0.5, 0], [0.5, -0.45, 0.16],
    [-0.5, -0.45, 0.16], [0, -1, 0.05], [0, -0.5, 0],
    [0, -0.5, 0], [0, -1, 0.05], [0.5, -0.45, 0.16],
  ];
  const MATAS = 30;
  for (let i = 0; i < MATAS; i++) {
    const th0 = (i / MATAS) * Math.PI * 2 + (random() - 0.5) * 0.12;
    if (!libre(th0)) continue;
    const hebras = 2 + Math.floor(random() * 3);
    for (let h = 0; h < hebras; h++) {
      const th = th0 + (random() - 0.5) * 0.14;
      const largo = 1.6 + random() * 4.2;
      const puntos = [];
      for (let t = 0; t <= 6; t++) {
        const u = t / 6;
        const y = 0.06 - largo * u;
        const r = Math.max(terreno.roca(th, y), terreno.borde(th) * 1.01) + 0.14 + Math.sin(u * 7 + i) * 0.05;
        const giro = th + Math.sin(u * 4 + h) * 0.012;
        puntos.push(new THREE.Vector3(Math.cos(giro) * r, y, Math.sin(giro) * r));
      }
      const curva = new THREE.CatmullRomCurve3(puntos);
      tallos.push(tuboAfilado(curva, 12, 0.035, 3, 0.4));
      const hojas = Math.round(largo * 11);
      for (let n = 0; n < hojas; n++) {
        const u = (n + random()) / hojas;
        curva.getPointAt(Math.min(1, u), v);
        const tam = (0.32 - u * 0.14) * (0.75 + random() * 0.5);
        e.set((random() - 0.5) * 0.9, Math.PI / 2 - th + (random() - 0.5) * 1.6, (random() - 0.5) * 1.5, 'YXZ');
        q.setFromEuler(e);
        const c = verdes[Math.floor(random() * verdes.length)];
        for (const p of HOJA) {
          const w = new THREE.Vector3(p[0], p[1], p[2]).multiplyScalar(tam).applyQuaternion(q).add(v);
          pos.push(w.x, w.y, w.z);
          col.push(c.r, c.g, c.b);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  applyToonShading(mat, { ...TOON_PRESETS.terrain, key: 'isla-hiedra', estacion: 'hierba' });
  const grupo = new THREE.Group();
  grupo.name = 'isla-hiedra';
  const hojas = new THREE.Mesh(g, mat);
  grupo.add(hojas, new THREE.Mesh(fundir(tallos), barkMaterial()));
  return grupo;
}

/**
 * Vetas de cristal arcano en la quilla.
 *
 * Contestan a la pregunta que deja la peña: qué la sostiene. Es la misma luz de
 * las líneas ley, así que no añade un color nuevo al mundo; de día apenas se
 * ven y de noche son lo que se distingue desde el prado de abajo.
 */
export function cristales(terreno, quilla, seed) {
  const random = makeRandom(seed + 515);
  const geos = [];
  const fuera = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const raiz = new THREE.Color(0x0d4a5c);
  const cima = new THREE.Color(0xb8fff4);
  const tinte = new THREE.Color();
  const DRUSAS = 9;
  for (let i = 0; i < DRUSAS; i++) {
    const th = (i / DRUSAS) * Math.PI * 2 + (random() - 0.5) * 0.5;
    const y = -quilla * (0.2 + random() * 0.45);
    fuera.set(Math.cos(th), 0, Math.sin(th));
    const n = 9 + Math.floor(random() * 5);
    for (let c = 0; c < n; c++) {
      const r = (c === 0 ? 0.2 : 0.08) + random() * 0.1;
      const largo = (c === 0 ? 2.3 : 0.7 + random() * 1.2) * (0.8 + random() * 0.4);
      const cuerpo = new THREE.CylinderGeometry(r * 0.86, r, largo, 6, 1).translate(0, largo / 2, 0);
      const punta = new THREE.ConeGeometry(r * 0.86, r * 2.1, 6, 1).translate(0, largo + r * 1.05, 0);
      dir.copy(fuera);
      // Todos salen casi del mismo punto y se abren en abanico: con la base
      // repartida y rumbos sueltos parecía grifería, no una drusa.
      const abre = c === 0 ? 0.2 : 1.5;
      dir.x += (random() - 0.5) * abre;
      dir.z += (random() - 0.5) * abre;
      dir.y += -0.45 + (random() - 0.5) * abre;
      q.setFromUnitVectors(ARRIBA, dir.normalize());
      const th2 = th + (random() - 0.5) * 0.05;
      const y2 = y + (random() - 0.5) * 0.6;
      const rr = terreno.roca(th2, y2) - 0.35;
      m.compose(
        new THREE.Vector3(Math.cos(th2) * rr, y2, Math.sin(th2) * rr),
        q,
        new THREE.Vector3(1, 1, 1)
      );
      // Color por CARA, no por luz: raíz oscura, punta clara y cada cara del
      // prisma en su tono. Con el sombreado por bandas solo, seis caras caían
      // en dos bandas y la drusa se leía como una mancha.
      for (const trozo of [cuerpo.toNonIndexed(), punta.toNonIndexed()]) {
        const p = trozo.attributes.position;
        const col = [];
        const alto = largo + r * 2.1;
        for (let v = 0; v < p.count; v += 3) {
          const ax = (p.getX(v) + p.getX(v + 1) + p.getX(v + 2)) / 3;
          const az = (p.getZ(v) + p.getZ(v + 1) + p.getZ(v + 2)) / 3;
          const cara = 0.72 + 0.42 * Math.abs(Math.sin(Math.atan2(az, ax) * 1.5 + c));
          for (let q2 = 0; q2 < 3; q2++) {
            const t = p.getY(v + q2) / alto;
            tinte.copy(raiz).lerp(cima, t * t).multiplyScalar(cara);
            col.push(tinte.r, tinte.g, tinte.b);
          }
        }
        trozo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geos.push(trozo.applyMatrix4(m));
      }
    }
  }
  // Reciben luz, a diferencia del resto de lo arcano. Con `arcaneMaterial`
  // —que no la recibe— las seis caras del prisma salían del mismo tono y el
  // cristal se leía como un recorte de papel. La brasa va en el emisivo.
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: PALETTE.arcane,
    emissiveIntensity: 0.05,
    roughness: 0.25,
    flatShading: true,
  });
  applyToonShading(mat, { ...TOON_PRESETS.stone, rim: 0.5, key: 'isla-cristal' });
  const malla = new THREE.Mesh(fundir(geos), mat);
  malla.name = 'isla-cristales';
  return malla;
}

/**
 * Pedazos de la misma peña que se soltaron y no se han ido.
 *
 * Dicen que la isla flota mejor que la propia isla: algo quieto en el aire
 * puede ser un error, algo que se mece no. Los mece `prenderFuente`.
 */
export function fragmentos(quilla, radio, seed, terreno, cespedMat) {
  const random = makeRandom(seed + 818);
  const g = new THREE.Group();
  g.name = 'isla-fragmentos';
  const CUANTOS = 11;
  for (let i = 0; i < CUANTOS; i++) {
    let th = terreno.rumboEntrada + ((i + 0.5) / CUANTOS) * Math.PI * 2;
    // Ni en la cascada ni sobre un paso: se aparta al lado en el que ya estaba.
    for (const eje of terreno.evitar) {
      const d = Math.atan2(Math.sin(th - eje), Math.cos(th - eje));
      if (Math.abs(d) < 0.45) th += (d < 0 ? -0.45 : 0.45) - d;
    }
    const tam = 0.45 + random() ** 1.6 * 1.7;
    const y = -quilla * (0.1 + random() * 0.72);
    const r = radio * (1.22 - (-y / quilla) * 0.55) + random() * 4;
    const pieza = new THREE.Group();
    const geo = createBoulder({ radius: tam, seed: SEED + 7100 + i, detail: 3 });
    geo.center();
    // Panza afilada hacia abajo: en miniatura, la misma silueta que la isla.
    // La cota se recorre con UNA curva: con un tramo por mitad, los vértices de
    // cada lado del corte se separaban y la panza se deshacía en migas.
    const pos = geo.attributes.position;
    geo.computeBoundingBox();
    const { min, max } = geo.boundingBox;
    const techo = tam * 0.35;
    for (let k = 0; k < pos.count; k++) {
      const t = (pos.getY(k) - min.y) / (max.y - min.y);
      const x = pos.getX(k);
      const z = pos.getZ(k);
      // La suela del canto es plana: se le saca una punta donde está el eje.
      const eje = 1 - Math.min(1, Math.hypot(x, z) / tam);
      const f = 0.42 + 0.66 * Math.sqrt(t);
      pos.setXYZ(k, x * f, techo - (1 - t) ** 1.2 * tam * 1.5 - eje * (1 - t) * tam * 1.1, z * f);
    }
    geo.computeVertexNormals();
    pieza.add(stoneMesh(geo));
    if (tam > 0.85) {
      // La tapa es la propia piedra, un pelo más ancha: cae por donde cae ella.
      const tapa = geo.clone();
      const pt = tapa.attributes.position;
      for (let k = 0; k < pt.count; k++) {
        const y0 = pt.getY(k);
        pt.setXYZ(k, pt.getX(k) * 1.05, y0 > -tam * 0.12 ? y0 * 1.05 + 0.07 : y0 - tam * 0.05 + (y0 + tam * 0.12) * -0.6, pt.getZ(k) * 1.05);
      }
      const ix = [];
      const orig = tapa.index;
      for (let k = 0; k < orig.count; k += 3) {
        const tri = [orig.getX(k), orig.getX(k + 1), orig.getX(k + 2)];
        if (tri.every((v) => geo.attributes.position.getY(v) > -tam * 0.2)) ix.push(...tri);
      }
      tapa.setIndex(ix);
      tapa.computeVertexNormals();
      tapa.setAttribute('color', new THREE.Float32BufferAttribute(new Array(pt.count * 3).fill(1), 3));
      const uv = [];
      for (let k = 0; k < pt.count; k++) uv.push(pt.getX(k) / 700, pt.getZ(k) / 700);
      tapa.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      pieza.add(new THREE.Mesh(tapa, cespedMat));
    }
    pieza.position.set(Math.cos(th) * r, y, Math.sin(th) * r);
    pieza.rotation.y = random() * Math.PI * 2;
    pieza.userData.deriva = { y, fase: random() * Math.PI * 2, vel: 0.25 + random() * 0.3, amp: 0.25 + random() * 0.4 };
    g.add(pieza);
  }
  return g;
}

/* ── El agua que se va ─────────────────────────────────────────────────── */

const CORRIENTE_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
  }
`;

// `uv.y` va en METROS recorridos, así el dibujo no se estira donde la cinta es
// más larga; `uCaida` separa la acequia (0) de la cascada (1).
const CORRIENTE_FRAGMENT = `
  uniform float uTime;
  uniform float uNoche;
  uniform float uCaida;
  uniform float uLargo;
  uniform vec3 uHondo;
  uniform vec3 uSomero;
  uniform vec3 uEspuma;
  uniform vec3 uBrillo;
  varying vec2 vUv;

  float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float ruido( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ),
                mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
  }

  void main() {
    float lado = abs( vUv.x - 0.5 ) * 2.0;
    float t = clamp( vUv.y / uLargo, 0.0, 1.0 );
    float vel = mix( 1.1, 5.5, uCaida );
    // Hebras: ruido muy estirado a lo largo de la corriente.
    vec2 p = vec2( vUv.x * mix( 5.0, 9.0, uCaida ), ( vUv.y - uTime * vel ) * mix( 1.1, 0.42, uCaida ) );
    float h = ruido( p ) * 0.6 + ruido( p * vec2( 2.3, 1.9 ) + 7.0 ) * 0.4;

    vec3 color = mix( uHondo, uSomero, smoothstep( 0.2, 0.6, h ) );
    // Recorte duro, como la espuma del mar: aquí el agua está pintada.
    float espuma = smoothstep( 0.60, 0.66, h - ( 1.0 - uCaida ) * 0.10 + lado * 0.10 + uCaida * ( 0.03 + t * 0.18 ) );
    color = mix( color, uEspuma, espuma * mix( 0.6, 0.9, uCaida ) );
    color *= mix( 1.0, 0.42, uNoche );
    color += uBrillo * uNoche * ( 0.10 + espuma * 0.30 );

    // La cascada no llega a ninguna parte: se deshace en hebras antes.
    float deshecha = 1.0 - smoothstep( 0.35, 1.0, t + ( 0.5 - h ) * 0.7 );
    float canto = 1.0 - smoothstep( 0.72, 1.0, lado + ( 0.5 - h ) * 0.5 );
    float alfa = mix( 0.86, 0.9 * deshecha * canto, uCaida );
    if ( alfa < 0.01 ) discard;
    gl_FragColor = vec4( color, alfa );
    #include <colorspace_fragment>
  }
`;

/** Cinta a lo largo de una línea, con un ancho por punto. */
function cinta(puntos, anchos) {
  const COLS = 4;
  const pos = [];
  const uv = [];
  const idx = [];
  let largo = 0;
  puntos.forEach((p, i) => {
    if (i) largo += p.distanceTo(puntos[i - 1]);
    const a = puntos[Math.max(0, i - 1)];
    const b = puntos[Math.min(puntos.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = -(b.z - a.z) / l;
    const nz = (b.x - a.x) / l;
    for (let c = 0; c <= COLS; c++) {
      const s = (c / COLS - 0.5) * anchos[i];
      pos.push(p.x + nx * s, p.y, p.z + nz * s);
      uv.push(c / COLS, largo);
    }
  });
  for (let i = 0; i + 1 < puntos.length; i++) {
    for (let c = 0; c < COLS; c++) {
      const a = i * (COLS + 1) + c;
      const b = a + COLS + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return { geometria: g, largo };
}

/**
 * La acequia que saca el agua de la fuente y la cascada en que termina.
 *
 * Una fuente que mana sin desagüe es un cuenco. Que el agua se vaya —cruce el
 * prado, llegue al canto y caiga— es lo que cierra lo que la sección cuenta: la
 * experiencia no se guarda, sigue corriendo.
 *
 * @param {{puntos: THREE.Vector3[]}} cauce  El eje, con su cota de agua en `y`.
 */
export function acequia(cauce, seed) {
  const random = makeRandom(seed + 6060);
  const g = new THREE.Group();
  g.name = 'isla-acequia';
  const P = cauce.puntos;

  const agua = (geo, caida) => {
    const m = new THREE.Mesh(
      geo.geometria,
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uNoche: { value: 0 },
          uCaida: { value: caida },
          uLargo: { value: geo.largo },
          uHondo: { value: new THREE.Color(PALETTE.oceanDeep).lerp(new THREE.Color(PALETTE.oceanShallow), 0.72) },
          uSomero: { value: new THREE.Color(PALETTE.oceanShallow).lerp(new THREE.Color(PALETTE.foam), 0.3) },
          uEspuma: { value: new THREE.Color(PALETTE.foam) },
          uBrillo: { value: new THREE.Color(PALETTE.arcane) },
        },
        vertexShader: CORRIENTE_VERTEX,
        fragmentShader: CORRIENTE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    m.renderOrder = 2;
    return m;
  };

  const corriente = agua(cinta(P, P.map(() => 0.95)), 0);
  corriente.name = 'isla-corriente';

  // La caída: una parábola que sale con la velocidad del agua y se ensancha.
  const fin = P[P.length - 1];
  const antes = P[P.length - 3];
  const l = Math.hypot(fin.x - antes.x, fin.z - antes.z);
  const dx = (fin.x - antes.x) / l;
  const dz = (fin.z - antes.z) / l;
  const caida = [];
  const anchos = [];
  const ALTO = 27;
  for (let i = 0; i <= 26; i++) {
    const u = i / 26;
    const y = ALTO * u * u;
    const x = Math.sqrt(y) * 0.85;
    caida.push(new THREE.Vector3(fin.x + dx * x, fin.y - y, fin.z + dz * x));
    anchos.push(0.95 + u * 2.1);
  }
  const cascada = agua(cinta(caida, anchos), 1);
  cascada.name = 'isla-cascada';
  g.add(corriente, cascada);

  // Rocío donde la cascada se deshace.
  const textura = radialSprite({ size: 128, falloff: 2.1 });
  const rocio = [];
  for (let i = 0; i < 9; i++) {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: textura, color: PALETTE.cloudLight, transparent: true, opacity: 0.2, depthWrite: false })
    );
    const p = caida[17 + i];
    s.position.set(p.x + (random() - 0.5) * 2, p.y, p.z + (random() - 0.5) * 2);
    s.scale.setScalar(2.4 + i * 0.45);
    rocio.push(s);
    g.add(s);
  }

  // Los quijeros: piedra a los dos lados, y la losa que asoma al vacío.
  const geos = [];
  let recorrido = 0;
  for (let i = 1; i < P.length; i++) {
    recorrido += P[i].distanceTo(P[i - 1]);
    if (recorrido < 0.78) continue;
    recorrido = 0;
    const tx = P[i].x - P[i - 1].x;
    const tz = P[i].z - P[i - 1].z;
    const lt = Math.hypot(tx, tz) || 1;
    for (const lado of [-1, 1]) {
      const piedra = createStone({
        width: 0.34 + random() * 0.14,
        height: 0.42 + random() * 0.14,
        depth: 0.68 + random() * 0.14,
        seed: SEED + 7300 + i * 2 + lado,
        detail: 4,
        erosion: 0.1,
      });
      piedra.rotateY(Math.atan2(tx, tz) + (random() - 0.5) * 0.2);
      const o = lado * (0.62 + random() * 0.06);
      piedra.translate(P[i].x - (tz / lt) * o, P[i].y - 0.27, P[i].z + (tx / lt) * o);
      geos.push(piedra);
    }
  }
  const vertedero = createSlab({ width: 1.7, height: 0.4, depth: 2.6, seed: SEED + 7390, erosion: 0.08 });
  vertedero.rotateY(Math.atan2(dx, dz));
  vertedero.translate(fin.x - dx * 1.1, fin.y - 0.5, fin.z - dz * 1.1);
  geos.push(vertedero);
  g.add(stoneMesh(fundir(geos), { name: 'isla-quijeros' }));

  g.userData.aguas = [corriente, cascada];
  g.userData.rocio = rocio;
  return g;
}

/**
 * Lo menudo: flores, setas, nenúfares, bancos y piedras metidas en la tierra.
 *
 * Es la escala que faltaba entre la brizna y el menhir. A pie se mira a dos
 * metros, y a esa distancia un prado sin nada del tamaño de una mano está vacío.
 */
export function jardin(terreno, radioFuente, seed) {
  const random = makeRandom(seed + 9090);
  const g = new THREE.Group();
  g.name = 'isla-jardin';
  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const tri = (a, b, d, color) => {
    for (const p of [a, b, d]) {
      pos.push(p[0], p[1], p[2]);
      col.push(color.r, color.g, color.b);
    }
  };
  const verde = new THREE.Color(0x3f8a49);
  const PETALOS = [0xf4f1e8, 0xf0b93f, 0xe86fae, 0x8f7fe0].map((h) => new THREE.Color(h));
  const boton = new THREE.Color(0xf2c14e);

  /** Flor de cinco pétalos sobre su tallo. */
  const flor = (x, y, z, alto, tam, color) => {
    const ix = x + (random() - 0.5) * 0.12;
    const iz = z + (random() - 0.5) * 0.12;
    tri([x - 0.012, y, z], [x + 0.012, y, z], [ix, y + alto, iz], verde);
    tri([x, y, z - 0.012], [x, y, z + 0.012], [ix, y + alto, iz], verde);
    const fase = random() * 6;
    const h = y + alto;
    for (let p = 0; p < 5; p++) {
      const a = fase + (p / 5) * Math.PI * 2;
      const q = (k, da, dy) => [ix + Math.cos(a + da) * tam * k, h + dy * tam, iz + Math.sin(a + da) * tam * k];
      c.copy(color).multiplyScalar(0.86 + random() * 0.2);
      tri([ix, h, iz], q(0.8, 0.42, 0.22), q(0.8, -0.42, 0.22), c);
      tri(q(0.8, -0.42, 0.22), q(0.8, 0.42, 0.22), q(1.12, 0, 0.12), c);
    }
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      const b = ((p + 1) / 5) * Math.PI * 2;
      tri([ix, h + tam * 0.3, iz], [ix + Math.cos(b) * tam * 0.26, h + tam * 0.1, iz + Math.sin(b) * tam * 0.26], [ix + Math.cos(a) * tam * 0.26, h + tam * 0.1, iz + Math.sin(a) * tam * 0.26], boton);
    }
  };
  // En corros de un solo color, que es como salen en el campo.
  for (let m = 0, hechos = 0; m < 80 && hechos < 24; m++) {
    const th = random() * Math.PI * 2;
    const r = terreno.borde(th) * (0.42 + random() * 0.5);
    const cx = Math.cos(th) * r;
    const cz = Math.sin(th) * r;
    if (!terreno.libre(cx, cz, 0.5)) continue;
    hechos++;
    const color = PETALOS[Math.floor(random() * PETALOS.length)];
    for (let n = 0; n < 9; n++) {
      const x = cx + (random() - 0.5) * 1.5;
      const z = cz + (random() - 0.5) * 1.5;
      if (!terreno.libre(x, z, 0.1)) continue;
      flor(x, terreno.altura(x, z) - 0.03, z, 0.26 + random() * 0.24, 0.085 + random() * 0.05, color);
    }
  }

  // Nenúfares: hoja redonda con su muesca, y flor en dos.
  const hoja = new THREE.Color(0x3c8f4a);
  [[0.5, 2.05, 0.36], [0.95, 2.3, 0.25], [2.6, 2.15, 0.33], [3.6, 1.95, 0.27], [3.95, 2.3, 0.21], [5.3, 2.2, 0.36]].forEach(([a, r, tam], i) => {
    const th = terreno.cauce.rumbo + 0.5 + a * 0.85;
    const x = Math.cos(th) * r;
    const z = Math.sin(th) * r;
    const y = 0.295;
    for (let s = 0; s < 14; s++) {
      const a0 = a * 3 + 0.25 + (s / 14) * (Math.PI * 2 - 0.5);
      const a1 = a * 3 + 0.25 + ((s + 1) / 14) * (Math.PI * 2 - 0.5);
      c.copy(hoja).multiplyScalar(s % 2 ? 0.9 : 1.1);
      tri([x, y, z], [x + Math.cos(a1) * tam, y + 0.02, z + Math.sin(a1) * tam], [x + Math.cos(a0) * tam, y + 0.02, z + Math.sin(a0) * tam], c);
    }
    if (i % 2 === 0) for (let k = 0; k < 2; k++) flor(x, y, z, 0.05 + k * 0.03, 0.15 - k * 0.04, PETALOS[k ? 0 : 2]);
  });

  // Setas en medio corro, al pie de lo que da sombra.
  const pie = new THREE.Color(0xe9dfc8);
  const sombrero = new THREE.Color(0xc0503a);
  for (let m = 0, hechos = 0; m < 60 && hechos < 5; m++) {
    const th = random() * Math.PI * 2;
    const r = terreno.borde(th) * (0.55 + random() * 0.3);
    const cx = Math.cos(th) * r;
    const cz = Math.sin(th) * r;
    if (!terreno.libre(cx, cz, 1.0)) continue;
    hechos++;
    for (let n = 0; n < 7; n++) {
      const a = th + n * 0.5;
      const x = cx + Math.cos(a) * 0.55;
      const z = cz + Math.sin(a) * 0.55;
      const y = terreno.altura(x, z) - 0.02;
      const tam = 0.07 + random() * 0.08;
      const h = tam * 2.1;
      for (let s = 0; s < 7; s++) {
        const p = (k, rr, yy) => [x + Math.cos((k / 7) * Math.PI * 2) * rr, y + yy, z + Math.sin((k / 7) * Math.PI * 2) * rr];
        tri(p(s, tam * 0.32, 0), p(s, tam * 0.24, h), p(s + 1, tam * 0.32, 0), pie);
        tri(p(s + 1, tam * 0.32, 0), p(s, tam * 0.24, h), p(s + 1, tam * 0.24, h), pie);
        tri(p(s, tam, h * 0.9), p(s, tam * 0.62, h * 1.32), p(s + 1, tam, h * 0.9), sombrero);
        tri(p(s + 1, tam, h * 0.9), p(s, tam * 0.62, h * 1.32), p(s + 1, tam * 0.62, h * 1.32), sombrero);
        tri(p(s, tam * 0.62, h * 1.32), [x, y + h * 1.5, z], p(s + 1, tam * 0.62, h * 1.32), sombrero);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  applyToonShading(mat, { ...TOON_PRESETS.terrain, key: 'isla-jardin' });
  const menudo = new THREE.Mesh(geo, mat);
  menudo.name = 'isla-flores';
  menudo.receiveShadow = true;
  g.add(menudo);

  // Dos bancos de piedra mirando al agua.
  const piedras = [];
  for (const giro of [1.05, -1.0]) {
    const th = terreno.rumboEntrada + Math.PI + giro;
    const r = radioFuente + 3.35;
    const x = Math.cos(th) * r;
    const z = Math.sin(th) * r;
    const y = terreno.altura(x, z);
    const poner = (geoB, lado, alto) => {
      geoB.translate(lado, 0, 0);
      geoB.rotateY(Math.PI / 2 - th);
      geoB.translate(x, y + alto, z);
      piedras.push(geoB);
    };
    poner(createSlab({ width: 2.3, height: 0.24, depth: 0.72, seed: SEED + 7500 + Math.round(giro * 9), detail: 4, erosion: 0.06 }), 0, 0.42);
    for (const lado of [-0.78, 0.78]) {
      poner(createStone({ width: 0.36, height: 0.62, depth: 0.56, seed: SEED + 7510 + Math.round(lado * 9), detail: 4, erosion: 0.08 }), lado, -0.14);
    }
  }
  // Y las piedras que asoman en el corte de tierra. En malla aparte: los cantos
  // no llevan UV y las losas sí, y así no se pueden fundir.
  const engastes = [];
  for (let i = 0; i < 46; i++) {
    const th = random() * Math.PI * 2;
    const tam = 0.12 + random() ** 2 * 0.34;
    const canto = createBoulder({ radius: tam, seed: SEED + 7600 + i, detail: 1 });
    const y = -0.35 - random() * 0.75;
    const r = Math.max(terreno.roca(th, y), terreno.borde(th)) + 0.02;
    canto.rotateY(random() * 6);
    canto.translate(Math.cos(th) * r, y - tam * 0.6, Math.sin(th) * r);
    engastes.push(canto);
  }
  g.add(stoneMesh(fundir(piedras), { name: 'isla-bancos' }));
  g.add(stoneMesh(fundir(engastes), { name: 'isla-engastes', dark: true }));
  return g;
}
