/**
 * El puente y el templo: que se llegue andando y que se pueda entrar.
 *
 * Nada de esto se ve en una captura. El puente puede estar perfecto y no tener
 * suelo, la puerta puede estar abierta y taparla una caja invisible, y la
 * tarima puede verse a un metro de alto mientras se anda por el prado de abajo.
 *
 * El recorrido se hace con las mismas dos preguntas que hace el paseo —a qué
 * altura está el suelo y contra qué se choca—, a pasos de diez centímetros.
 *
 *   node tools/templo-check.mjs
 */

import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';

const URL = process.env.URL ?? 'http://127.0.0.1:5173/?instant';
const CHROME = [process.env.CHROME_PATH, '/usr/bin/chromium', '/usr/bin/google-chrome-stable']
  .filter(Boolean)
  .find((p) => existsSync(p));
if (!CHROME) {
  console.error('No encuentro Chromium. Define CHROME_PATH.');
  process.exit(1);
}

let fallos = 0;
const comprobar = (ok, texto, detalle = '') => {
  if (!ok) fallos++;
  console.log(`  ${ok ? '✓' : '✗'} ${texto}${detalle ? `  ${detalle}` : ''}`);
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--no-sandbox'],
  protocolTimeout: 600000,
});
const page = await browser.newPage();
await page.setViewport({ width: 640, height: 400 });
const errores = [];
page.on('pageerror', (e) => errores.push(e.message.slice(0, 200)));
await page.goto(URL, { waitUntil: 'load', timeout: 240000 });
await page.waitForFunction(
  () => { const el = document.querySelector('.loader__enter'); return el && !el.hidden; },
  { timeout: 240000 }
);

const m = await page.evaluate(async () => {
  const { world, rig, scene } = window.__portfolio;
  const M = await import('/src/models/IslaTemplo.js');
  // Las clases de `three`, sacadas de la escena: el navegador no resuelve el
  // nombre suelto, y otra copia de la librería no serviría.
  const V = scene.position.constructor;
  const sec = Object.values(world.shrines).find((s) => s.templo);
  const { templo, isla } = sec;
  templo.updateWorldMatrix(true, true);
  isla.updateWorldMatrix(true, true);
  const campo = world.field;
  const { ojos } = rig.walk;
  const o = { escalon: rig.walk.escalon };

  /** Anda una línea quebrada y cuenta tropiezos, empujones y cotas. */
  const andar = (puntos, grupo) => {
    const mundo = puntos.map(([x, z]) => new V(x, 0, z).applyMatrix4(grupo.matrixWorld));
    const base = grupo.matrixWorld.elements[13];
    let y = null;
    const r = { peorEscalon: 0, empujones: 0, donde: null, minimo: Infinity, maximo: -Infinity };
    for (let i = 0; i + 1 < mundo.length; i++) {
      const [a, b] = [mundo[i], mundo[i + 1]];
      const n = Math.ceil(a.distanceTo(b) / 0.1);
      for (let k = 0; k <= n; k++) {
        const p = a.clone().lerp(b, k / n);
        const suelo = campo.walkHeight(p.x, p.z, y ?? base);
        if (y !== null) r.peorEscalon = Math.max(r.peorEscalon, Math.abs(suelo - y));
        y = suelo;
        r.minimo = Math.min(r.minimo, suelo - base);
        r.maximo = Math.max(r.maximo, suelo - base);
        const pos = new V(p.x, suelo + ojos, p.z);
        if (rig.walk.colisionadores.resolver(pos, rig.walk.radio, ojos)) {
          r.empujones++;
          r.donde ??= [i, +(k / n).toFixed(2)];
        }
      }
    }
    r.final = +(y - base).toFixed(2);
    return r;
  };

  // De la escalinata al puente, rodeando la fuente; en locales de su isla.
  const T = isla.userData.terreno;
  const corro = [];
  for (let i = 0; i <= 12; i++) {
    const a = T.rumboEntrada + (i / 12) * Math.PI;
    corro.push([Math.cos(a) * 6.3, Math.sin(a) * 6.3]);
  }
  const lejos = T.rumboEntrada + Math.PI;
  o.fuente = andar([[T.ux * T.dist, T.uz * T.dist], ...corro, [Math.cos(lejos) * 13, Math.sin(lejos) * 13]], isla);

  const { plan, solidos, terreno } = templo.userData;
  o.puente = andar([[0, plan.z0 - 0.8], [0, plan.z1 + 0.6]], templo);
  o.puenteBorde = andar([[1, plan.z0 + 0.3], [1, plan.z1 - 0.3]], templo);
  o.templo = andar([[0, plan.z1 + 0.4], [0, 1.7], [0, 6.2]], templo);
  o.galeria = andar([[0, 0.9], [0, 2.31], [4.31, 2.31], [4.31, 9.09], [-4.31, 9.09], [-4.31, 2.31], [0, 2.31]], templo);
  o.muro = andar([[2.4, 2.31], [2.4, 4]], templo).empujones;

  // El tablero que se VE y el que se pisa, con un rayo de arriba abajo.
  // A mano y en locales: el triángulo más alto que tapa el punto en planta, sin
  // mirar por encima de la baranda.
  const pos = templo.getObjectByName('zen-templo').geometry.attributes.position.array;
  const cota = (x, z, techo) => {
    let alto = null;
    for (let i = 0; i < pos.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = pos.subarray(i, i + 9);
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(den) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const y = u * ay + v * by + (1 - u - v) * cy;
      if (y < techo && (alto === null || y > alto)) alto = y;
    }
    return alto;
  };
  const suelo0 = templo.matrixWorld.elements[13];
  let error = 0;
  let sinTabla = 0;
  let donde = null;
  for (let i = 1; i < 20; i++) {
    const z = plan.z0 + ((plan.z1 - plan.z0) * i) / 20 + 0.05;
    // Tres sondas: entre tabla y tabla hay una rendija, y por ella se ve la viga.
    const y = Math.max(...[-0.06, 0, 0.06].map((d) => cota(0.4, z + d, 2) ?? -Infinity));
    if (y === -Infinity) { sinTabla++; continue; }
    const p = new V(0.4, 0, z).applyMatrix4(templo.matrixWorld);
    const e = Math.abs(suelo0 + y - campo.walkHeight(p.x, p.z, suelo0 + y));
    if (e > error) { error = e; donde = [+z.toFixed(2), +y.toFixed(2)]; }
  }
  o.tablero = { error: +error.toFixed(3), sinTabla, donde };

  // Los apoyos del puente, dentro de los dos prados.
  o.apoyo = {
    fuente: +(T.borde(lejos) - (M.TEMPLO_LEJOS + plan.z0)).toFixed(2),
    templo: +(terreno.borde(-Math.PI / 2) + plan.z1).toFixed(2),
  };
  // Y nada plantado ni flotando en el paso.
  let enElPaso = 0;
  const inv = templo.matrixWorld.clone().invert();
  for (const grupo of [isla.getObjectByName('isla-fragmentos'), templo.getObjectByName('zen-fragmentos')]) {
    for (const f of grupo.children) {
      const p = f.getWorldPosition(new V()).applyMatrix4(inv);
      if (Math.abs(p.x) < 3 && p.z > plan.z0 && p.z < plan.z1) enElPaso++;
    }
  }
  const mat = scene.matrix.clone();
  isla.traverse((n) => {
    if (!n.isInstancedMesh) return;
    for (let i = 0; i < n.count; i++) {
      n.getMatrixAt(i, mat);
      const p = new V().setFromMatrixPosition(mat).applyMatrix4(n.matrixWorld).applyMatrix4(inv);
      if (Math.abs(p.x) < 1.3 && p.z > plan.z0 - 3) enElPaso++;
    }
  });
  o.enElPaso = enElPaso;

  // Las piezas, y que ninguna se llame como las de la otra isla.
  o.faltan = ['zen-templo', 'zen-papel', 'zen-grava', 'zen-bambudal', 'zen-cerezo-copa', 'zen-petalos', 'zen-agua', 'zen-luz', 'zen-pino-tronco']
    .filter((n) => !templo.getObjectByName(n));
  o.repetidas = 0;
  templo.traverse((n) => { if (n !== templo && n.name.startsWith('isla-')) o.repetidas++; });
  o.hierba = scene.getObjectByName('grass-templo')?.geometry.instanceCount ?? 0;
  o.cuerpos = [templo.userData.cuerpos.length, solidos.length];

  // La noche: se enciende y se apaga del todo.
  const luz = templo.getObjectByName('zen-luz');
  M.prenderTemplo(templo, 1);
  const noche = luz.intensity;
  M.prenderTemplo(templo, 0);
  o.luz = [luz.intensity, noche];
  return o;
});
await browser.close();

