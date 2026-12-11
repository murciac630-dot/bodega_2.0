import { readFileSync } from 'node:fs';

const envFile = new URL('../.env.production', import.meta.url);
let fileEnv = {};
try {
  fileEnv = Object.fromEntries(
    readFileSync(envFile, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#') && line.includes('='))
      .map((line) => {
        const index = line.indexOf('=');
        return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
      })
  );
} catch {
  // In CI, variables can also be supplied through the environment.
}

const getValue = (key) => process.env[key] || fileEnv[key] || '';
const required = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID', 'VITE_FIRESTORE_APP_ID'];
const missing = required.filter((key) => !getValue(key));
if (missing.length) {
  console.error(`Faltan variables de Firebase para despliegue: ${missing.join(', ')}`);
  process.exit(1);
}
if (getValue('VITE_FIREBASE_PROJECT_ID') !== 'bodega-2-6e45e') {
  console.error('VITE_FIREBASE_PROJECT_ID no coincide con bodega-2-6e45e.');
  process.exit(1);
}
if (getValue('VITE_FIRESTORE_APP_ID') !== 'fercofarma-erp-staging') {
  console.error('El despliegue de prueba debe usar VITE_FIRESTORE_APP_ID=fercofarma-erp-staging.');
  process.exit(1);
}
console.log('Configuracion Firebase valida: proyecto bodega-2-6e45e; namespace fercofarma-erp-staging.');
