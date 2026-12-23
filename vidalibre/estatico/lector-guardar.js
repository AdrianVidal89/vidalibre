/* Guardar el libro en el aparato, para leerlo sin conexión.
 *
 * Se baja capítulo a capítulo, tal como los sirve el lector, con sus imágenes
 * y sus hojas de estilo. El que los devuelve cuando no hay red es `obrero.js`.
 */
(function () {
  "use strict";
  var L = window.Lector, boton = document.getElementById("guardar-libro"), nota = document.getElementById("explica-guardar");
  if (!L || !boton) return;
  if (!window.isSecureContext || !window.caches || !navigator.serviceWorker) {
    boton.disabled = true;
    nota.textContent = "Los navegadores solo lo permiten si Vidalibre se abre con https.";
    return;
  }
  navigator.serviceWorker.register(L.inicio.obrero).catch(function () {});

  var ALMACEN = "vidalibre-libro-" + L.inicio.id, CLAVE = "vidalibre:guardados";
  var PAGINA = L.base.replace(/\/$/, "");
  function lista() { try { return JSON.parse(localStorage.getItem(CLAVE) || "{}"); } catch (e) { return {}; } }
  function pintar() {
    var esta = !!lista()[L.inicio.id];
    boton.disabled = false;
    boton.classList.toggle("elegido", esta);
    boton.textContent = esta ? "Guardado. Quitarlo de este aparato" : "Guardar para leer sin conexión";
    nota.textContent = esta ? "Lo tienes en «Guardados en este aparato» aunque no haya red." : "";
  }

  function bajar(cache, url) {
    return fetch(url, { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error(url + ": " + r.status);
      return cache.put(url, r.clone()).then(function () { return r; });
    });
  }
  function dentroDelLibro(url) { return url.indexOf(new URL(L.base + "recurso/", location.href).href) === 0; }

  async function guardar() {
    boton.disabled = true;
    var temporal = ALMACEN + "-a-medias";
    await caches.delete(temporal);
    var cache = await caches.open(temporal), piezas = new Set(), total = L.inicio.capitulos;
    await bajar(cache, new URL(PAGINA, location.href).href);
    await bajar(cache, new URL(L.inicio.portada, location.href).href);
    await bajar(cache, new URL(L.inicio.anotaciones, location.href).href).catch(function () {});
    for (var n = 0; n < total; n++) {
      var url = new URL(L.base + "pagina/" + n, location.href).href;
      var doc = new DOMParser().parseFromString(await (await bajar(cache, url)).text(), "text/html");
      doc.querySelectorAll("img[src], source[src], audio[src], link[href], image").forEach(function (e) {
        var ref = e.getAttribute("src") || e.getAttribute("href") || e.getAttribute("xlink:href");
        var entera = ref && new URL(ref, url).href;
        if (entera && dentroDelLibro(entera)) piezas.add(entera.split("#")[0]);
      });
      boton.textContent = "Guardando… " + Math.round((n + 1) / total * 90) + " %";
    }
    // Un Set se puede ir alargando mientras se recorre: las hojas de estilo
    // piden letras e imágenes que no salen en ningún capítulo.
    for (var pieza of piezas) {
      try {
        var r = await bajar(cache, pieza);
        if ((r.headers.get("Content-Type") || "").indexOf("text/css") === 0) {
          for (var m of (await r.text()).matchAll(/url\(\s*["']?([^"')]+)/g)) {
            var otra = new URL(m[1], pieza).href;
            if (dentroDelLibro(otra)) piezas.add(otra);
          }
        }
      } catch (e) { /* una imagen que falta en el propio libro no lo estropea */ }
    }
    // Solo cuando está todo sustituye al que hubiera.
    await caches.delete(ALMACEN);
    var definitivo = await caches.open(ALMACEN);
    for (var clave of await cache.keys()) await definitivo.put(clave, await cache.match(clave));
    await caches.delete(temporal);
    var guardados = lista();
    guardados[L.inicio.id] = { titulo: L.inicio.titulo, autor: L.inicio.autor, url: PAGINA, portada: L.inicio.portada };
    localStorage.setItem(CLAVE, JSON.stringify(guardados));
    // Que el navegador no lo tire si anda justo de sitio.
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }

  boton.addEventListener("click", function () {
    if (lista()[L.inicio.id]) {
      var guardados = lista();
      delete guardados[L.inicio.id];
      localStorage.setItem(CLAVE, JSON.stringify(guardados));
      caches.delete(ALMACEN).then(pintar);
      return;
    }
    guardar().then(function () { pintar(); L.decir("Guardado en este aparato."); }).catch(function () {
      caches.delete(ALMACEN + "-a-medias");
      pintar();
      L.decir("No he podido guardarlo entero. Prueba otra vez.");
    });
  });
  pintar();
})();