const pasa = (r) => r.peorEscalon <= m.escalon && r.empujones === 0;
const dice = (r) => `escalón peor ${r.peorEscalon.toFixed(2)} · empujones ${r.empujones}${r.donde ? ` en ${r.donde}` : ''}`;
console.log('\n  el templo\n');
comprobar(m.faltan.length === 0, 'Están todas las piezas', m.faltan.join(', '));
comprobar(m.repetidas === 0, 'Y ninguna se llama como las de la isla de la fuente');
comprobar(m.hierba > 1000, 'El jardín tiene hierba', `${m.hierba} briznas`);
comprobar(m.cuerpos[0] === m.cuerpos[1] && m.cuerpos[0] > 60, 'Muros, pilares y faroles tienen cuerpo', `${m.cuerpos[0]} cajas`);
comprobar(m.luz[0] === 0 && m.luz[1] > 5, 'La lumbre es cosa de la noche', m.luz.join(' → '));
console.log('\n  el camino\n');
comprobar(pasa(m.fuente), 'De la escalinata al puente, rodeando la fuente', dice(m.fuente));
comprobar(m.apoyo.fuente > 0.5 && m.apoyo.templo > 0.5, 'El puente apoya dentro de los dos prados', JSON.stringify(m.apoyo));
comprobar(pasa(m.puente) && Math.abs(m.puente.final) < 0.15, 'Se cruza de prado a prado', dice(m.puente));
comprobar(pasa(m.puenteBorde), 'Y también arrimado a la baranda', dice(m.puenteBorde));
comprobar(m.tablero.sinTabla === 0 && m.tablero.error < 0.12, 'Se pisa la tabla que se ve', JSON.stringify(m.tablero));
comprobar(m.enElPaso === 0, 'Ni plantas ni pedruscos en el paso', `${m.enElPaso}`);
comprobar(pasa(m.templo) && m.templo.final === 0.95, 'Se pasa el portal, se suben los peldaños y se entra', dice(m.templo));
comprobar(pasa(m.galeria) && m.galeria.final === 0.95, 'Se da la vuelta entera por la galería', dice(m.galeria));
comprobar(m.muro > 0, 'Pero el papel no se atraviesa');
comprobar(errores.length === 0, 'Sin errores de página', errores.join(' | '));
console.log(fallos ? `\n  ${fallos} fallos\n` : '\n  Todo en orden\n');
process.exit(fallos ? 1 : 0);
