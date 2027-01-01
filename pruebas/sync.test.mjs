// node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import vm from 'node:vm';

const raiz = path.join(import.meta.dirname, '..');
const mod = { exports: {} };
vm.runInThisContext(`(function(module, window){${fs.readFileSync(path.join(raiz, 'sync.js'), 'utf8')}\n})`)(mod, undefined);
const { ponerIds, mapaDe, acomodar, decidir, hash, mezclar } = mod.exports;
const copia = v => JSON.parse(JSON.stringify(v));

function ejemplo() {
    const rutina = [
        { dia: 1, nombre: 'Día 1 – Empuje', musculos: '', ejercicios: [{ titulo: 'Pecho' }, { n: 'Press', s: '4x10', p: '20kg' }, { n: 'Plancha', s: '3x30', p: 'BW' }] },
        { dia: 2, nombre: 'Día 2 – Tirón', musculos: '', ejercicios: [{ n: 'Remo', s: '4x8', p: '30kg' }, { n: 'Plancha', s: '3x30', p: 'BW' }] },
        { dia: 3, nombre: 'Día 3 – Piernas', musculos: '', ejercicios: [{ n: 'Sentadilla', s: '5x5', p: '60kg' }] }
    ];
    ponerIds(rutina);
    const personal = {
        gym_data: {
            Press: { sets: '4', reps: '10', weight: '25', completed: 4, completedDia: 1 },
            Remo: { sets: '4', reps: '8', weight: '35', completed: 2, completedDia: 2 },
            Plancha: { sets: '3', reps: '40' }, Sentadilla: { weight: '70' }
        },
        gym_logs: { 1: '2026-12-01T10:00', 2: '2026-12-02T10:00' },
        gym_history: [{ id: 'a', fecha: '2026-12-01T10:00', dia: 1, dayName: 'Empuje', ejercicios: [{ n: 'Press', weight: '25' }, { n: 'Plancha' }] }],
        gym_config: {}
    };
    return { rutina, personal, mapa: mapaDe(rutina) };
}

