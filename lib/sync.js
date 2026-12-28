'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');

const SIPSA_URL = 'https://appweb.dane.gov.co/sipsaWS/SrvSipsaUpraBeanService';
const SOAP_HEADERS = {
  'Content-Type': 'application/soap+xml; charset=utf-8',
  'User-Agent': 'Mozilla/5.0 (compatible; PrecioPlaza/1.0; +https://danilo1769.github.io/Precios-mayorista/)',
  Accept: 'application/soap+xml, text/xml, */*',
  Connection: 'close',
};

function makeEnvelope(operation) {
  return `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ser="http://servicios.sipsa.co.gov.dane/"><soap:Header/><soap:Body><ser:${operation}/></soap:Body></soap:Envelope>`;
}

// Normaliza nombres de ciudad para unificar variantes del DANE (p. ej. CÚCUTA vs SAN JOSÉ DE CÚCUTA)
function normalizeCityName(name) {
  const raw = (name || '').trim();
  const upper = raw.toUpperCase();
  if (upper === 'SAN JOSÉ DE CÚCUTA' || upper === 'CÚCUTA') return 'Cúcuta';
  if (upper === 'BOGOTÁ, D.C.') return 'Bogotá, D.C.';
  if (upper === 'CARTAGENA DE INDIAS') return 'Cartagena';
  // Convierte "MEDELLÍN" -> "Medellín" respetando tildes
  return raw
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => {
      if (i > 0 && ['de', 'del', 'la', 'las', 'los', 'y'].includes(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

function extractCityFromPlaza(plazaName) {
  if (!plazaName) return 'Otra';
  if (plazaName.startsWith('Bogotá, D.C.')) return 'Bogotá, D.C.';
  const commaIdx = plazaName.indexOf(',');
  if (commaIdx > 0) return plazaName.slice(0, commaIdx).trim();
  const parenIdx = plazaName.indexOf('(');
  if (parenIdx > 0) return plazaName.slice(0, parenIdx).trim();
  return plazaName.trim();
}

// Clasificador preciso de los 351 productos de la canasta familiar colombiana
function classifyProduct(rawName) {
  const n = (rawName || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Excepciones importantes primero
  if (n.includes('tomate de arbol')) return 'frutas';
  if (n.includes('frijol verde') || n.includes('arveja verde en vaina') || n.includes('haba verde')) return 'verduras';
  if (n.includes('arveja enlatada') || n.includes('frijol enlatado') || n.includes('maiz enlatado')) return 'granos';
  if (n.includes('arveja') && n.includes('seca')) return 'granos';
  if (n.includes('maiz') && (n.includes('trillado') || n.includes('cascara') || n.includes('pira') || n.includes('retrillado'))) return 'granos';
  if (n.includes('harina') || n.includes('fecula') || n.includes('cuchuco') || n.includes('avena')) return 'granos';
  if (n.includes('salsa de tomate') || n.includes('jugo ') || n.includes('bocadillo veleno')) return 'procesados';

  // Tubérculos, raíces y plátanos
  if (
    /\b(papa|platano|yuca|arracacha|name|ulluco)\b/.test(n)
  ) {
    return 'tuberculos';
  }

  // Frutas
  if (
    /\b(aguacate|arandano|badea|banano|borojo|breva|ciruela|coco|curuba|durazno|feijoa|fresa|granadilla|guanabana|guayaba|gulupa|higo|kiwi|limon|lulo|mandarina|mango|manzana|maracuya|melon|mora|naranja|papaya|patilla|pera|pina|pitahaya|tangelo|uchuva|uva|zapote)\b/.test(n)
  ) {
    return 'frutas';
  }

  // Verduras y hortalizas
  if (
    /\b(acelga|ahuyama|ahuyamin|ajo|aji|apio|arveja verde|berenjena|brocoli|calabacin|calabaza|cebolla|cebollin|chocolo|cidra|cilantro|coles|coliflor|espinaca|habichuela|lechuga|pepino|perejil|pimenton|rabano|remolacha|repollo|tomate|zanahoria)\b/.test(n)
  ) {
    return 'verduras';
  }

  // Huevos y lácteos
  if (/\b(huevo|queso|leche|cuajada)\b/.test(n)) return 'lacteos';

  // Carnes, pollo, pescados y mariscos
  if (
    /\b(carne|pollo|pechuga|pierna|muslo|alas|menudencias|rabadillas|tocineta|tocino|bagre|basa|blanquillo|bocachico|cachama|calamar|camaron|capaz|cazuela|corvina|langostino|merluza|mojarra|nicuro|palmitos|pargo|pescado|robalo|salmon|sardinas|sierra|tilapia|toyo|trucha|almejas|atun)\b/.test(n)
  ) {
    return 'proteinas';
  }

  // Granos, abarrotes y básicos de despensa
  if (
    /\b(arroz|frijol|lenteja|garbanzo|arveja|azucar|panela|aceite|sal|pastas?|cafe|chocolate|manteca|margarina)\b/.test(n)
  ) {
    return 'granos';
  }

  return 'procesados';
}

function decodeXmlEntities(str) {
  if (!str || str.indexOf('&') === -1) return str;
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function getTagValue(block, tag) {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const i = block.indexOf(open);
  if (i === -1) return '';
  const start = i + open.length;
  const j = block.indexOf(close, start);
  if (j === -1) return '';
  return decodeXmlEntities(block.slice(start, j).trim());
}

// Descarga SOAP 1.2 con streaming a archivo temporal para bajo consumo de RAM
function downloadSoapToFile(operation, destPath, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(makeEnvelope(operation), 'utf8');
    const urlObj = new URL(SIPSA_URL);
    const req = https.request(
      {
        hostname: urlObj.hostname,
        path: urlObj.pathname,
        method: 'POST',
        headers: {
          ...SOAP_HEADERS,
          'Content-Length': payload.length,
        },
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`DANE SIPSA respondió HTTP ${res.statusCode} en ${operation}`));
        }
        const out = fs.createWriteStream(destPath);
        let bytes = 0;
        res.on('data', (chunk) => {
          bytes += chunk.length;
        });
        res.pipe(out);
        out.on('finish', () => out.close(() => resolve(bytes)));
        out.on('error', (err) => {
          fs.unlink(destPath, () => {});
          reject(err);
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Tiempo de espera agotado al consultar ${operation}`));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

// Iterador streaming de bloques <return>...</return> desde archivo XML
function streamXmlReturns(filePath, onRecord) {
  return new Promise((resolve, reject) => {
    let carry = '';
    const stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 256 * 1024 });
    stream.on('data', (chunk) => {
      carry += chunk;
      let startIdx = carry.indexOf('<return>');
      while (startIdx !== -1) {
        const endIdx = carry.indexOf('</return>', startIdx + 8);
        if (endIdx === -1) break;
        const block = carry.slice(startIdx + 8, endIdx);
        onRecord(block);
        carry = carry.slice(endIdx + 9);
        startIdx = carry.indexOf('<return>');
      }
      // Si no hay <return>, descartar basura previa para no crecer carry
      if (startIdx === -1 && carry.length > 1024) {
        carry = carry.slice(-16);
      }
    });
    stream.on('end', resolve);
    stream.on('error', reject);
  });
}

async function parseWeeklyXml(filePath, maxWeeks = 14) {
  // Paso 1: recolectar fechas únicas y registros
  const allDatesSet = new Set();
  const rawRecords = [];

  await streamXmlReturns(filePath, (block) => {
    const fecha = getTagValue(block, 'fechaIni').slice(0, 10);
    if (!fecha) return;
    allDatesSet.add(fecha);
    const artiNombre = getTagValue(block, 'artiNombre');
    const fuenNombre = getTagValue(block, 'fuenNombre');
    const min = Math.round(Number(getTagValue(block, 'minimoKg')) || 0);
    const avg = Math.round(Number(getTagValue(block, 'promedioKg')) || 0);
    const max = Math.round(Number(getTagValue(block, 'maximoKg')) || 0);
    if (!artiNombre || !fuenNombre || avg <= 0) return;
    rawRecords.push([fecha, fuenNombre, artiNombre, min, avg, max]);
  });

  const sortedDates = Array.from(allDatesSet).sort();
  const weekDates = sortedDates.slice(-maxWeeks);
  const dateIndex = new Map(weekDates.map((d, i) => [d, i]));
  const latestWeek = weekDates[weekDates.length - 1] || null;
  const prevWeek = weekDates.length > 1 ? weekDates[weekDates.length - 2] : null;

  const plazaSet = new Set();
  const productSet = new Set();
  // Map: plazaIdx -> Map: prodIdx -> { min, avg, max, hist: [] }
  const plazaList = [];
  const plazaMap = new Map();
  const productList = [];
  const productMap = new Map();
  const matrix = new Map(); // `${pIdx}:${aIdx}` -> { latestIdx, min, avg, max, hist }

  for (const [fecha, fuenNombre, artiNombre, min, avg, max] of rawRecords) {
    const dIdx = dateIndex.get(fecha);
    if (dIdx === undefined) continue;

    let pIdx = plazaMap.get(fuenNombre);
    if (pIdx === undefined) {
      pIdx = plazaList.length;
      plazaMap.set(fuenNombre, pIdx);
      plazaList.push({
        id: pIdx,
        name: fuenNombre,
        city: extractCityFromPlaza(fuenNombre),
        count: 0,
      });
    }

    let aIdx = productMap.get(artiNombre);
    if (aIdx === undefined) {
      aIdx = productList.length;
      productMap.set(artiNombre, aIdx);
      productList.push({
        id: aIdx,
        name: artiNombre,
        cat: classifyProduct(artiNombre),
      });
    }

    const key = `${pIdx}:${aIdx}`;
    let entry = matrix.get(key);
    if (!entry) {
      entry = {
        p: pIdx,
        a: aIdx,
        hist: new Array(weekDates.length).fill(null),
        min: 0,
        max: 0,
        avg: 0,
        lastIdx: -1,
      };
      matrix.set(key, entry);
    }
    entry.hist[dIdx] = avg;
    if (dIdx >= entry.lastIdx) {
      entry.lastIdx = dIdx;
      entry.min = min || avg;
      entry.avg = avg;
      entry.max = max || avg;
    }
  }

  // Solo incluir registros con dato en las últimas 2 semanas para que el tablero sea fresco
  const minFreshIdx = Math.max(0, weekDates.length - 2);
  const rows = [];
  const plazaCounts = new Array(plazaList.length).fill(0);

  for (const entry of matrix.values()) {
    if (entry.lastIdx < minFreshIdx) continue;
    // Buscar último valor anterior para variación semanal real
    let prev = null;
    for (let i = entry.lastIdx - 1; i >= 0; i--) {
      if (entry.hist[i] !== null) {
        prev = entry.hist[i];
        break;
      }
    }
    // [plazaId, prodId, avg, min, max, prevAvg, lastDateIdx, histArray]
    rows.push([
      entry.p,
      entry.a,
      entry.avg,
      entry.min,
      entry.max,
      prev,
      entry.lastIdx,
      entry.hist,
    ]);
    plazaCounts[entry.p]++;
  }

  plazaList.forEach((pl, i) => {
    pl.count = plazaCounts[i];
  });

  // Ordenar plazas: primero las grandes centrales de abastos conocidas / más productos
  const priorityTerms = [
    'Corabastos',
    'Central Mayorista de Antioquia',
    'Santa Elena',
    'Cavasa',
    'Centroabastos',
    'Barranquillita',
    'Bazurto',
    'Mercasa',
    'Cenabastos',
    'Plaza La 21',
    'Mercar',
    'Centro Galerías',
    'Surabastos',
    'CAV',
    'Paloquemao',
    'Plaza Minorista',
  ];
  const scoredPlazas = plazaList
    .filter((pl) => pl.count > 0)
    .map((pl) => {
      const pScore = priorityTerms.findIndex((t) => pl.name.includes(t));
      return {
        ...pl,
        _rank: pScore === -1 ? 999 : pScore,
      };
    })
    .sort((a, b) => {
      if (a._rank !== b._rank) return a._rank - b._rank;
      return b.count - a.count;
    })
    .map(({ _rank, ...rest }) => rest);

  // Remap plaza indices to match sorted order
  const oldToNewPlaza = new Map();
  scoredPlazas.forEach((pl, newIdx) => {
    oldToNewPlaza.set(pl.id, newIdx);
    pl.id = newIdx;
  });

  for (const r of rows) {
    r[0] = oldToNewPlaza.get(r[0]);
  }

  // Sort product list alphabetically by Spanish locale
  const sortedProds = [...productList].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const oldToNewProd = new Map();
  sortedProds.forEach((pr, newIdx) => {
    oldToNewProd.set(pr.id, newIdx);
    pr.id = newIdx;
  });
  for (const r of rows) {
    r[1] = oldToNewProd.get(r[1]);
  }

  // Count how many plazas carry each product (latest)
  return {
    latestDate: latestWeek,
    prevDate: prevWeek,
    dates: weekDates,
    plazas: scoredPlazas,
    products: sortedProds,
    // Row format: [plazaId, productId, avg, min, max, prevAvg, lastDateIdx, hist]
    rows,
  };
}

async function parseDailyXml(filePath, maxDays = 32) {
  // Paso 1: quedarnos solo con los registros de los últimos ~60 días calendario para ahorrar memoria
  const allDatesSet = new Set();
  const cutoffDate = new Date();
  // También soportar descarga con más margen si los datos tienen varios meses
  cutoffDate.setDate(cutoffDate.getDate() - 180);
  const cutoffStr = cutoffDate.toISOString().slice(0, 10);

  // Guardaremos registros recientes; si por reloj estuvieran más lejos, hacemos fallback
  const recent = [];
  let maxSeenDate = '';

  await streamXmlReturns(filePath, (block) => {
    const fecha = getTagValue(block, 'fechaCaptura').slice(0, 10);
    if (!fecha) return;
    if (fecha > maxSeenDate) maxSeenDate = fecha;
    if (fecha < cutoffStr) return;
    const ciudadRaw = getTagValue(block, 'ciudad');
    const producto = getTagValue(block, 'producto');
    const precio = Math.round(Number(getTagValue(block, 'precioPromedio')) || 0);
    if (!ciudadRaw || !producto || precio <= 0) return;
    allDatesSet.add(fecha);
    recent.push([fecha, normalizeCityName(ciudadRaw), producto.replace(/\*+/g, '').trim(), precio]);
  });

  // Si por algún motivo cutoffStr filtró todo, re-escanear últimos maxDays
  const sortedDates = Array.from(allDatesSet).sort();
  const dayDates = sortedDates.slice(-maxDays);
  const dateIndex = new Map(dayDates.map((d, i) => [d, i]));

  const cityList = [];
  const cityMap = new Map();
  const prodList = [];
  const prodMap = new Map();
  const matrix = new Map();

  for (const [fecha, city, prod, precio] of recent) {
    const dIdx = dateIndex.get(fecha);
    if (dIdx === undefined) continue;

    let cIdx = cityMap.get(city);
    if (cIdx === undefined) {
      cIdx = cityList.length;
      cityMap.set(city, cIdx);
      cityList.push({ id: cIdx, name: city, count: 0 });
    }

    let aIdx = prodMap.get(prod);
    if (aIdx === undefined) {
      aIdx = prodList.length;
      prodMap.set(prod, aIdx);
      prodList.push({ id: aIdx, name: prod, cat: classifyProduct(prod) });
    }

    const key = `${cIdx}:${aIdx}`;
    let entry = matrix.get(key);
    if (!entry) {
      entry = {
        c: cIdx,
        a: aIdx,
        hist: new Array(dayDates.length).fill(null),
        lastIdx: -1,
        avg: 0,
      };
      matrix.set(key, entry);
    }
    // Si hay duplicado por unificación (p. ej. Cúcuta), quedarse con promedio o el más reciente
    entry.hist[dIdx] = entry.hist[dIdx] === null ? precio : Math.round((entry.hist[dIdx] + precio) / 2);
    if (dIdx >= entry.lastIdx) {
      entry.lastIdx = dIdx;
      entry.avg = entry.hist[dIdx];
    }
  }

  const rows = [];
  const cityCounts = new Array(cityList.length).fill(0);

  for (const entry of matrix.values()) {
    let prev = null;
    for (let i = entry.lastIdx - 1; i >= 0; i--) {
      if (entry.hist[i] !== null) {
        prev = entry.hist[i];
        break;
      }
    }
    let prevWeek = null;
    const wkIdx = entry.lastIdx - 5; // ~5 días hábiles antes
    for (let i = wkIdx; i >= 0; i--) {
      if (entry.hist[i] !== null) {
        prevWeek = entry.hist[i];
        break;
      }
    }
    rows.push([entry.c, entry.a, entry.avg, prev, prevWeek, entry.lastIdx, entry.hist]);
    cityCounts[entry.c]++;
  }

  cityList.forEach((c, i) => {
    c.count = cityCounts[i];
  });

  // Ordenar ciudades por importancia / cobertura
  const priorityCities = ['Bogotá, D.C.', 'Medellín', 'Cali', 'Barranquilla', 'Bucaramanga', 'Cartagena', 'Pereira', 'Cúcuta'];
  const sortedCities = cityList
    .filter((c) => c.count > 0)
    .map((c) => ({ ...c, _rank: priorityCities.indexOf(c.name) === -1 ? 99 : priorityCities.indexOf(c.name) }))
    .sort((a, b) => (a._rank !== b._rank ? a._rank - b._rank : b.count - a.count))
    .map(({ _rank, ...rest }) => rest);

  const oldToNewCity = new Map();
  sortedCities.forEach((c, idx) => {
    oldToNewCity.set(c.id, idx);
    c.id = idx;
  });
  for (const r of rows) r[0] = oldToNewCity.get(r[0]);

  const sortedProds = [...prodList].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const oldToNewProd = new Map();
  sortedProds.forEach((p, idx) => {
    oldToNewProd.set(p.id, idx);
    p.id = idx;
  });
  for (const r of rows) r[1] = oldToNewProd.get(r[1]);

  return {
    latestDate: dayDates[dayDates.length - 1] || maxSeenDate || null,
    dates: dayDates,
    cities: sortedCities,
    products: sortedProds,
    // Row format: [cityId, productId, avg, prevDayAvg, prevWeekAvg, lastDateIdx, hist]
    rows,
  };
}

function writeSnapshotFiles(snapshot, dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const jsonPath = path.join(dataDir, 'sipsa_snapshot.json');
  const jsPath = path.join(dataDir, 'sipsa_data.js');
  const jsonStr = JSON.stringify(snapshot);

  // Escritura atómica mediante archivo temporal
  const tmpJson = jsonPath + '.tmp';
  const tmpJs = jsPath + '.tmp';
  fs.writeFileSync(tmpJson, jsonStr, 'utf8');
  fs.writeFileSync(tmpJs, `window.SIPSA_DATA = ${jsonStr};\n`, 'utf8');
  fs.renameSync(tmpJson, jsonPath);
  fs.renameSync(tmpJs, jsPath);

  return {
    jsonPath,
    jsPath,
    sizeBytes: Buffer.byteLength(jsonStr, 'utf8'),
  };
}

async function buildSnapshotFromFiles(weeklyXmlPath, dailyXmlPath, dataDir) {
  const [weekly, daily] = await Promise.all([
    parseWeeklyXml(weeklyXmlPath, 26),
    parseDailyXml(dailyXmlPath, 60),
  ]);

  const snapshot = {
    source: 'DANE - SIPSA (Servicio Web Oficial SrvSipsaUpraBeanService)',
    sourceUrl: SIPSA_URL,
    syncedAt: new Date().toISOString(),
    weekly,
    daily,
  };

  const written = writeSnapshotFiles(snapshot, dataDir);
  return { snapshot, ...written };
}

async function downloadSoapWithRetry(operation, destPath, timeoutMs = 120000, maxAttempts = 3) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await downloadSoapToFile(operation, destPath, timeoutMs);
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        const waitMs = attempt * 3000;
        console.warn(`[SIPSA] Intento ${attempt}/${maxAttempts} falló en ${operation}: ${err.message}. Reintentando en ${waitMs / 1000}s...`);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }
  throw lastErr;
}

async function syncLiveFromDane(dataDir, tempDir) {
  fs.mkdirSync(tempDir, { recursive: true });
  const weeklyXml = path.join(tempDir, 'sipsa_semana_live.xml');
  const dailyXml = path.join(tempDir, 'sipsa_ciudad_live.xml');

  try {
    // Descarga secuencial con reintentos para no disparar límites de conexión del WAF del DANE
    await downloadSoapWithRetry('promediosSipsaSemanaMadr', weeklyXml, 120000, 3);
    await downloadSoapWithRetry('promediosSipsaCiudad', dailyXml, 150000, 3);
    return await buildSnapshotFromFiles(weeklyXml, dailyXml, dataDir);
  } finally {
    // Limpiar XMLs temporales grandes después de generar el snapshot compacto
    for (const f of [weeklyXml, dailyXml]) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch (_) {}
    }
  }
}

module.exports = {
  SIPSA_URL,
  classifyProduct,
  buildSnapshotFromFiles,
  syncLiveFromDane,
};

// Permitir ejecución directa por CLI para generar desde XMLs existentes o en vivo
if (require.main === module) {
  const args = process.argv.slice(2);
  const dataDir = path.join(__dirname, '..', 'data');
  (async () => {
    const t0 = Date.now();
    if (args.length === 2) {
      console.log('Procesando XMLs locales...');
      const res = await buildSnapshotFromFiles(args[0], args[1], dataDir);
      console.log(
        `OK en ${((Date.now() - t0) / 1000).toFixed(1)}s | ${(res.sizeBytes / 1024 / 1024).toFixed(2)} MB`
      );
      console.log(
        `Semanal: ${res.snapshot.weekly.plazas.length} plazas, ${res.snapshot.weekly.products.length} productos, ${res.snapshot.weekly.rows.length} filas, corte ${res.snapshot.weekly.latestDate}`
      );
      console.log(
        `Diario: ${res.snapshot.daily.cities.length} ciudades, ${res.snapshot.daily.products.length} productos, ${res.snapshot.daily.rows.length} filas, corte ${res.snapshot.daily.latestDate}`
      );
    } else {
      console.log('Descargando en vivo desde DANE SIPSA...');
      const tempDir = path.join(dataDir, '_tmp');
      const res = await syncLiveFromDane(dataDir, tempDir);
      console.log(
        `OK en ${((Date.now() - t0) / 1000).toFixed(1)}s | ${(res.sizeBytes / 1024 / 1024).toFixed(2)} MB`
      );
      console.log(
        `Semanal: corte ${res.snapshot.weekly.latestDate} | Diario: corte ${res.snapshot.daily.latestDate}`
      );
    }
  })().catch((err) => {
    console.error('ERROR:', err.message);
    process.exit(1);
  });
}
