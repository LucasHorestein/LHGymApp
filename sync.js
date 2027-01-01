// Sincronización con la compu (compu/servidor.mjs) y adaptaciones a la app Android.
// El celular siempre manda: guarda todo acá y se pone al día con la compu cuando la
// encuentra en el wifi. Hay dos documentos, cada uno con su número de revisión:
//   rutina    gym_routine_structure_v8
//   personal  gym_data, gym_logs, gym_history, gym_config
// Si un documento cambió de los dos lados, se pregunta; lo descartado queda en la compu.
(function (raiz) {
    'use strict';

    // ── Lógica pura (se prueba con Node: pruebas/sync.test.mjs, con `node --test`) ──
    const sinNumero = n => String(n || '').replace(/^Día \d+ – /, '');

    function hash(v) { // cyrb53: alcanza para detectar cambios
        const s = JSON.stringify(v);
        let a = 0xdeadbeef, b = 0x41c6ce57;
        for (let i = 0; i < s.length; i++) {
            const c = s.charCodeAt(i);
            a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
        }
        a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
        b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
        return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + '.' + s.length;
    }

    const azar = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('');

    // Identificador fijo por día y ejercicio. Devuelve true si tuvo que agregar alguno
    // (los duplicados desde la app traen el mismo: el segundo recibe uno nuevo).
    function ponerIds(rutina) {
        const vistos = new Set(); let cambio = false;
        const fijar = o => {
            if (typeof o.uid !== 'string' || !o.uid || vistos.has(o.uid)) { o.uid = azar(5); cambio = true; }
            vistos.add(o.uid);
        };
        rutina.forEach(d => { fijar(d); d.ejercicios.forEach(fijar); });
        return cambio;
    }

    // Foto de qué número de día y qué nombre tenía cada identificador
    function mapaDe(rutina) {
        const mapa = { dias: {}, ejercicios: {} };
        rutina.forEach(d => {
            mapa.dias[d.uid] = { dia: d.dia, nombre: d.nombre };
            d.ejercicios.forEach(e => { if (e.n) mapa.ejercicios[e.uid] = { n: e.n, s: e.s || '', p: e.p || '' }; });
        });
        return mapa;
    }

    // Los datos se guardan por número de día y por nombre de ejercicio. Si la rutina
    // cambió (orden, nombres, series), los acomoda para que sigan a su día y ejercicio.
    function acomodar(personal, mapa, rutina) {
        const p = JSON.parse(JSON.stringify(personal));
        mapa = mapa || { dias: {}, ejercicios: {} };

        // Días
        const porUid = new Map(rutina.map(d => [d.uid, d]));
        const usados = new Set(), dias = {}, nombres = {};
        const pendientes = [];
        for (const [uid, v] of Object.entries(mapa.dias)) {
            const d = porUid.get(uid);
            if (d) { usados.add(d); dias[v.dia] = d.dia; nombres[sinNumero(v.nombre)] = sinNumero(d.nombre); }
            else pendientes.push(v);
        }
        for (const v of pendientes) { // rutina rearmada o importada: por nombre
            const d = rutina.find(x => !usados.has(x) && sinNumero(x.nombre) === sinNumero(v.nombre));
            if (d) { usados.add(d); dias[v.dia] = d.dia; }
        }
        const logs = {};
        for (const [dia, ts] of Object.entries(p.gym_logs)) if (dias[dia] !== undefined) logs[dias[dia]] = ts;
        p.gym_logs = logs;
        for (const sd of Object.values(p.gym_data)) {
            if (!sd || sd.completedDia === undefined) continue;
            if (dias[sd.completedDia] !== undefined) sd.completedDia = dias[sd.completedDia];
            else { sd.completed = 0; delete sd.completedDia; delete sd.completedAt; }
        }

        // Ejercicios
        const enUso = new Set(), ahora = new Map();
        rutina.forEach(d => d.ejercicios.forEach(e => { if (e.n) { enUso.add(e.n); ahora.set(e.uid, e); } }));
        const renombres = {};
        const resetSeries = new Set(), resetPeso = new Set();
        for (const [uid, v] of Object.entries(mapa.ejercicios)) {
            const e = ahora.get(uid);
            if (!e) continue;
            if (e.n !== v.n) renombres[v.n] = e.n;
            if ((e.s || '') !== v.s) resetSeries.add(e.n);
            if ((e.p || '') !== v.p) resetPeso.add(e.n);
        }
        const antes = { ...p.gym_data };
        const mudados = Object.keys(renombres).filter(n => !enUso.has(n) || Object.values(renombres).includes(n));
        mudados.forEach(n => { if (antes[renombres[n]] === undefined || mudados.includes(renombres[n])) delete p.gym_data[n]; });
        for (const [viejo, nuevo] of Object.entries(renombres)) {
            if (antes[viejo] === undefined) continue;
            if (antes[nuevo] !== undefined && !mudados.includes(nuevo)) continue; // no pisar datos de otro ejercicio
            p.gym_data[nuevo] = JSON.parse(JSON.stringify(antes[viejo]));
        }
        // Las series o el peso que se cambiaron en la compu reemplazan a los últimos usados
        resetSeries.forEach(n => { const sd = p.gym_data[n]; if (sd) { delete sd.sets; delete sd.reps; delete sd.falloData; } });
        resetPeso.forEach(n => { const sd = p.gym_data[n]; if (sd) delete sd.weight; });

        // Historial: sigue a los nombres nuevos
        p.gym_history.forEach(s => {
            if (nombres[s.dayName]) s.dayName = nombres[s.dayName];
            (s.ejercicios || []).forEach(e => { if (mudados.includes(e.n)) e.n = renombres[e.n]; });
        });
        return p;
    }

    // Qué hacer con cada documento: 'nada' | 'subir' | 'bajar' | 'conflicto'
    function decidir(revRemota, revBase, limpio) {
        if (!revRemota) return 'subir';
        if (revBase === revRemota) return limpio ? 'nada' : 'subir';
        return revBase !== null && revBase !== undefined && limpio ? 'bajar' : 'conflicto';
    }

    const puro = { hash, ponerIds, mapaDe, acomodar, decidir };
    if (typeof module !== 'undefined' && module.exports) { module.exports = puro; return; }
    if (typeof document === 'undefined') { raiz.LHSyncPuro = puro; return; }

    // ── App Android ──
    const Cap = raiz.Capacitor;
    const nativa = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
    const plugin = n => Cap && Cap.Plugins && Cap.Plugins[n];

    async function compartirArchivo(texto, nombre) {
        const r = await plugin('Filesystem').writeFile({ path: nombre, data: texto, directory: 'CACHE', encoding: 'utf8' });
        try { await plugin('Share').share({ title: nombre, files: [r.uri], dialogTitle: 'Guardar o compartir' }); }
        catch (e) { if (!/cancel/i.test(String(e && e.message))) throw e; }
    }
    raiz.LHNativa = nativa ? {
        compartirArchivo,
        guardarInterno: (texto, nombre) => plugin('Filesystem').writeFile({ path: nombre, data: texto, directory: 'DATA', encoding: 'utf8' }),
        imprimir: (html, nombre) => plugin('Imprimir').imprimir({ html, nombre })
    } : null;

    if (nativa) {
        // "Atrás" de Android: se maneja acá porque el WebView saltea los pasos del
        // historial que no vinieron de un toque. En el inicio nunca cierra la app.
        plugin('App').addListener('backButton', () => {
            if (!document.getElementById('sync-modal')) history.back();
        });
        const pintarBarras = () => {
            const claro = document.documentElement.getAttribute('data-theme') === 'light';
            plugin('Barras').pintar({ color: claro ? '#f2ebe1' : '#0d0a07', claro }).catch(e => console.warn('Barras', e));
        };
        new MutationObserver(pintarBarras).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        pintarBarras();
    }

    // La página publicada (https) no puede hablar con una compu por http: ahí no se ofrece
    const disponible = nativa || location.protocol === 'http:';
    if (!disponible) return;

    // ── Comunicación ──
    async function pedir(metodo, url, { clave, body, ms = 20000 } = {}) {
        const headers = {};
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (clave) headers.Authorization = 'Bearer ' + clave;
        let status, data;
        if (nativa) {
            const r = await plugin('CapacitorHttp').request({ method: metodo, url, headers, data: body, connectTimeout: Math.min(ms, 10000), readTimeout: ms, disableRedirects: true });
            status = r.status;
            data = typeof r.data === 'string' ? JSON.parse(r.data || '{}') : r.data;
        } else {
            const r = await fetch(url, { method: metodo, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) });
            status = r.status; data = await r.json();
        }
        if (status < 200 || status > 299) throw Object.assign(new Error((data && data.error) || 'Error ' + status), { estado: status, data });
        return data;
    }

    // Android 17 pide permiso para la red de casa. Solo se pregunta cuando lo inicia el usuario
    async function permisoRed() {
        if (!nativa) return;
        const { permitido } = await plugin('RedLocal').pedir();
        if (!permitido) throw new Error('Falta un permiso para llegar a la compu. En el celular: Ajustes > Apps > Gym > Permisos > Dispositivos cercanos > Permitir');
    }

    async function hmac(claveTxt, texto) {
        const te = new TextEncoder();
        const k = await crypto.subtle.importKey('raw', te.encode(claveTxt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', k, te.encode(texto))), x => x.toString(16).padStart(2, '0')).join('');
    }

    const leerVinculo = () => readJSON('gym_sync', null);
    const guardarVinculo = v => writeJSON('gym_sync', v);

    // Busca la compu en las direcciones conocidas. Antes de mandarle la clave comprueba
    // que sea la propia: en otro wifi puede haber otro equipo con la misma dirección.
    async function encontrar(v) {
        const puerto = new URL(v.url).port || '80';
        const urls = [...new Set([v.url, ...(v.ips || []).map(ip => `http://${ip}:${puerto}`), `http://${v.compu}.local:${puerto}`])];
        const probar = async url => {
            const reto = azar(16);
            const r = await pedir('GET', `${url}/api/hola?equipo=${v.equipo}&reto=${reto}`, { ms: 4000 });
            if (!r.prueba || r.prueba !== await hmac(v.clave, reto)) {
                throw Object.assign(new Error('otra compu'), { desvinculado: r.app === 'lhgym' && r.id === v.id });
            }
            return url;
        };
        try { return await Promise.any(urls.map(probar)); }
        catch (e) {
            if ((e.errors || []).some(x => x.desvinculado)) throw new Error('La compu ya no reconoce este celular. Desvinculalo y volvé a vincularlo');
            throw Object.assign(new Error('No encontré la compu. Fijate que LHGym esté abierto y que estés en el mismo wifi'), { sinConexion: true });
        }
    }

    // ── Datos locales ──
    const CLAVES = ['gym_data', 'gym_logs', 'gym_history', 'gym_config'];
    function docsLocales() {
        if (ponerIds(routineData)) saveRoutineStructure();
        return {
            rutina: JSON.parse(JSON.stringify(routineData)),
            personal: { gym_data: readJSON('gym_data', {}), gym_logs: readJSON('gym_logs', {}), gym_history: readJSON('gym_history', []), gym_config: readJSON('gym_config', {}) }
        };
    }
    // App recién instalada: nada propio que perder
    const sinUso = d => !Object.keys(d.personal.gym_logs).length && !d.personal.gym_history.length &&
        !Object.values(d.personal.gym_data).some(sd => sd && (sd.weight || sd.completed || sd.img || sd.notes));

    const ocupada = () => document.getElementById('workout-view').classList.contains('active') ||
        !!document.querySelector('#day-modal.open, #day-action-sheet.open, #confirm-modal.open, #edit-modal.open, .card.is-dragging');

    // ── Ventana para elegir ──
    function elegir(texto, opciones) {
        return new Promise(ok => {
            const fondo = document.createElement('div');
            fondo.id = 'sync-modal';
            fondo.innerHTML = '<div class="sync-box" role="dialog" aria-modal="true"><p></p></div>';
            fondo.querySelector('p').textContent = texto;
            opciones.forEach(([etiqueta, valor], i) => {
                const b = document.createElement('button');
                b.className = 'sync-btn' + (i === 0 ? ' fuerte' : '');
                b.textContent = etiqueta;
                b.onclick = () => { fondo.remove(); ok(valor); };
                fondo.firstChild.append(b);
            });
            document.body.append(fondo);
        });
    }

    // ── Sincronizar ──
    let enCurso = null, pospuesto = false, ultimoOk = 0;

    function sincronizar(op = {}) {
        if (enCurso) return enCurso;
        enCurso = correr(op).finally(() => { enCurso = null; pintarAjustes(); });
        return enCurso;
    }

    async function correr({ manual = false, preferencia = null }) {
        let v = leerVinculo();
        if (!v) return 'sin-vincular';
        if (ocupada()) return 'ocupada';
        if (manual) await permisoRed();
        const url = await encontrar(v);
        const clave = `${v.equipo}.${v.clave}`;
        const { revs, ips } = await pedir('GET', url + '/api/estado', { clave });
        v = { ...v, url, ips };

        const loc = docsLocales();
        const inicio = { rutina: hash(loc.rutina), personal: hash(loc.personal) };
        const accion = {};
        for (const d of ['rutina', 'personal']) accion[d] = decidir(revs[d], v.revs[d], inicio[d] === v.hashes[d]);

        // Si la app se cerró después de subir y antes de recibir la respuesta, la compu
        // tiene una revisión más pero la escribió este celular: no es un conflicto.
        for (const d of Object.keys(accion).filter(x => accion[x] === 'conflicto')) {
            const r = await pedir('GET', `${url}/api/doc/${d}`, { clave, ms: 60000 });
            const h = hash(d === 'personal' ? Object.fromEntries(CLAVES.map(k => [k, r.valor[k]])) : r.valor);
            if (h !== inicio[d] && h !== v.enviando?.[d]) continue;
            v.revs[d] = revs[d] = r.rev; v.hashes[d] = h;
            accion[d] = h === inicio[d] ? 'nada' : 'subir';
        }

        const choque = Object.keys(accion).filter(d => accion[d] === 'conflicto');
        if (choque.length) {
            let gana = preferencia || (sinUso(loc) ? 'compu' : null);
            if (!gana) {
                if (pospuesto && !manual) return 'pospuesto';
                const que = choque.length === 2 ? 'La rutina y los entrenamientos no son iguales' : choque[0] === 'rutina' ? 'La rutina no es igual' : 'Los entrenamientos no son iguales';
                gana = await elegir(`${que} en la compu y en el celular. ¿Qué dejo en los dos lados? Lo otro queda guardado en la compu, en Copias.`,
                    [['Lo del celular', 'celular'], ['Lo de la compu', 'compu'], ['Ahora no', null]]);
                if (!gana) { pospuesto = true; return 'pospuesto'; }
            }
            for (const d of choque) {
                accion[d] = gana === 'compu' ? 'bajar' : 'subir';
                if (gana === 'compu' && !sinUso(loc)) await pedir('POST', url + '/api/copia', { clave, body: { doc: d, valor: loc[d] }, ms: 60000 });
            }
        }

        const bajarR = accion.rutina === 'bajar', bajarP = accion.personal === 'bajar';
        if (bajarR || bajarP) {
            const [dr, dp] = await Promise.all([
                bajarR ? pedir('GET', url + '/api/doc/rutina', { clave, ms: 60000 }) : null,
                bajarP ? pedir('GET', url + '/api/doc/personal', { clave, ms: 60000 }) : null
            ]);
            // Mientras bajaba pudo cambiar algo acá: no se pisa, se reintenta después
            const ahora = docsLocales();
            if (ocupada() || hash(ahora.rutina) !== inicio.rutina || hash(ahora.personal) !== inicio.personal) return 'ocupada';
            const rutina = bajarR ? normalizeRoutine(dr.valor).days : loc.rutina;
            if (!rutina.length) throw new Error('La rutina de la compu está vacía');
            const { mapa, ...datos } = bajarP ? dp.valor : { ...loc.personal, mapa: mapaDe(loc.rutina) };
            const base = Object.fromEntries(CLAVES.map(k => [k, datos[k] ?? (k === 'gym_history' ? [] : {})]));
            const personal = acomodar(base, mapa, rutina);
            if (bajarR) { v.revs.rutina = dr.rev; v.hashes.rutina = hash(rutina); }
            // Si al acomodar cambió algo, queda como pendiente y se sube abajo
            if (bajarP) { v.revs.personal = dp.rev; v.hashes.personal = hash(base); }
            if (!writeKeysAtomically({ gym_routine_structure_v8: rutina, ...personal, gym_sync: v })) {
                throw new Error('No entra en la memoria del celular. Optimizá las fotos e intentá de nuevo');
            }
            revs.rutina = bajarR ? dr.rev : revs.rutina;
            revs.personal = bajarP ? dp.rev : revs.personal;
            routineData = rutina;
            // Backup viejo, sin historial: se arma con lo último de cada día
            if (bajarP && !personal.gym_history.length && Object.keys(personal.gym_logs).length) {
                localStorage.removeItem('gym_history');
                seedHistoryIfMissing();
            }
            renderDashboard();
        }

        const fin = docsLocales();
        for (const d of ['rutina', 'personal']) {
            const h = hash(fin[d]);
            if (v.revs[d] === revs[d] && v.hashes[d] === h && revs[d]) continue;
            const valor = d === 'personal' ? { ...fin.personal, mapa: mapaDe(fin.rutina) } : fin.rutina;
            v.enviando = { ...v.enviando, [d]: h };
            guardarVinculo(v);
            const r = await pedir('PUT', `${url}/api/doc/${d}`, { clave, body: { baseRev: revs[d], valor }, ms: 60000 });
            v.revs[d] = r.rev; v.hashes[d] = h;
            guardarVinculo(v); // por si se corta antes del segundo
        }
        v.ultima = new Date().toISOString();
        guardarVinculo(v);
        ultimoOk = Date.now(); pospuesto = false;
        if (bajarP) { showToast('✓ Datos traídos de la compu'); setTimeout(() => location.reload(), 900); }
        else if (bajarR) showToast('✓ Rutina actualizada desde la compu', 3000);
        return 'ok';
    }

    // Automática: en silencio si no encuentra la compu (es lo normal fuera de casa)
    let tPronto = null;
    function pronto(ms = 2500) {
        if (!leerVinculo()) return;
        clearTimeout(tPronto);
        tPronto = setTimeout(async () => {
            if (document.visibilityState !== 'visible') return;
            if (Date.now() - ultimoOk < 15000) {
                const v = leerVinculo(), d = docsLocales();
                if (v && hash(d.rutina) === v.hashes.rutina && hash(d.personal) === v.hashes.personal) return;
            }
            try { await sincronizar(); } catch (e) { if (!e.sinConexion) console.warn('Sincronización', e); }
        }, ms);
    }

    async function vincular(direccion, codigo) {
        let dir = direccion.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
        if (!/^[\w.-]+(:\d+)?$/.test(dir)) throw new Error('Revisá la dirección. Es algo como 192.168.0.10:8090');
        if (!/:\d+$/.test(dir)) dir += ':8090';
        if (!/^\d{6}$/.test(codigo.trim())) throw new Error('El código tiene 6 números');
        await permisoRed();
        const url = 'http://' + dir;
        let r;
        try { r = await pedir('POST', url + '/api/vincular', { body: { codigo: codigo.trim(), nombre: nativa ? 'Celular' : 'Navegador' }, ms: 12000 }); }
        catch (e) {
            if (e.estado) throw e;
            const motivo = [e.code, e.message].filter(Boolean).join(': ').slice(0, 160);
            throw new Error(`No encontré la compu en ${dir}. Fijate que LHGym esté abierto y que estés en el mismo wifi. Motivo: ${motivo || 'desconocido'}`);
        }
        guardarVinculo({ url, ips: [], id: r.id, equipo: r.equipo, clave: r.clave, compu: r.compu, revs: { rutina: null, personal: null }, hashes: {}, ultima: null });
    }

    // ── Ajustes > Computadora ──
    function pintarAjustes() {
        const caja = document.getElementById('sync-settings');
        if (!caja) return;
        document.getElementById('sync-section').style.display = '';
        const v = leerVinculo();
        const boton = (txt, fn) => {
            const b = document.createElement('button');
            b.className = 'add-ex-btn'; b.style.cssText = 'width:100%; margin-bottom:10px;'; b.textContent = txt;
            b.onclick = async () => {
                b.disabled = true;
                try { await fn(); } catch (e) { showToast(e.message, 12000); } finally { b.disabled = false; }
            };
            return b;
        };
        const campo = (id, etiqueta, ph, valor = '') => {
            const l = document.createElement('label');
            l.className = 'sync-campo'; l.textContent = etiqueta;
            const i = document.createElement('input');
            Object.assign(i, { id, placeholder: ph, value: valor, autocomplete: 'off', inputMode: id === 'sync-codigo' ? 'numeric' : 'url' });
            l.append(i);
            return l;
        };
        const val = id => document.getElementById(id).value;
        const mostrar = r => {
            if (r === 'ok') showToast('✓ Sincronizado con la compu');
            if (r === 'ocupada') showToast('Cerrá lo que tenés abierto y probá de nuevo', 3500);
        };
        caja.replaceChildren();
        const txt = document.createElement('p');
        txt.className = 'sync-texto';
        caja.append(txt);
        if (!v) {
            txt.textContent = 'Guardá una copia de todo en tu compu y armá las rutinas desde ahí. Abrí LHGym en la compu, entrá a Celular y generá un código.';
            caja.append(campo('sync-dir', 'Dirección', '192.168.0.10:8090'), campo('sync-codigo', 'Código', '000000'),
                boton('Vincular', async () => {
                    await vincular(val('sync-dir'), val('sync-codigo'));
                    pintarAjustes();
                    mostrar(await sincronizar({ manual: true }));
                }));
            return;
        }
        const ult = v.ultima ? new Date(v.ultima).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'nunca';
        txt.textContent = `Vinculado con ${v.compu}. Última sincronización: ${ult}. Se hace sola cuando abrís la app en el mismo wifi que la compu.`;
        caja.append(
            boton('⟳ Sincronizar ahora', async () => mostrar(await sincronizar({ manual: true }))),
            campo('sync-dir', 'Dirección de la compu', '192.168.0.10:8090', v.url.replace('http://', '')),
            boton('Cambiar dirección', async () => {
                let dir = val('sync-dir').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
                if (!/^[\w.-]+(:\d+)?$/.test(dir)) throw new Error('Revisá la dirección. Es algo como 192.168.0.10:8090');
                if (!/:\d+$/.test(dir)) dir += ':8090';
                guardarVinculo({ ...leerVinculo(), url: 'http://' + dir });
                mostrar(await sincronizar({ manual: true }));
            }),
            boton('Desvincular', async () => confirmModal('¿Dejar de sincronizar con la compu? No se borra nada de ningún lado.', () => { localStorage.removeItem('gym_sync'); pintarAjustes(); })));
    }

    raiz.LHSync = { sincronizar, pronto, vincular, pintarAjustes };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pronto(800); });
})(typeof window !== 'undefined' ? window : globalThis);