test('sin cambios en la rutina, los datos quedan idénticos', () => {
    const { rutina, personal, mapa } = ejemplo();
    assert.equal(hash(acomodar(personal, mapa, rutina)), hash(personal));
});
test('ponerIds no toca los que ya están y separa los duplicados', () => {
    const { rutina } = ejemplo();
    const uid = rutina[0].uid;
    assert.equal(ponerIds(rutina), false);
    rutina.push(copia(rutina[0]));
    assert.equal(ponerIds(rutina), true);
    assert.equal(rutina[0].uid, uid);
    assert.notEqual(rutina[3].uid, uid);
});
test('reordenar días: el ✓ y las series siguen a su día', () => {
    const { rutina, personal, mapa } = ejemplo();
    const nueva = copia([rutina[2], rutina[0], rutina[1]]);
    nueva.forEach((d, i) => { d.dia = i + 1; d.nombre = d.nombre.replace(/^Día \d+/, `Día ${i + 1}`); });
    const r = acomodar(personal, mapa, nueva);
    assert.deepEqual(r.gym_logs, { 2: '2026-12-01T10:00', 3: '2026-12-02T10:00' });
    assert.equal(r.gym_data.Press.completedDia, 2);
});
test('borrar un día: se va su ✓, los pesos quedan', () => {
    const { rutina, personal, mapa } = ejemplo();
    const nueva = copia([rutina[1], rutina[2]]);
    nueva.forEach((d, i) => d.dia = i + 1);
    const r = acomodar(personal, mapa, nueva);
    assert.deepEqual(r.gym_logs, { 1: '2026-12-02T10:00' });
    assert.equal(r.gym_data.Press.weight, '25');
    assert.equal(r.gym_data.Press.completed, 0);
    assert.equal(r.gym_history.length, 1);
});
test('renombrar ejercicio y día: peso e historial los siguen', () => {
    const { rutina, personal, mapa } = ejemplo();
    rutina[0].ejercicios[1].n = 'Press plano'; rutina[0].nombre = 'Día 1 – Push';
    const r = acomodar(personal, mapa, rutina);
    assert.equal(r.gym_data['Press plano'].weight, '25');
    assert.equal(r.gym_data.Press, undefined);
    assert.equal(r.gym_history[0].ejercicios[0].n, 'Press plano');
    assert.equal(r.gym_history[0].dayName, 'Push');
});
test('renombrar uno que se usa en otro día no le saca los datos al otro', () => {
    const { rutina, personal, mapa } = ejemplo();
    rutina[0].ejercicios[2].n = 'Plancha lateral';
    const r = acomodar(personal, mapa, rutina);
    assert.equal(r.gym_data.Plancha.reps, '40');
    assert.equal(r.gym_data['Plancha lateral'].reps, '40');
    assert.equal(r.gym_history[0].ejercicios[1].n, 'Plancha');
});
test('renombrar a un nombre que ya tiene datos no los pisa', () => {
    const { rutina, personal, mapa } = ejemplo();
    rutina[0].ejercicios[1].n = 'Sentadilla';
    const r = acomodar(personal, mapa, rutina);
    assert.equal(r.gym_data.Sentadilla.weight, '70');
    assert.equal(r.gym_data.Press.weight, '25');
});
test('intercambiar dos nombres intercambia los datos', () => {
    const { rutina, personal, mapa } = ejemplo();
    rutina[0].ejercicios[1].n = 'Remo'; rutina[1].ejercicios[0].n = 'Press';
    const r = acomodar(personal, mapa, rutina);
    assert.equal(r.gym_data.Remo.weight, '25');
    assert.equal(r.gym_data.Press.weight, '35');
});
test('cambiar series o peso en la compu reemplaza los últimos usados', () => {
    const { rutina, personal, mapa } = ejemplo();
    rutina[0].ejercicios[1].s = '5x5'; rutina[2].ejercicios[0].p = '80kg';
    const r = acomodar(personal, mapa, rutina);
    assert.equal(r.gym_data.Press.sets, undefined);
    assert.equal(r.gym_data.Press.weight, '25');
    assert.equal(r.gym_data.Sentadilla.weight, undefined);
});
test('decidir', () => {
    assert.equal(decidir(0, null, false), 'subir');
    assert.equal(decidir(3, 3, true), 'nada');
    assert.equal(decidir(3, 3, false), 'subir');
    assert.equal(decidir(4, 3, true), 'bajar');
    assert.equal(decidir(4, 3, false), 'conflicto');
    assert.equal(decidir(4, null, false), 'conflicto'); // celular recién vinculado: nunca pisa solo
});

// Combinar cambios de los dos lados: base = última versión en común
const lados = () => { const { personal } = ejemplo(); return [personal, copia(personal), copia(personal)]; };
test('mezclar: cambios en ejercicios distintos se suman', () => {
    const [b, x, y] = lados();
    x.gym_data.Press.weight = '30'; y.gym_data.Remo.weight = '40';
    y.gym_logs[3] = '2026-12-05T10:00';
    x.gym_history.push({ id: 'b', fecha: '2026-12-03T10:00', dia: 2, ejercicios: [] });
    y.gym_history.push({ id: 'c', fecha: '2026-12-05T10:00', dia: 3, ejercicios: [] });
    const r = mezclar(b, x, y);
    assert.equal(r.gym_data.Press.weight, '30'); assert.equal(r.gym_data.Remo.weight, '40');
    assert.equal(r.gym_logs[3], '2026-12-05T10:00');
    assert.deepEqual(r.gym_history.map(s => s.id), ['a', 'b', 'c']);
    assert.ok(!('_f' in r.gym_history[0]));
});
test('mezclar: mirar un día en la compu no tapa lo entrenado en el celular', () => {
    const [b, x, y] = lados();
    Object.assign(x.gym_data.Press, { completed: 0, fecha: '05/12/2026', combined: false, falloData: [] });
    x.gym_data.Nuevo = { sets: '4', reps: '8', weight: '10', completed: 0, fecha: '05/12/2026' };
    Object.assign(y.gym_data.Press, { weight: '27', completed: 4, completedAt: '2026-12-05T10:00' });
    y.gym_data.Nuevo = { sets: '4', reps: '8', weight: '15', completed: 4, completedAt: '2026-12-05T10:10' };
    for (const r of [mezclar(b, x, y), mezclar(b, y, x)]) {
        assert.equal(r.gym_data.Press.weight, '27'); assert.equal(r.gym_data.Press.completed, 4);
        assert.equal(r.gym_data.Nuevo.weight, '15');
    }
});
test('mezclar: mismo peso cambiado distinto en los dos lados, se pregunta', () => {
    const [b, x, y] = lados();
    x.gym_data.Press.weight = '30'; y.gym_data.Press.weight = '35';
    assert.equal(mezclar(b, x, y), null);
});
test('mezclar: respeta lo borrado, lo desmarcado y los ajustes apagados', () => {
    const [b, x, y] = lados();
    x.gym_history = []; delete x.gym_logs[1]; x.gym_config.timerSound = false; y.gym_data.Remo.weight = '40';
    for (const r of [mezclar(b, x, y), mezclar(b, y, x)]) {
        assert.equal(r.gym_history.length, 0); assert.equal(r.gym_logs[1], undefined);
        assert.equal(r.gym_config.timerSound, false); assert.equal(r.gym_data.Remo.weight, '40');
    }
});

