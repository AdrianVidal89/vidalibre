// Vidalibre — los cuatro adornos que necesita la web. Sin librerías.
(function () {
  "use strict";

  // 1) Confirmar lo que no tiene vuelta atrás.
  document.addEventListener("submit", function (evento) {
    var pregunta = evento.target.dataset.confirmar;
    if (pregunta && !window.confirm(pregunta)) evento.preventDefault();
  });
  document.addEventListener("change", function (evento) {
    // Los desplegables que llevan a otra página (ordenar, filtrar).
    if (evento.target.matches("select[data-ir]") && !evento.defaultPrevented) {
      if (!evento.target.closest("[data-catalogo]")) location.href = evento.target.value;
    }
  });

  // 2) Arrastrar libros a la zona de subida.
  var zona = document.getElementById("zona-soltar");
  if (zona) {
    var campo = zona.querySelector("input[type=file]");
    var cartel = document.getElementById("elegidos");
    if (cartel) cartel.dataset.original = cartel.textContent;
    ["dragenter", "dragover"].forEach(function (evento) {
      zona.addEventListener(evento, function (e) { e.preventDefault(); zona.classList.add("encima"); });
    });
    ["dragleave", "drop"].forEach(function (evento) {
      zona.addEventListener(evento, function (e) { e.preventDefault(); zona.classList.remove("encima"); });
    });
    zona.addEventListener("drop", function (e) {
      if (e.dataTransfer && e.dataTransfer.files.length) { campo.files = e.dataTransfer.files; avisar(); }
    });
    campo.addEventListener("change", avisar);
    function avisar() {
      if (!cartel) return;
      var n = campo.files.length;
      cartel.textContent = n ? (n === 1 ? "1 libro elegido: " + campo.files[0].name
                                        : n + " libros elegidos") : cartel.dataset.original || "";
    }
  }

  // 3) Refrescar los trabajos en marcha sin recargar la página entera.
  var lista = document.getElementById("lista-trabajos");
  if (lista) {
    var destacado = lista.dataset.destacado;
    if (destacado) {
      var fila = lista.querySelector('[data-id="' + destacado + '"]');
      if (fila) fila.classList.add("destacado");
    }
    setInterval(function () {
      if (document.hidden || !document.querySelector(".estado-en-cola, .estado-en-marcha")) return;
      fetch("trabajos.json", { headers: { "X-Requested-With": "fetch" } })
        .then(function (r) { return r.json(); })
        .then(function (datos) {
          var cambio = false;
          datos.trabajos.forEach(function (trabajo) {
            var fila = lista.querySelector('[data-id="' + trabajo.id + '"]');
            if (!fila) { cambio = true; return; }
            var clase = "trabajo estado-" + trabajo.estado.replace(/ /g, "-");
            if (fila.classList.contains("destacado")) clase += " destacado";
            if (fila.className !== clase) cambio = true;
            fila.className = clase;
            // La barra se estira con transform: con width el navegador tiene que
            // recalcular y repintar en cada fotograma y se nota el tirón.
            fila.querySelector(".progreso i").style.transform =
              "scaleX(" + (trabajo.porcentaje / 100) + ")";
            fila.querySelector(".detalle").textContent = trabajo.detalle;
            var estado = fila.querySelector(".estado");
            estado.textContent = trabajo.estado + (trabajo.pasos > 1 ? " · " + trabajo.paso + "/" + trabajo.pasos : "");
          });
          // Cuando termina algo, se recarga para ver los resultados con sus enlaces.
          if (cambio) location.reload();
        })
        .catch(function () {});
    }, 2500);
  }

  // 4) Claro / oscuro: auto (lo que diga el sistema) → claro → oscuro → auto.
  var interruptor = document.getElementById("cambia-tema");
  if (interruptor) {
    var orden = ["auto", "claro", "oscuro"];
    var nombres = { auto: "Tema: el del sistema", claro: "Tema: claro", oscuro: "Tema: oscuro" };
    pintar(document.documentElement.dataset.tema || "auto");
    interruptor.addEventListener("click", function () {
      var actual = document.documentElement.dataset.tema || "auto";
      var siguiente = orden[(orden.indexOf(actual) + 1) % orden.length];
      document.documentElement.dataset.tema = siguiente;
      try {
        if (siguiente === "auto") localStorage.removeItem("tema");
        else localStorage.setItem("tema", siguiente);
      } catch (e) {}
      pintar(siguiente);
    });
    function pintar(tema) {
      interruptor.title = nombres[tema] || nombres.auto;
    }
  }

  // 5) Agrupar la biblioteca sin recargar la página entera.
  //    Los enlaces funcionan igual sin JavaScript (llevan a la misma página con
  //    ?agrupar=…); esto solo evita el salto y la espera, que con el escaparate
  //    y las dos filas de arriba se nota mucho.
  var catalogo = document.querySelector("[data-catalogo]");
  if (catalogo) {
    catalogo.addEventListener("change", function (evento) {
      if (evento.target.matches("select[data-ir]")) cargar(evento.target.value, true);
    });
    catalogo.addEventListener("click", function (evento) {
      var enlace = evento.target.closest("[data-agrupar], .paginacion a");
      if (!enlace || evento.metaKey || evento.ctrlKey || evento.shiftKey) return;
      if (enlace.getAttribute("aria-current")) { evento.preventDefault(); return; }
      evento.preventDefault();
      cargar(enlace.getAttribute("href"), true);
    });

    // El botón de atrás del navegador tiene que deshacer el cambio.
    window.addEventListener("popstate", function (evento) {
      // Los saltos a un ancla de la misma página también avisan aquí.
      if (evento.state && evento.state.catalogo) cargar(location.href, false);
    });
    history.replaceState({ catalogo: true }, "");

    function cargar(destino, apuntar) {
      var url = new URL(destino, location.href);
      catalogo.classList.add("cargando");
      fetch(catalogo.dataset.catalogo + url.search,
            { headers: { "X-Requested-With": "fetch" } })
        .then(function (r) { return r.ok ? r.text() : Promise.reject(r.status); })
        .then(function (html) {
          catalogo.innerHTML = html;
          catalogo.classList.remove("cargando");
          if (apuntar) history.pushState({ catalogo: true }, "", destino);
          document.dispatchEvent(new Event("catalogo-nuevo"));
          // Al cambiar de página de grupos, el principio de la sección.
          if (url.searchParams.get("pagina")) {
            catalogo.scrollIntoView({ block: "start", behavior: "smooth" });
          }
        })
        .catch(function () {
          // Si falla la red, que al menos navegue como siempre.
          catalogo.classList.remove("cargando");
          location.href = destino;
        });
    }
  }

  // 6) Marcar y desmarcar todos los libros de una lista de envío.
  document.querySelectorAll(".envio").forEach(function (formulario) {
    var casillas = formulario.querySelectorAll('input[name="ids"]');
    if (!casillas.length) return;
    var boton = document.createElement("button");
    boton.type = "button";
    boton.className = "suave pequeno";
    boton.textContent = "marcar todos";
    boton.addEventListener("click", function () {
      var marcar = boton.textContent === "marcar todos";
      casillas.forEach(function (c) { c.checked = marcar; });
      boton.textContent = marcar ? "desmarcar todos" : "marcar todos";
    });
    var lista = formulario.querySelector(".elegir");
    if (lista) lista.parentNode.insertBefore(boton, lista);
  });

  // 7) Estrellas de media en media: el deslizador manda, aquí solo se pinta.
  document.querySelectorAll("[data-estrellas]").forEach(function (caja) {
    var campo = caja.querySelector("input[type=range]");
    var salida = caja.querySelector("output");
    if (!campo || !salida) return;
    function pintar() {
      var v = parseFloat(campo.value) || 0;
      var enteras = Math.floor(v);
      salida.textContent = v ? "\u2605".repeat(enteras) + (v - enteras >= 0.5 ? "\u00BD" : "") : "sin valorar";
    }
    campo.addEventListener("input", pintar);
    pintar();
  });

  // 8) El buscador que va contestando mientras escribes. Ctrl+K o «/» lo abren
  //    desde cualquier pantalla. Sin JavaScript sigue siendo un formulario.
  var ICONOS = (document.querySelector("svg.icono use") || document.createElement("i")).getAttribute("href") || "";
  ICONOS = ICONOS.split("#")[0];
  function crear(etiqueta, atributos, hijos) {
    var nodo = document.createElement(etiqueta);
    for (var clave in atributos || {}) {
      if (clave === "texto") nodo.textContent = atributos[clave];
      else nodo.setAttribute(clave, atributos[clave]);
    }
    (hijos || []).forEach(function (h) { if (h) nodo.appendChild(h); });
    return nodo;
  }
  function icono(nombre) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    svg.setAttribute("class", "icono"); svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", ICONOS + "#" + nombre);
    svg.appendChild(use);
    return svg;
  }
  function plegar(texto) {
    return (texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  var buscador = document.getElementById("buscador");
  var lugar = document.getElementById("sugerencias");
  if (buscador && lugar) {
    var espera = null, peticion = null, elegida = -1;
    var pantallas = Array.prototype.map.call(document.querySelectorAll(".lateral nav a"), function (a) {
      return { nombre: a.querySelector("span").textContent.trim(), url: a.href,
               icono: a.querySelector("use").getAttribute("href").split("#")[1] };
    });

    buscador.addEventListener("input", function () {
      clearTimeout(espera);
      espera = setTimeout(sugerir, 130);
    });
    buscador.addEventListener("focus", function () { if (buscador.value.trim()) sugerir(); });
    document.addEventListener("pointerdown", function (e) {
      if (!e.target.closest(".buscador")) cerrarSugerencias();
    });
    document.addEventListener("keydown", function (e) {
      var atajo = (e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey);
      var escribiendo = e.target.closest && e.target.closest("input, textarea, select, [contenteditable]");
      if (!atajo && !(e.key === "/" && !escribiendo)) return;
      e.preventDefault();
      buscador.focus(); buscador.select();
    });
    buscador.addEventListener("keydown", function (e) {
      var opciones = lugar.querySelectorAll("a");
      if (e.key === "Escape") { if (!lugar.hidden) { e.preventDefault(); cerrarSugerencias(); } return; }
      if (e.key === "Enter" && elegida >= 0 && opciones[elegida]) { e.preventDefault(); opciones[elegida].click(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" || !opciones.length || lugar.hidden) return;
      e.preventDefault();
      // −1 es «ninguna»: con Intro ahí se hace la búsqueda completa.
      elegida += e.key === "ArrowDown" ? 1 : -1;
      if (elegida >= opciones.length) elegida = -1;
      if (elegida < -1) elegida = opciones.length - 1;
      marcarElegida(opciones);
    });

    function marcarElegida(opciones) {
      opciones.forEach(function (o, i) { o.setAttribute("aria-selected", i === elegida); });
      if (elegida >= 0) {
        buscador.setAttribute("aria-activedescendant", opciones[elegida].id);
        opciones[elegida].scrollIntoView({ block: "nearest" });
      } else buscador.removeAttribute("aria-activedescendant");
    }
    function cerrarSugerencias() {
      lugar.hidden = true; elegida = -1;
      buscador.setAttribute("aria-expanded", "false");
      buscador.removeAttribute("aria-activedescendant");
    }
    function sugerir() {
      var texto = buscador.value.trim();
      if (!texto) return cerrarSugerencias();
      if (peticion) peticion.abort();
      peticion = new AbortController();
      fetch(document.body.dataset.buscar + "?q=" + encodeURIComponent(texto), { signal: peticion.signal })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
        .then(function (datos) { pintarSugerencias(texto, datos); })
        .catch(function (error) { if (error.name !== "AbortError") cerrarSugerencias(); });
    }
    function fila(url, dibujo, nombre, detalle, cola) {
      return crear("a", { href: url, role: "option", "aria-selected": "false", tabindex: "-1" }, [
        dibujo,
        crear("span", {}, [crear("b", { texto: nombre }), detalle ? crear("small", { texto: detalle }) : null]),
        cola ? crear("i", { texto: cola }) : null
      ]);
    }
    function pintarSugerencias(texto, datos) {
      if (document.activeElement !== buscador) return;
      lugar.textContent = ""; elegida = -1;
      if (datos.libros.length) {
        lugar.appendChild(crear("p", { texto: "Libros" }));
        datos.libros.forEach(function (l) {
          lugar.appendChild(fila(l.url, crear("img", { src: l.portada, alt: "", width: 32, height: 48 }), l.titulo,
            l.autores + (l.serie ? " · " + l.serie : ""), l.leido ? l.leido + " %" : ""));
        });
      }
      if (datos.estantes.length) {
        lugar.appendChild(crear("p", { texto: "Estantes" }));
        datos.estantes.forEach(function (e) {
          lugar.appendChild(fila(e.url, icono("estantes"), e.nombre, e.tipo, String(e.libros)));
        });
      }
      var aguja = plegar(texto);
      var sitios = pantallas.filter(function (p) { return plegar(p.nombre).indexOf(aguja) === 0; });
      if (sitios.length) {
        lugar.appendChild(crear("p", { texto: "Ir a" }));
        sitios.forEach(function (p) { lugar.appendChild(fila(p.url, icono(p.icono), p.nombre)); });
      }
      if (!lugar.children.length) lugar.appendChild(crear("p", { texto: "Nada con «" + texto + "»" }));
      lugar.querySelectorAll("a").forEach(function (a, i) { a.id = "sugerencia-" + i; });
      lugar.hidden = false;
      buscador.setAttribute("aria-expanded", "true");
    }
  }

  // 9) Marcar varios libros y hacer algo con todos.
  var barra = document.getElementById("seleccion");
  if (barra) {
    var marcados = new Set();
    document.addEventListener("click", function (e) {
      if (e.target.closest("[data-seleccionar]")) return marcando(!document.body.classList.contains("marcando"));
      if (e.target.closest("[data-dejar]")) return marcando(false);
      if (e.target.closest("[data-marcar-todos]")) {
        tarjetas().forEach(function (t) { marcados.add(t.dataset.id); });
        return pintarMarcados();
      }
      if (!document.body.classList.contains("marcando")) return;
      var tarjeta = e.target.closest(".rejilla .tarjeta");
      if (!tarjeta) return;
      e.preventDefault();
      if (!marcados.delete(tarjeta.dataset.id)) marcados.add(tarjeta.dataset.id);
      pintarMarcados();
    });
    barra.addEventListener("submit", function () {
      barra.querySelectorAll('input[name="ids"]').forEach(function (i) { i.remove(); });
      marcados.forEach(function (id) {
        barra.appendChild(crear("input", { type: "hidden", name: "ids", value: id }));
      });
    });
    document.addEventListener("catalogo-nuevo", function () { marcando(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && document.body.classList.contains("marcando")) marcando(false);
    });
    function tarjetas() { return document.querySelectorAll(".rejilla .tarjeta"); }
    function marcando(si) {
      document.body.classList.toggle("marcando", si);
      if (!si) marcados.clear();
      pintarMarcados();
    }
    function pintarMarcados() {
      var activo = document.body.classList.contains("marcando");
      barra.hidden = !activo;
      tarjetas().forEach(function (t) { t.classList.toggle("marcada", marcados.has(t.dataset.id)); });
      document.getElementById("cuantos-marcados").textContent =
        marcados.size === 1 ? "1 marcado" : marcados.size + " marcados";
      barra.querySelectorAll("button:not([type=button])").forEach(function (b) { b.disabled = !marcados.size; });
      var boton = document.querySelector("[data-seleccionar]");
      if (boton) boton.textContent = activo ? "Dejar de marcar" : "Seleccionar";
    }
  }

  // 10) Filtrar una lista larga por lo que se escribe.
  document.querySelectorAll("[data-filtrar]").forEach(function (campo) {
    campo.addEventListener("input", function () {
      var aguja = plegar(campo.value);
      document.querySelectorAll(campo.dataset.filtrar).forEach(function (li) {
        li.hidden = plegar(li.querySelector("a").textContent).indexOf(aguja) < 0;
      });
    });
  });

  // 11) El globo de las gráficas.
  var globo = null;
  function enseñarGlobo(e) {
    var dato = e.target.closest && e.target.closest("[data-globo]");
    if (!dato) { if (globo) globo.hidden = true; return; }
    if (!globo) document.body.appendChild(globo = crear("div", { "class": "globo", role: "status" }));
    globo.textContent = dato.dataset.globo;
    globo.hidden = false;
    var r = (dato.querySelector("i") || dato).getBoundingClientRect(), g = globo.getBoundingClientRect();
    globo.style.left = Math.max(6, Math.min(innerWidth - g.width - 6, r.left + r.width / 2 - g.width / 2)) + "px";
    globo.style.top = Math.max(6, r.top - g.height - 8) + "px";
  }
  ["pointerover", "focusin", "pointerdown"].forEach(function (que) { document.addEventListener(que, enseñarGlobo); });
  window.addEventListener("scroll", function () { if (globo) globo.hidden = true; }, { passive: true });
  // El calendario, por el final, que es donde está hoy.
  var calendario = document.querySelector(".calendario-marco");
  if (calendario) calendario.scrollLeft = calendario.scrollWidth;

  // 12) Los desplegables flotantes se cierran al pulsar fuera.
  document.addEventListener("click", function (e) {
    document.querySelectorAll(".hoja[open], .renombrar[open]").forEach(function (d) {
      if (!d.contains(e.target)) d.open = false;
    });
  });

  // 13) La portada que se pulsa es la que viaja hasta la ficha.
  document.addEventListener("click", function (e) {
    var enlace = e.target.closest(".tarjeta > a, .escaparate > a");
    if (!enlace || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
    var cubierta = enlace.matches(".cubierta") ? enlace : enlace.querySelector(".cubierta");
    document.querySelectorAll(".ficha-portada .cubierta").forEach(function (c) { c.style.viewTransitionName = "none"; });
    cubierta.style.viewTransitionName = "cubierta-abierta";
  });
  // Al volver atrás la página sale tal cual estaba: se quita la marca.
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) document.querySelectorAll(".cubierta[style]").forEach(function (c) { c.style.viewTransitionName = ""; });
  });

  // 14) Leer sin conexión. Los navegadores solo lo permiten con https (o en el
  //     propio ordenador); por http normal esto no hace nada.
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register(document.body.dataset.sw).catch(function () {});
  }
  var guardados = document.getElementById("guardados");
  if (guardados) {
    var lista = {};
    try { lista = JSON.parse(localStorage.getItem("vidalibre:guardados") || "{}"); } catch (e) {}
    Object.keys(lista).forEach(function (id) {
      var l = lista[id];
      var quitar = crear("button", { type: "button", "class": "suave pequeno", texto: "Quitar de este aparato" });
      var entrada = crear("li", { "class": "fila-obra" }, [
        crear("a", { "class": "fila-obra-portada", href: l.url }, [crear("img", { src: l.portada, alt: "", width: 64, height: 96 })]),
        crear("div", { "class": "fila-obra-datos" }, [
          crear("a", { "class": "titulo", href: l.url, texto: l.titulo }),
          crear("span", { "class": "autor", texto: l.autor }),
          crear("div", { "class": "en-fila" }, [crear("a", { "class": "boton principal pequeno", href: l.url, texto: "Leer" }), quitar])
        ])
      ]);
      quitar.addEventListener("click", function () {
        delete lista[id];
        localStorage.setItem("vidalibre:guardados", JSON.stringify(lista));
        if (window.caches) caches.delete("vidalibre-libro-" + id);
        entrada.remove();
      });
      guardados.appendChild(entrada);
    });
    document.getElementById("sin-guardados").hidden = !!guardados.children.length;
  }
})();
