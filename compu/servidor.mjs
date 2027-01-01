// Servidor de LHGym para la compu: guarda la rutina y los entrenamientos, hace
// copias con fecha y sirve el editor de rutinas. Sin dependencias (solo Node).
//
//  /            ventana con la app y el editor (solo desde esta misma compu)
//  /gym/        la app, con los mismos archivos que el celular (ídem)
//  /local/*     lo que usa esa ventana (solo desde esta misma compu)
//  /app         baja el APK (cualquiera en el wifi: no tiene datos adentro)
//  /api/*       lo que usa el celular (con la clave que recibe al vincularse)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PUERTO = Number(process.env.LHGYM_PUERTO || 8090);
const DATOS = process.env.LHGYM_DATOS || path.join(os.homedir(), 'LHGymDatos');
const COPIAS = path.join(DATOS, 'copias');
const DOCS = ['rutina', 'personal'];
const MAX_BODY = 60 * 1024 * 1024; // las fotos viajan adentro
const CODIGO_MS = 10 * 60 * 1000;

fs.mkdirSync(COPIAS, { recursive: true });

// ── Archivos ──
function leer(archivo, porDefecto) {
    let crudo;
    try { crudo = fs.readFileSync(archivo, 'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return porDefecto; throw e; }
    // Un archivo dañado no se trata como vacío: se corta para no pisarlo
    try { return JSON.parse(crudo); }
    catch { throw new Error(`El archivo ${archivo} está dañado. Recuperalo desde ${COPIAS}`); }
}
function escribir(archivo, valor) {
    const tmp = archivo + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, JSON.stringify(valor)); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(tmp, archivo);
}
const rutaDoc = d => path.join(DATOS, d + '.json');
const rutaConfig = path.join(DATOS, 'config.json');
const rutaApk = path.join(DATOS, 'LHGym.apk');

const config = leer(rutaConfig, null) || { id: crypto.randomUUID(), equipos: [] };
const docs = Object.fromEntries(DOCS.map(d => [d, leer(rutaDoc(d), { rev: 0, fecha: null, origen: null, valor: null })]));
const guardarConfig = () => escribir(rutaConfig, config);
guardarConfig();

const sello = () => {
    const f = new Date(), p = n => String(n).padStart(2, '0');
    return `${f.getFullYear()}-${p(f.getMonth() + 1)}-${p(f.getDate())}_${p(f.getHours())}-${p(f.getMinutes())}-${p(f.getSeconds())}`;
};

function guardarDoc(d, valor, origen) {
    const nuevo = { rev: docs[d].rev + 1, fecha: new Date().toISOString(), origen, valor };
    escribir(path.join(COPIAS, `${d}_${sello()}_r${nuevo.rev}.json`), nuevo);
    escribir(rutaDoc(d), nuevo);
    docs[d] = nuevo;
    podarCopias(d);
    return nuevo.rev;
}

// Se conservan las últimas 20, la última de cada día (60 días) y la última de cada mes
function podarCopias(d) {
    const lista = listarCopias().filter(c => c.doc === d && !c.descartada);
    const conservar = new Set(lista.slice(0, 20).map(c => c.archivo));
    const dias = new Set(), meses = new Set();
    for (const c of lista) {
        const dia = c.fecha.slice(0, 10), mes = c.fecha.slice(0, 7);
        if (!dias.has(dia) && dias.size < 60) { dias.add(dia); conservar.add(c.archivo); }
        if (!meses.has(mes)) { meses.add(mes); conservar.add(c.archivo); }
    }
    for (const c of lista) if (!conservar.has(c.archivo)) fs.rmSync(path.join(COPIAS, c.archivo), { force: true });
}

const RE_COPIA = /^(rutina|personal)_(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})_(r\d+|descartada-[0-9a-f]+)\.json$/;
function listarCopias() {
    return fs.readdirSync(COPIAS).map(archivo => {
        const m = RE_COPIA.exec(archivo);
        return m && {
            archivo, doc: m[1], fecha: `${m[2]} ${m[3]}:${m[4]}:${m[5]}`,
            rev: m[6][0] === 'r' ? Number(m[6].slice(1)) : 0, descartada: m[6][0] !== 'r'
        };
    }).filter(Boolean).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.rev - a.rev);
}

