'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { syncLiveFromDane, SIPSA_URL } = require('./lib/sync');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'data');
const SNAPSHOT_PATH = path.join(DATA_DIR, 'sipsa_snapshot.json');

// Variables de entorno opcionales para despliegue en la nube
const ADMIN_SYNC_TOKEN = (process.env.ADMIN_SYNC_TOKEN || '').trim();
const AUTO_SYNC_ENABLED = process.env.DISABLE_AUTO_SYNC !== '1';
const AUTO_SYNC_MAX_AGE_HOURS = Number(process.env.AUTO_SYNC_MAX_AGE_HOURS) || 20;
const AUTO_SYNC_BOGOTA_HOUR = Number(process.env.AUTO_SYNC_HOUR) || 14; // 2:35 p. m. hora Colombia
const AUTO_SYNC_BOGOTA_MIN = Number(process.env.AUTO_SYNC_MINUTE) || 35;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.json', '.webmanifest', '.svg']);

let syncState = {
  inProgress: false,
  lastAttempt: null,
  lastSuccess: null,
  lastError: null,
  lastAutoDateBogota: null,
  autoSyncEnabled: AUTO_SYNC_ENABLED,
  nextScheduledNote: AUTO_SYNC_ENABLED
    ? `L–V ${String(AUTO_SYNC_BOGOTA_HOUR).padStart(2, '0')}:${String(AUTO_SYNC_BOGOTA_MIN).padStart(2, '0')} hora Colombia`
    : 'Desactivado (DISABLE_AUTO_SYNC=1)',
};

function getBogotaParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    weekday: map.weekday, // Mon..Sun
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
  };
}

