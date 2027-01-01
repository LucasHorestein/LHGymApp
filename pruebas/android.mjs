// Prueba la app instalada en un emulador contra el servidor real (ver .github/workflows/apk.yml).
// Maneja la app por las herramientas de desarrollo del WebView (solo en el APK debug).
import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const APK = process.argv[2], APP = 'io.github.lucashorestein.lhgym';
const raiz = path.join(import.meta.dirname, '..'), fotos = path.join(raiz, 'capturas');
fs.mkdirSync(fotos, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e8 });
const esperar = ms => new Promise(r => setTimeout(r, ms));
const foto = n => fs.writeFileSync(path.join(fotos, n + '.png'), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
async function hasta(que, f, seg = 30) {
    const fin = Date.now() + seg * 1000; let err;
    while (Date.now() < fin) { try { const r = await f(); if (r) return r; } catch (e) { err = e; } await esperar(400); }
    foto('error'); throw new Error(`No pasó: ${que}. ${err || ''}`);
}

const base = 'http://127.0.0.1:8090';
const srv = spawn(process.execPath, [path.join(raiz, 'compu/servidor.mjs')], { env: { ...process.env, LHGYM_DATOS: fs.mkdtempSync(path.join(os.tmpdir(), 'lh-')) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(r => srv.stdout.once('data', r));
const local = async (ruta, method = 'GET', b) => (await fetch(`${base}/local/${ruta}`, { method, headers: { origin: base }, body: b && JSON.stringify(b) })).json();

async function conectar() {
    const pid = await hasta('la app abre', () => adb('shell', 'pidof', APP).trim());
    await hasta('el WebView responde', () => adb('shell', 'cat', '/proc/net/unix').includes('webview_devtools_remote_' + pid));
    adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
    const pag = await hasta('hay una página', async () => (await (await fetch('http://127.0.0.1:9222/json')).json()).find(p => p.type === 'page' && p.url.startsWith('https://localhost')));
    const ws = new WebSocket(pag.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let id = 0; const esp = new Map();
    ws.onmessage = m => { const d = JSON.parse(m.data); esp.get(d.id)?.(d); esp.delete(d.id); };
    const js = async expression => {
        const d = await new Promise(r => { esp.set(++id, r); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, replMode: true } })); });
        if (d.result?.exceptionDetails) throw new Error(JSON.stringify(d.result.exceptionDetails.exception?.description || d.result.exceptionDetails));
        return d.result.result.value;
    };
    await hasta('la app carga', () => js('typeof LHSync === "object" && routineData.length > 0 && !document.getElementById("splash")'));
    return js;
}

try {
    await local('importar', 'POST', {
        gym_routine_structure_v8: [
            { dia: 1, nombre: 'Día 1 – Empuje de prueba', musculos: 'Pecho', ejercicios: [{ titulo: 'Pecho' }, { n: 'Press ñandú', s: '4x10', p: '20kg' }] },
            { dia: 2, nombre: 'Día 2 – Tirón', musculos: 'Espalda', ejercicios: [{ n: 'Remo', s: '4x8', p: '30kg' }] },
            { dia: 3, nombre: 'Día 3 – Piernas', musculos: '', ejercicios: [{ n: 'Sentadilla', s: '5x5', p: '60kg' }] }],
        gym_data: { 'Press ñandú': { sets: '4', reps: '10', weight: '25', fecha: '01/12/2026' } },
        gym_logs: { 1: '2026-12-01T10:00' }
    });
    adb('install', '-r', APK);
    adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`);
    let js = await conectar();
    assert.equal(await js('!!LHNativa'), true);
    await esperar(1500); foto('1-inicio');

    // Vincular y traer todo (10.0.2.2 es la compu vista desde el emulador)
    const { valor: codigo } = await local('codigo', 'POST');
    await js(`openSettings(); await new Promise(r => setTimeout(r, 500)); document.getElementById('sync-section').scrollIntoView({ block: 'center' })`);
    await esperar(1500); foto('2-ajustes');
    await js(`globalThis.vinculando = LHSync.vincular('10.0.2.2:8090', '${codigo}').then(() => 'ok', e => e.message); 1`);
    if (Number(adb('shell', 'getprop', 'ro.build.version.sdk')) >= 37) {
        const boton = await hasta('pide permiso para la red de casa', () => {
            adb('shell', 'uiautomator', 'dump', '/sdcard/v.xml');
            return /permission_allow_button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(adb('shell', 'cat', '/sdcard/v.xml'));
        }, 20);
        foto('2b-permiso');
        const [x1, y1, x2, y2] = boton.slice(1).map(Number);
        adb('shell', 'input', 'tap', String((x1 + x2) >> 1), String((y1 + y2) >> 1));
    }
    assert.equal(await js('await vinculando'), 'ok');
    // En un solo paso: después de traer los datos la página se recarga sola
    assert.equal(await js(`await LHSync.sincronizar({ manual: true }) + ' ' + getExData()['Press ñandú'].weight`), 'ok 25');
    await esperar(2500); // se recarga sola
    js = await conectar();
    foto('3-sincronizado');

    // Editar en la compu -> llega al celular
    const r = await local('rutina');
    r.valor[0].ejercicios[1].n = 'Press renombrado';
    await local('rutina', 'PUT', { baseRev: r.rev, valor: r.valor });
    assert.equal(await js('await LHSync.sincronizar({ manual: true })'), 'ok');
    assert.equal(await js(`getExData()['Press renombrado'].weight`), '25');

    // Entrenar en el celular -> llega solo a la compu
    await js(`openWorkout(1); await new Promise(r => setTimeout(r, 500)); document.querySelector('.series-check').click()`);
    await esperar(1200); foto('4-dia');
    const antes = (await local('info')).docs.personal.rev, vinculo = await js('localStorage.gym_sync');
    await js(`document.getElementById('finish-day-btn').click()`);
    await hasta('el entrenamiento llega a la compu', async () => (await local('info')).docs.personal.rev > antes, 20);

    // Cerrar del todo y abrir: los datos siguen
    adb('shell', 'am', 'force-stop', APP);
    adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`);
    js = await conectar();
    assert.equal(await js('Object.keys(getLogs()).length'), 2);

    // Como si se hubiera cerrado antes de recibir la respuesta: no tiene que preguntar nada
    await js(`localStorage.gym_sync = ${JSON.stringify(vinculo)}`);
    assert.equal(await js(`await Promise.race([LHSync.sincronizar(), new Promise(r => setTimeout(r, 15000, 'sin terminar'))])`), 'ok');
    assert.equal(await js(`!!document.getElementById('sync-modal')`), false);

    // Atrás dentro de un día vuelve al inicio, y en el inicio no cierra la app
    await js('openWorkout(0)');
    adb('shell', 'input', 'keyevent', '4');
    await hasta('atrás vuelve al inicio', () => js(`document.getElementById('dashboard-view').classList.contains('active')`), 8);
    adb('shell', 'input', 'keyevent', '4');
    await esperar(1000);
    assert.match(adb('shell', 'dumpsys', 'activity', 'activities'), new RegExp(`ResumedActivity.*${APP}`));

    await js(`applyTheme('light', false); renderDashboard()`);
    await esperar(1500); foto('7-claro');

    // Exportar y PDF abren las pantallas del sistema
    const arriba = () => (adb('shell', 'dumpsys', 'activity', 'activities').match(/ResumedActivity.*/g) || []).join('\n');
    await js('exportData()');
    await hasta('se abre compartir', () => /chooser|resolver/i.test(arriba()), 15);
    await esperar(2000); foto('5-compartir');
    adb('shell', 'input', 'keyevent', '4');
    await hasta('vuelve a la app', () => arriba().includes(APP), 10);
    await js(`void LHNativa.imprimir('<h1>Rutina</h1>', 'Rutina')`);
    await hasta('se abre la impresión', () => /print/i.test(arriba()), 20);
    await esperar(4000); foto('6-pdf');
    console.log('✓ App Android: todo bien');
} finally { srv.kill(); }
process.exit(0); // la conexión con el WebView queda abierta y no dejaría terminar