// ── Validación ──
const esObjeto = v => !!v && typeof v === 'object' && !Array.isArray(v);
function validar(d, v) {
    if (d === 'rutina') {
        if (!Array.isArray(v) || !v.length) return 'La rutina no tiene días';
        const dias = new Set();
        for (const dia of v) {
            if (!esObjeto(dia) || typeof dia.nombre !== 'string' || !Array.isArray(dia.ejercicios)) return 'Hay un día con formato inválido';
            if (!Number.isInteger(dia.dia) || dias.has(dia.dia)) return 'Hay números de día repetidos o inválidos';
            dias.add(dia.dia);
            for (const e of dia.ejercicios) {
                const ok = esObjeto(e) && ((typeof e.titulo === 'string' && e.titulo.trim()) || (typeof e.n === 'string' && e.n.trim()));
                if (!ok) return `Hay un ejercicio sin nombre en "${dia.nombre}"`;
            }
        }
        return null;
    }
    if (!esObjeto(v) || !esObjeto(v.gym_data) || !esObjeto(v.gym_logs) || !Array.isArray(v.gym_history)) return 'Datos con formato inválido';
    return null;
}

// ── Identificadores fijos de días y ejercicios ──
function ponerIds(rutina) {
    const vistos = new Set();
    const fijar = o => {
        if (typeof o.uid !== 'string' || !o.uid || vistos.has(o.uid)) o.uid = crypto.randomBytes(5).toString('hex');
        vistos.add(o.uid);
    };
    rutina.forEach(d => { fijar(d); d.ejercicios.forEach(fijar); });
    return rutina;
}
function mapaDe(rutina) {
    const mapa = { dias: {}, ejercicios: {} };
    rutina.forEach(d => {
        mapa.dias[d.uid] = { dia: d.dia, nombre: d.nombre };
        d.ejercicios.forEach(e => { if (e.n) mapa.ejercicios[e.uid] = { n: e.n, s: e.s || '', p: e.p || '' }; });
    });
    return mapa;
}

// ── Vinculación ──
let codigo = null; // { valor, vence, fallos }
const igual = (a, b) => {
    const x = crypto.createHash('sha256').update(String(a)).digest();
    const y = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(x, y);
};
function equipoDe(req) {
    const m = /^Bearer ([0-9a-f]+)\.([0-9a-f]+)$/.exec(req.headers.authorization || '');
    const eq = m && config.equipos.find(e => e.id === m[1]);
    return eq && igual(eq.clave, m[2]) ? eq : null;
}

// Direcciones de la red local, primero las más probables (wifi/cable de casa)
function direcciones() {
    const out = [];
    for (const [nombre, lista] of Object.entries(os.networkInterfaces())) {
        for (const i of lista) {
            if (i.family !== 'IPv4' || i.internal || i.address.startsWith('169.254.')) continue;
            const virtual = /vEthernet|WSL|Virtual|VMware|Hyper-V|Docker|VPN|Tailscale/i.test(nombre);
            out.push({ ip: i.address, nombre, virtual });
        }
    }
    return out.sort((a, b) => a.virtual - b.virtual || b.ip.startsWith('192.168.') - a.ip.startsWith('192.168.'));
}

// ── HTTP ──
class ErrorHttp extends Error { constructor(estado, msg, extra) { super(msg); this.estado = estado; this.extra = extra; } }
function responder(res, estado, obj) {
    res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
}
async function cuerpo(req, max = MAX_BODY) {
    const partes = []; let n = 0;
    for await (const p of req) { n += p.length; if (n > max) throw new ErrorHttp(413, 'Demasiado grande'); partes.push(p); }
    try { return JSON.parse(Buffer.concat(partes).toString('utf8') || '{}'); }
    catch { throw new ErrorHttp(400, 'JSON inválido'); }
}
function guardarConBase(d, b, origen) {
    if (!DOCS.includes(d)) throw new ErrorHttp(404, 'No existe');
    if (b.baseRev !== docs[d].rev) throw new ErrorHttp(409, 'Cambió en otro lado', { rev: docs[d].rev });
    const error = validar(d, b.valor);
    if (error) throw new ErrorHttp(422, error);
    if (d === 'rutina') ponerIds(b.valor);
    return guardarDoc(d, b.valor, origen);
}