function readMetaFromSnapshot() {
  try {
    if (!fs.existsSync(SNAPSHOT_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
    return {
      syncedAt: raw.syncedAt,
      weeklyDate: raw.weekly?.latestDate || null,
      dailyDate: raw.daily?.latestDate || null,
      plazasCount: raw.weekly?.plazas?.length || 0,
      weeklyProductsCount: raw.weekly?.products?.length || 0,
      weeklyWeeksCount: raw.weekly?.dates?.length || 0,
      citiesCount: raw.daily?.cities?.length || 0,
      dailyProductsCount: raw.daily?.products?.length || 0,
      dailyDaysCount: raw.daily?.dates?.length || 0,
      source: raw.source,
    };
  } catch (_) {
    return null;
  }
}

async function runSync(trigger = 'manual') {
  if (syncState.inProgress) {
    return { ok: false, busy: true, message: 'Ya hay una sincronización en curso con el DANE.' };
  }
  syncState.inProgress = true;
  syncState.lastAttempt = new Date().toISOString();
  syncState.lastError = null;
  console.log(`[SIPSA] Iniciando sincronización (${trigger})...`);

  try {
    const tempDir = path.join(DATA_DIR, '_tmp');
    const result = await syncLiveFromDane(DATA_DIR, tempDir);
    syncState.inProgress = false;
    syncState.lastSuccess = new Date().toISOString();
    syncState.lastAutoDateBogota = getBogotaParts().dateStr;
    console.log(
      `[SIPSA] OK (${trigger}) · Diario: ${result.snapshot.daily.latestDate} · Semanal: ${result.snapshot.weekly.latestDate} (${(
        result.sizeBytes /
        1024 /
        1024
      ).toFixed(2)} MB)`
    );
    return {
      ok: true,
      message: 'Precios actualizados desde el Web Service oficial DANE SIPSA.',
      snapshot: {
        syncedAt: result.snapshot.syncedAt,
        weeklyDate: result.snapshot.weekly.latestDate,
        dailyDate: result.snapshot.daily.latestDate,
        plazasCount: result.snapshot.weekly.plazas.length,
        weeklyProductsCount: result.snapshot.weekly.products.length,
        citiesCount: result.snapshot.daily.cities.length,
        dailyProductsCount: result.snapshot.daily.products.length,
        sizeBytes: result.sizeBytes,
      },
    };
  } catch (err) {
    syncState.inProgress = false;
    syncState.lastError = err.message;
    console.error(`[SIPSA] Error (${trigger}):`, err.message);
    return {
      ok: false,
      busy: false,
      message: `No se pudo sincronizar con el DANE: ${err.message}`,
    };
  }
}

function startAutoSyncScheduler() {
  if (!AUTO_SYNC_ENABLED) return;

  // Chequeo cada 15 minutos si es día hábil después de las 2:35 p. m. hora Colombia
  setInterval(() => {
    const now = getBogotaParts();
    const isWeekday = !['Sat', 'Sun'].includes(now.weekday);
    const pastPublishTime =
      now.hour > AUTO_SYNC_BOGOTA_HOUR ||
      (now.hour === AUTO_SYNC_BOGOTA_HOUR && now.minute >= AUTO_SYNC_BOGOTA_MIN);

    if (isWeekday && pastPublishTime && syncState.lastAutoDateBogota !== now.dateStr) {
      runSync('auto-diario');
    }
  }, 15 * 60 * 1000).unref();

  // Chequeo inicial: solo si el snapshot no existe o es más viejo que AUTO_SYNC_MAX_AGE_HOURS
  const meta = readMetaFromSnapshot();
  if (!meta || !meta.syncedAt) {
    setTimeout(() => runSync('auto-inicial'), 3000).unref();
    return;
  }
  const ageHours = (Date.now() - Date.parse(meta.syncedAt)) / (1000 * 60 * 60);
  if (ageHours >= AUTO_SYNC_MAX_AGE_HOURS) {
    setTimeout(() => runSync('auto-startup-vencido'), 5000).unref();
  }
}

function sendJson(req, res, status, data) {
  const raw = Buffer.from(JSON.stringify(data), 'utf8');
  const acceptGzip = (req.headers['accept-encoding'] || '').includes('gzip');
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
  if (acceptGzip && raw.length > 1024) {
    zlib.gzip(raw, (err, zipped) => {
      if (err) {
        res.writeHead(status, headers);
        return res.end(raw);
      }
      res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip' });
      res.end(zipped);
    });
  } else {
    res.writeHead(status, headers);
    res.end(raw);
  }
}

function sendFileWithOptionalGzip(req, res, fullPath, ext, cacheControl) {
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const acceptGzip = (req.headers['accept-encoding'] || '').includes('gzip');
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
  if (acceptGzip && COMPRESSIBLE_EXTS.has(ext)) {
    res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    fs.createReadStream(fullPath).pipe(zlib.createGzip()).pipe(res);
  } else {
    res.writeHead(200, headers);
    fs.createReadStream(fullPath).pipe(res);
  }
}

function serveStatic(req, res, reqPath) {
  const cleanPath = decodeURIComponent((reqPath || '/').split('?')[0]);
  const relative = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  const fullPath = path.resolve(ROOT_DIR, relative);

  if (!fullPath.startsWith(ROOT_DIR + path.sep) && fullPath !== ROOT_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Acceso denegado');
  }

  // No exponer archivos internos ni carpetas ocultas
  if (
    relative.startsWith('data/_tmp') ||
    relative.startsWith('.github') ||
    relative === 'server.js' ||
    relative.startsWith('lib/')
  ) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('No encontrado');
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('No encontrado');
    }
    const ext = path.extname(fullPath).toLowerCase();
    const cache = ext === '.json' || ext === '.js' ? 'no-cache' : 'public, max-age=300';
    sendFileWithOptionalGzip(req, res, fullPath, ext, cache);
  });
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health' && req.method === 'GET') {
    return sendJson(req, res, 200, { ok: true, uptimeSec: Math.round(process.uptime()) });
  }

  if (urlPath === '/api/data' && req.method === 'GET') {
    if (!fs.existsSync(SNAPSHOT_PATH)) {
      return sendJson(req, res, 404, { error: 'Aún no existe snapshot local de SIPSA.' });
    }
    return sendFileWithOptionalGzip(req, res, SNAPSHOT_PATH, '.json', 'no-cache');
  }

  if (urlPath === '/api/sync-status' && req.method === 'GET') {
    return sendJson(req, res, 200, {
      ...syncState,
      tokenRequired: Boolean(ADMIN_SYNC_TOKEN),
      sourceUrl: SIPSA_URL,
      snapshot: readMetaFromSnapshot(),
    });
  }

  if (urlPath === '/api/refresh' && req.method === 'POST') {
    if (ADMIN_SYNC_TOKEN) {
      const provided = (
        req.headers['x-sync-token'] ||
        (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
      ).trim();
      if (provided !== ADMIN_SYNC_TOKEN) {
        return sendJson(req, res, 401, {
          ok: false,
          message: 'Token requerido para sincronización manual en este servidor.',
        });
      }
    }

    const result = await runSync('manual');
    const code = result.ok ? 200 : result.busy ? 409 : 502;
    return sendJson(req, res, code, { ...result, state: syncState });
  }

  serveStatic(req, res, urlPath);
});

server.listen(PORT, HOST, () => {
  const meta = readMetaFromSnapshot();
  console.log('');
  console.log('  ================================================');
  console.log('   PrecioPlaza - Canasta Familiar en Vivo (SIPSA)');
  console.log('  ================================================');
  console.log(`   Escuchando en:     http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (meta) {
    console.log(
      `   Plazas reales:     ${meta.plazasCount} (${meta.weeklyWeeksCount} sem., corte ${meta.weeklyDate})`
    );
    console.log(
      `   Diario ciudades:   ${meta.citiesCount} (${meta.dailyDaysCount} días, corte ${meta.dailyDate})`
    );
  }
  console.log(`   Auto-sync DANE:    ${syncState.nextScheduledNote}`);
  console.log(`   Token manual:      ${ADMIN_SYNC_TOKEN ? 'Protegido (ADMIN_SYNC_TOKEN)' : 'Abierto (local)'}`);
  console.log('');
  startAutoSyncScheduler();
});
