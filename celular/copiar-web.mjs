// Copia la app web (la misma de la página) adentro del proyecto Android.
import fs from 'node:fs';
import path from 'node:path';
const aqui = import.meta.dirname, www = path.join(aqui, 'www');
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www);
for (const f of ['index.html', 'sync.js', 'manifest.json', 'icon.png', 'pelota.png']) fs.copyFileSync(path.join(aqui, '..', f), path.join(www, f));