async function api(req, res, url) {
    const ruta = url.pathname;
    // El celular comprueba que esta sea SU compu antes de mandarle la clave
    if (ruta === '/api/hola' && req.method === 'GET') {
        const eq = config.equipos.find(e => e.id === url.searchParams.get('equipo'));
        const reto = String(url.searchParams.get('reto') || '').slice(0, 100);
        const prueba = eq && reto.length >= 16 ? crypto.createHmac('sha256', eq.clave).update(reto).digest('hex') : null;
        return responder(res, 200, { app: 'lhgym', id: config.id, prueba });
    }
    if (ruta === '/api/vincular' && req.method === 'POST') {
        const b = await cuerpo(req, 2000);
        if (!codigo || Date.now() > codigo.vence) throw new ErrorHttp(403, 'El código venció. Generá otro en la compu');
        if (!igual(b.codigo, codigo.valor)) {
            if (++codigo.fallos >= 5) codigo = null;
            throw new ErrorHttp(403, 'Código incorrecto');
        }
        codigo = null;
        const eq = {
            id: crypto.randomBytes(6).toString('hex'), clave: crypto.randomBytes(32).toString('hex'),
            nombre: String(b.nombre || 'Celular').slice(0, 60), desde: new Date().toISOString(), ultima: null
        };
        config.equipos.push(eq);
        guardarConfig();
        return responder(res, 200, { id: config.id, equipo: eq.id, clave: eq.clave, compu: os.hostname() });
    }

    const eq = equipoDe(req);
    if (!eq) throw new ErrorHttp(401, 'Este celular no está vinculado');
    if (ruta === '/api/estado' && req.method === 'GET') {
        if (!eq.compu) { eq.ultima = new Date().toISOString(); guardarConfig(); }
        return responder(res, 200, { revs: Object.fromEntries(DOCS.map(d => [d, docs[d].rev])), ips: direcciones().map(x => x.ip) });
    }
    const m = /^\/api\/doc\/(\w+)$/.exec(ruta);
    if (m && DOCS.includes(m[1])) {
        if (req.method === 'GET') {
            // Con ?rev= da una versión anterior: sirve para combinar cambios de los dos lados
            const rev = Number(url.searchParams.get('rev') || docs[m[1]].rev);
            if (rev === docs[m[1]].rev) return responder(res, 200, docs[m[1]]);
            const c = listarCopias().find(x => x.doc === m[1] && !x.descartada && x.rev === rev);
            if (!c) throw new ErrorHttp(404, 'Esa versión ya no está');
            return responder(res, 200, leer(path.join(COPIAS, c.archivo), null));
        }
        if (req.method === 'PUT') return responder(res, 200, { rev: guardarConBase(m[1], await cuerpo(req), eq.nombre) });
    }
    // Lo que se descarta en un conflicto igual queda guardado
    if (ruta === '/api/copia' && req.method === 'POST') {
        const b = await cuerpo(req);
        if (!DOCS.includes(b.doc)) throw new ErrorHttp(400, 'Falta doc');
        const error = validar(b.doc, b.valor);
        if (error) throw new ErrorHttp(422, error);
        escribir(path.join(COPIAS, `${b.doc}_${sello()}_descartada-${crypto.randomBytes(2).toString('hex')}.json`),
            { rev: 0, fecha: new Date().toISOString(), origen: eq.nombre, valor: b.valor });
        return responder(res, 200, { ok: true });
    }
    throw new ErrorHttp(404, 'No existe');
}

