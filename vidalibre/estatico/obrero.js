/* Lo que se queda instalado en el navegador para poder leer sin conexión.
 *
 * Tres almacenes: los ficheros de la aplicación (uno por versión), las
 * portadas ya vistas y un almacén por cada libro guardado, que llena el lector.
 * Con red, las páginas se piden siempre a casa: aquí solo se mira si falla.
 */
const FIJOS = "vidalibre-fijos-__VERSION__";
const PORTADAS = "vidalibre-portadas";
const RAIZ = new URL("./", self.location).href;
const PRIMERO = ["sin-conexion"].concat([
  "estilo.css", "fuentes.css", "lector.css", "lectura.css", "vidalibre.js", "lector.js", "lector-notas.js",
  "lector-voz.js", "lector-guardar.js", "iconos.svg", "logo.svg"].map((f) => "estatico/" + f + "?v=__VERSION__"),
  ["estatico/fuentes/literata.woff2", "estatico/fuentes/literata-cursiva.woff2"]);

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(FIJOS)
    .then((c) => c.addAll(PRIMERO.map((r) => new Request(RAIZ + r, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((todos) => Promise.all(todos
      .filter((n) => n.startsWith("vidalibre-fijos-") && n !== FIJOS).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

async function deAqui(peticion, almacen, tope) {
  const guardado = await caches.match(peticion);
  if (guardado) return guardado;
  try {
    const respuesta = await fetch(peticion);
    if (respuesta.ok) {
      const c = await caches.open(almacen);
      await c.put(peticion, respuesta.clone());
      if (tope) {
        const claves = await c.keys();
        if (claves.length > tope) await Promise.all(claves.slice(0, claves.length - tope).map((k) => c.delete(k)));
      }
    }
    return respuesta;
  } catch (error) {
    // Un libro guardado con la versión anterior pide sus estilos de entonces.
    const parecido = await caches.match(peticion, { ignoreSearch: true });
    if (parecido) return parecido;
    throw error;
  }
}

async function deCasa(peticion, esPagina) {
  try {
    return await fetch(peticion);
  } catch (error) {
    const guardado = await caches.match(peticion, { ignoreSearch: true });
    if (guardado) return guardado;
    if (esPagina) {
      const aviso = await caches.match(RAIZ + "sin-conexion");
      if (aviso) return aviso;
    }
    throw error;
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || !url.href.startsWith(RAIZ)) return;
  const ruta = url.href.slice(RAIZ.length);
  if (ruta.startsWith("estatico/")) e.respondWith(deAqui(e.request, FIJOS));
  else if (/^libro\/\d+\/portada\?.*mini=1.*v=/.test(ruta)) e.respondWith(deAqui(e.request, PORTADAS, 800));
  else if (e.request.mode === "navigate") e.respondWith(deCasa(e.request, true));
  else if (/^libro\/\d+\/(leer|anotaciones|portada)/.test(ruta)) e.respondWith(deCasa(e.request, false));
});