test('servidor', async t => {
    const datos = fs.mkdtempSync(path.join(os.tmpdir(), 'lhgym-'));
    const P = 18090, base = `http://127.0.0.1:${P}`;
    const proc = spawn(process.execPath, [path.join(raiz, 'compu/servidor.mjs')], { env: { ...process.env, LHGYM_DATOS: datos, LHGYM_PUERTO: P, LHGYM_HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'inherit'] });
    t.after(async () => { proc.kill(); await new Promise(r => proc.once('exit', r)); fs.rmSync(datos, { recursive: true, force: true }); });
    await new Promise(r => proc.stdout.once('data', r));
    const ir = async (ruta, { m = 'GET', b, h = {} } = {}) => {
        const r = await fetch(base + ruta, { method: m, headers: h, body: b === undefined ? undefined : JSON.stringify(b) });
        return { s: r.status, j: await r.json() };
    };
    const pc = { origin: base };
    const { rutina, personal, mapa } = ejemplo();
    let aut;

    await t.test('sin vincular no se puede leer nada', async () => {
        assert.equal((await ir('/api/doc/personal')).s, 401);
        assert.equal((await ir('/api/doc/personal', { h: { authorization: 'Bearer aa.bb' } })).s, 401);
        assert.equal((await ir('/api/vincular', { m: 'POST', b: { codigo: '000000' } })).s, 403);
    });
    await t.test('el editor rechaza otros orígenes', async () => {
        assert.equal((await ir('/local/codigo', { m: 'POST', h: { origin: 'http://malo.com' } })).s, 403);
        assert.equal((await ir('/local/codigo', { m: 'POST' })).s, 403);
    });
    await t.test('el código se anula a los 5 intentos y sirve una sola vez', async () => {
        let c = (await ir('/local/codigo', { m: 'POST', h: pc })).j.valor;
        const malo = c === '111111' ? '222222' : '111111';
        for (let i = 0; i < 5; i++) assert.equal((await ir('/api/vincular', { m: 'POST', b: { codigo: malo } })).s, 403);
        assert.equal((await ir('/api/vincular', { m: 'POST', b: { codigo: c } })).s, 403);
        c = (await ir('/local/codigo', { m: 'POST', h: pc })).j.valor;
        const r = await ir('/api/vincular', { m: 'POST', b: { codigo: c, nombre: 'Test' } });
        assert.equal(r.s, 200);
        aut = { ...r.j, h: { authorization: `Bearer ${r.j.equipo}.${r.j.clave}` } };
        assert.equal((await ir('/api/vincular', { m: 'POST', b: { codigo: c } })).s, 403);
    });
    await t.test('la compu prueba quién es sin recibir la clave', async () => {
        const reto = 'a'.repeat(32);
        const r = await ir(`/api/hola?equipo=${aut.equipo}&reto=${reto}`);
        assert.equal(r.j.prueba, crypto.createHmac('sha256', aut.clave).update(reto).digest('hex'));
    });
    await t.test('guarda, detecta choques y deja copias', async () => {
        assert.equal((await ir('/api/doc/rutina', { m: 'PUT', h: aut.h, b: { baseRev: 0, valor: rutina } })).j.rev, 1);
        assert.equal((await ir('/api/doc/rutina', { m: 'PUT', h: aut.h, b: { baseRev: 0, valor: rutina } })).s, 409);
        assert.equal((await ir('/api/doc/personal', { m: 'PUT', h: aut.h, b: { baseRev: 0, valor: { ...personal, mapa } } })).j.rev, 1);
        const r = await ir('/api/doc/rutina', { h: aut.h });
        assert.equal(hash(r.j.valor), hash(rutina)); // vuelve igual: no queda como cambio pendiente
        assert.equal((await ir('/local/rutina')).j.actual.Press.weight, '25');
        assert.equal((await ir('/local/copias')).j.length, 2);
    });
    await t.test('rechaza datos vacíos o rotos', async () => {
        for (const valor of [[], null, [{ dia: 1, nombre: 'x', ejercicios: [{}] }], [{ dia: 1, nombre: 'x', ejercicios: [] }, { dia: 1, nombre: 'y', ejercicios: [] }]])
            assert.equal((await ir('/api/doc/rutina', { m: 'PUT', h: aut.h, b: { baseRev: 1, valor } })).s, 422);
        assert.equal((await ir('/api/doc/personal', { m: 'PUT', h: aut.h, b: { baseRev: 1, valor: {} } })).s, 422);
    });
    await t.test('da versiones anteriores para combinar', async () => {
        const nuevo = copia({ ...personal, mapa }); nuevo.gym_data.Press.weight = '26';
        assert.equal((await ir('/api/doc/personal', { m: 'PUT', h: aut.h, b: { baseRev: 1, valor: nuevo } })).j.rev, 2);
        assert.equal((await ir('/api/doc/personal?rev=1', { h: aut.h })).j.valor.gym_data.Press.weight, '25');
        assert.equal((await ir('/api/doc/personal', { h: aut.h })).j.valor.gym_data.Press.weight, '26');
        assert.equal((await ir('/api/doc/personal?rev=99', { h: aut.h })).s, 404);
        assert.equal((await ir('/api/doc/personal?rev=1')).s, 401);
    });
    await t.test('la app de la compu: se vincula sola, pero no desde otra página', async () => {
        assert.equal((await ir('/local/app', { m: 'POST', h: { origin: 'http://malo.com' } })).s, 403);
        const a = (await ir('/local/app', { m: 'POST', h: pc })).j;
        assert.equal((await ir('/local/app', { m: 'POST', h: pc })).j.clave, a.clave);
        assert.equal((await ir('/api/estado', { h: { authorization: `Bearer ${a.equipo}.${a.clave}` } })).s, 200);
        assert.equal((await ir('/local/info')).j.equipos.length, 1); // solo el celular
        const html = await (await fetch(base + '/gym/')).text();
        assert.match(html, /<head><script>window\.LHCompu = true/);
        for (const f of ['sync.js', 'pelota.png', 'icon.png', 'manifest.json']) assert.equal((await fetch(base + '/gym/' + f)).status, 200);
    });
    await t.test('ofrece el APK solo si está', async () => {
        assert.equal((await ir('/app')).s, 404);
        fs.writeFileSync(path.join(datos, 'LHGym.apk'), 'apk');
        const r = await fetch(base + '/app');
        assert.equal(r.status, 200);
        assert.equal(await r.text(), 'apk');
    });
    await t.test('restaurar una copia crea una revisión nueva', async () => {
        const c = (await ir('/local/copias')).j.find(x => x.doc === 'rutina');
        assert.equal((await ir('/local/restaurar', { m: 'POST', h: pc, b: { archivo: c.archivo } })).j.rev, 2);
        assert.equal((await ir('/local/restaurar', { m: 'POST', h: pc, b: { archivo: '../config.json' } })).s, 404);
    });
});
