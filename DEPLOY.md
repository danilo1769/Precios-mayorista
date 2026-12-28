# Cómo subir PrecioPlaza a la web (con actualización automática del DANE)

Esta página ya quedó preparada para publicarse en internet de dos formas. La **Opción 1** es gratis, muy rápida y no requiere mantener ningún servidor prendido.

---

## Opción 1 (Recomendada): GitHub Pages + GitHub Actions (100% gratis)

Con esta opción, **GitHub actualiza automáticamente los precios del DANE SIPSA de lunes a viernes a las 2:45 p. m. (hora Colombia)** y la página se sirve desde un CDN rápido para celulares.

### Paso a paso
1. Crea un repositorio nuevo en GitHub (por ejemplo `precioplaza`).
2. Sube todos los archivos de esta carpeta (incluidos `.github/workflows/sync-sipsa.yml` y `data/`):
   ```bash
   git init
   git add .
   git commit -m "Versión inicial PrecioPlaza"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/precioplaza.git
   git push -u origin main
   ```
3. En GitHub, ve a **Settings → Pages**:
   - En **Source**, elige **Deploy from a branch**.
   - Selecciona la rama `main` y la carpeta `/ (root)`.
   - Haz clic en **Save**.
4. En **Settings → Actions → General → Workflow permissions**, asegúrate de tener activado **Read and write permissions** (para que el bot pueda guardar el nuevo `sipsa_snapshot.json` cada tarde).
5. Listo. Tu enlace quedará en `https://TU_USUARIO.github.io/precioplaza/`.
   - Puedes probar la actualización automática cuando quieras en la pestaña **Actions → Actualizar precios DANE SIPSA → Run workflow**.

> También funciona idéntico conectando ese mismo repositorio de GitHub a **Netlify**, **Cloudflare Pages** o **Vercel** (se re-despliega solo cada vez que GitHub Actions actualiza `data/`).

---

## Opción 2: Servidor Node en la nube (Render, Railway, Fly.io o VPS)

Si prefieres correr `server.js` directamente en un servidor Node:

- **Build command:** *(ninguno — cero dependencias)*
- **Start command:** `npm start`
- **Node version:** 18 o superior (`>=18`)
- **Compresión gzip** y **auto-actualización diaria (2:35 p. m. hora Colombia)** ya vienen activas por defecto.

### Variables de entorno opcionales
| Variable | Para qué sirve | Por defecto |
| --- | --- | --- |
| `PORT` | Puerto del servidor | `3000` |
| `HOST` | Dirección de escucha | `0.0.0.0` |
| `ADMIN_SYNC_TOKEN` | Protege `POST /api/refresh` para que solo tú dispares descargas manuales | *(vacío = abierto en local)* |
| `DISABLE_AUTO_SYNC` | Pon `1` para desactivar el cron interno | `0` |
| `AUTO_SYNC_MAX_AGE_HOURS` | Si al arrancar el snapshot supera estas horas, sincroniza | `20` |
| `AUTO_SYNC_HOUR` / `AUTO_SYNC_MINUTE` | Hora Colombia de sincronización diaria | `14` / `35` |

---

## Pruebas locales
- **Doble clic rápido:** `Iniciar.bat` (abre `http://localhost:3000`).
- **Sincronizar manualmente por consola:** `npm run sync`
- **Abrir sin servidor:** también puedes abrir `index.html` directamente (carga `data/sipsa_data.js`).