// Un backup exportado de la app (gym_backup_*.json) o una rutina suelta
function desdeBackup(obj) {
    if (Array.isArray(obj)) obj = { gym_routine_structure_v8: obj };
    if (!esObjeto(obj)) throw new ErrorHttp(422, 'El archivo no es un backup de la app');
    const abrir = v => typeof v === 'string' ? JSON.parse(v) : v;
    const rutina = abrir(obj.gym_routine_structure_v8 ?? obj.gym_routine_structure_v7);
    const error = validar('rutina', rutina);
    if (error) throw new ErrorHttp(422, error);
    ponerIds(rutina);
    if (obj.gym_data === undefined) return { rutina, personal: null };
    const personal = {
        gym_data: abrir(obj.gym_data), gym_logs: abrir(obj.gym_logs) || {}, gym_history: abrir(obj.gym_history) || [],
        gym_config: abrir(obj.gym_config) || {}, mapa: mapaDe(rutina)
    };
    const error2 = validar('personal', personal);
    if (error2) throw new ErrorHttp(422, error2);
    return { rutina, personal };
}

async function local(req, res, url) {
    const ruta = url.pathname, metodo = req.method;
    if (metodo !== 'GET' && req.headers.origin !== `http://${req.headers.host}`) throw new ErrorHttp(403, 'Origen no permitido');
    if (ruta === '/local/info' && metodo === 'GET') {
        return responder(res, 200, {
            compu: os.hostname(), puerto: PUERTO, carpeta: DATOS, direcciones: direcciones(),
            apk: fs.existsSync(rutaApk),
            codigo: codigo && Date.now() < codigo.vence ? { valor: codigo.valor, vence: codigo.vence } : null,
            equipos: config.equipos.filter(e => !e.compu).map(({ clave, ...e }) => e),
            docs: Object.fromEntries(DOCS.map(d => [d, { rev: docs[d].rev, fecha: docs[d].fecha, origen: docs[d].origen }]))
        });
    }
    // La app abierta en esta compu se vincula sin código
    if (ruta === '/local/app' && metodo === 'POST') {
        let eq = config.equipos.find(e => e.compu);
        if (!eq) {
            eq = { id: crypto.randomBytes(6).toString('hex'), clave: crypto.randomBytes(32).toString('hex'), nombre: 'Compu', compu: true, desde: new Date().toISOString(), ultima: null };
            config.equipos.push(eq);
            guardarConfig();
        }
        return responder(res, 200, { id: config.id, equipo: eq.id, clave: eq.clave, compu: os.hostname() });
    }
    if (ruta === '/local/codigo' && metodo === 'POST') {
        codigo = { valor: String(crypto.randomInt(0, 1e6)).padStart(6, '0'), vence: Date.now() + CODIGO_MS, fallos: 0 };
        return responder(res, 200, { valor: codigo.valor, vence: codigo.vence });
    }
    if (ruta === '/local/equipo' && metodo === 'DELETE') {
        config.equipos = config.equipos.filter(e => e.id !== url.searchParams.get('id'));
        guardarConfig();
        return responder(res, 200, { ok: true });
    }
    if (ruta === '/local/rutina' && metodo === 'GET') {
        // Lo último que usaste en cada ejercicio, para verlo al lado (sin fotos)
        const actual = {};
        for (const [n, sd] of Object.entries(docs.personal.valor?.gym_data || {})) {
            if (esObjeto(sd)) actual[n] = { sets: sd.sets, reps: sd.reps, weight: sd.weight, weight2: sd.weight2, fecha: sd.fecha };
        }
        return responder(res, 200, { ...docs.rutina, revPersonal: docs.personal.rev, actual });
    }
    if (ruta === '/local/rutina' && metodo === 'PUT') {
        return responder(res, 200, { rev: guardarConBase('rutina', await cuerpo(req), 'Compu') });
    }
    if (ruta === '/local/importar' && metodo === 'POST') {
        const { rutina, personal } = desdeBackup(await cuerpo(req));
        guardarDoc('rutina', rutina, 'Backup importado');
        if (personal) guardarDoc('personal', personal, 'Backup importado');
        return responder(res, 200, { dias: rutina.length, personal: !!personal });
    }
    if (ruta === '/local/copias' && metodo === 'GET') return responder(res, 200, listarCopias().slice(0, 200));
    if (ruta === '/local/restaurar' && metodo === 'POST') {
        const b = await cuerpo(req, 2000);
        const c = listarCopias().find(x => x.archivo === b.archivo);
        if (!c) throw new ErrorHttp(404, 'No existe esa copia');
        const valor = leer(path.join(COPIAS, c.archivo), {}).valor;
        const error = validar(c.doc, valor);
        if (error) throw new ErrorHttp(422, error);
        return responder(res, 200, { rev: guardarDoc(c.doc, valor, `Copia del ${c.fecha}`) });
    }
    throw new ErrorHttp(404, 'No existe');
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const RE_LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const HTML = 'text/html; charset=utf-8';
const ESTATICOS = {
    '/': ['editor.html', HTML], '/pelota.png': ['../pelota.png', 'image/png'],
    '/gym/': ['../index.html', HTML], '/gym/sync.js': ['../sync.js', 'text/javascript; charset=utf-8'],
    '/gym/pelota.png': ['../pelota.png', 'image/png'], '/gym/icon.png': ['../icon.png', 'image/png'],
    '/gym/manifest.json': ['../manifest.json', 'application/manifest+json']
};

const servidor = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://x');
        if (url.pathname.startsWith('/api/')) {
            // Para ver en la ventana si el celular llega (sin claves ni códigos)
            if (!LOOPBACK.has(req.socket.remoteAddress)) res.on('finish', () => console.log(`${new Date().toLocaleTimeString('es-AR', { hour12: false })}  ${String(req.socket.remoteAddress).replace('::ffff:', '')}  ${req.method} ${url.pathname}  ${res.statusCode}`));
            // La app Android no necesita CORS; esto es para probar en el navegador de la compu
            if (RE_LOCAL.test(req.headers.origin || '')) {
                res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
                res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
                res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST');
            }
            if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
            return await api(req, res, url);
        }
        if (url.pathname === '/app' && req.method === 'GET') {
            if (!fs.existsSync(rutaApk)) throw new ErrorHttp(404, 'Todavía no hay un APK en la compu');
            res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': fs.statSync(rutaApk).size, 'Content-Disposition': 'attachment; filename="LHGym.apk"' });
            return fs.createReadStream(rutaApk).on('error', () => res.destroy()).pipe(res);
        }
        // Editor: solo desde esta compu y entrando por su propia dirección
        const hostOk = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
        if (!LOOPBACK.has(req.socket.remoteAddress) || !hostOk) throw new ErrorHttp(403, 'El editor solo se abre desde la compu');
        if (url.pathname.startsWith('/local/')) return await local(req, res, url);
        const e = ESTATICOS[url.pathname];
        if (!e || req.method !== 'GET') throw new ErrorHttp(404, 'No existe');
        res.writeHead(200, { 'Content-Type': e[1], 'Cache-Control': 'no-cache', 'X-Frame-Options': url.pathname === '/gym/' ? 'SAMEORIGIN' : 'DENY' });
        const archivo = fs.readFileSync(path.join(AQUI, e[0]));
        res.end(url.pathname === '/gym/' ? archivo.toString('utf8').replace('<head>', '<head><script>window.LHCompu = true;</script>') : archivo);
    } catch (err) {
        if (!(err instanceof ErrorHttp)) console.error(err);
        if (!res.headersSent) responder(res, err.estado || 500, { error: err.estado ? err.message : 'Error interno', ...err.extra });
        else res.end();
    }
});

servidor.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? `El puerto ${PUERTO} ya está en uso: ¿LHGym ya está abierto?` : e);
    process.exit(1);
});
servidor.listen(PUERTO, process.env.LHGYM_HOST || '0.0.0.0', () => {
    console.log(`LHGym andando.\n  Abrir:   http://localhost:${PUERTO}\n  Datos:   ${DATOS}`);
});
