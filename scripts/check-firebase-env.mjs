import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const firebaseJsPath = join(rootDir, 'src', 'firebase.js');
const firebaseSource = readFileSync(firebaseJsPath, 'utf8');

const extractDefault = (key) => {
  const regex = new RegExp(`${key}:\\s*env\\.VITE_FIREBASE_[A-Z_]+\\s*\\|\\|\\s*'([^']*)'`);
  const match = firebaseSource.match(regex);
  return match ? match[1] : '';
};

const envFile = join(rootDir, '.env.production');
let fileEnv = {};
if (existsSync(envFile)) {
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
}

const resolveValue = (envKey, configKey) =>
  process.env[envKey] || fileEnv[envKey] || extractDefault(configKey);

const requiredKeys = [
  ['VITE_FIREBASE_API_KEY', 'apiKey'],
  ['VITE_FIREBASE_AUTH_DOMAIN', 'authDomain'],
  ['VITE_FIREBASE_PROJECT_ID', 'projectId'],
  ['VITE_FIREBASE_STORAGE_BUCKET', 'storageBucket'],
  ['VITE_FIREBASE_MESSAGING_SENDER_ID', 'messagingSenderId'],
  ['VITE_FIREBASE_APP_ID', 'appId']
];

const missing = requiredKeys.filter(([envKey, configKey]) => !resolveValue(envKey, configKey));
if (missing.length > 0) {
  console.error(`Faltan valores Firebase obligatorios: ${missing.map(([k]) => k).join(', ')}`);
  process.exit(1);
}

const projectId = resolveValue('VITE_FIREBASE_PROJECT_ID', 'projectId');
if (projectId !== 'bodega-2-6e45e') {
  console.error(`El projectId configurado (${projectId}) no coincide con bodega-2-6e45e.`);
  process.exit(1);
}

const walkFiles = (dir) => {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
};

const filesToScan = [...walkFiles(join(rootDir, 'src')), join(rootDir, 'firestore.rules')];
const forbiddenPatterns = ['fercofarma-erp-staging', 'logo.jpg'];

for (const filePath of filesToScan) {
  const content = readFileSync(filePath, 'utf8');
  for (const pattern of forbiddenPatterns) {
    if (content.includes(pattern)) {
      console.error(`Referencia heredada no permitida (${pattern}) encontrada en ${filePath}`);
      process.exit(1);
    }
  }
}

console.log(`Configuración Firebase verificada para producción: proyecto ${projectId} (colecciones raíz de Firestore).`);
