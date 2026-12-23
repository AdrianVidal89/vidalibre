/* Subrayados, notas y marcadores del lector.
 *
 * Cada uno se guarda con las letras que tiene por delante en el capítulo, no
 * con la página: así cae en su sitio con cualquier letra y en cualquier
 * aparato. Al pintarlos solo se envuelve el texto, no se cambia ninguna letra.
 */
(function () {
  "use strict";
  var L = window.Lector;
  if (!L) return;
  var notas = [];
  var barrita = document.getElementById("barrita");
  var botonMarcador = document.getElementById("marcador");
  var elegido = null;       // {desde, hasta, texto} o {nota}

  // ------------------------------------------------------------------ recados
  var recado = document.getElementById("recado"), relojRecado = null;
  L.decir = function (texto) {
    recado.textContent = texto;
    recado.hidden = false;
    clearTimeout(relojRecado);
    relojRecado = setTimeout(function () { recado.hidden = true; }, 3200);
  };

  function pedir(url, datos) {
    return fetch(url, datos === undefined ? { credentials: "same-origin" } : {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos)
    }).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; });
    });
  }
  function fallo() { L.decir("No he podido guardarlo. ¿Hay conexión?"); }

  var RAIZ_NOTA = L.inicio.anotaciones.replace(/libro\/\d+\/anotaciones$/, "anotaciones/");

  pedir(L.inicio.anotaciones).then(function (datos) {
    notas = datos.anotaciones || [];
    pintar(); listar(); mirarMarcador();
    irALaPedida();
  }).catch(function () { listar(); irALaPedida(); });

  // Desde el cuaderno se llega con ?nota=12.
  function irALaPedida() {
    var pedida = new URLSearchParams(location.search).get("nota");
    if (!pedida) return;
    history.replaceState(null, "", location.pathname);
    var nota = notas.filter(function (n) { return String(n.id) === pedida; })[0];
    if (nota) L.cargarCapitulo(nota.capitulo, { caracter: nota.desde, hasta: nota.hasta });
    else L.cargarCapitulo(0, {});
  }

  // ------------------------------------------------------------------- pintar
  function pintar() {
    var doc = L.estado.documento;
    if (!doc) return;
    doc.querySelectorAll("mark.sub").forEach(function (m) {
      var padre = m.parentNode;
      while (m.firstChild) padre.insertBefore(m.firstChild, m);
      m.remove(); padre.normalize();
    });
    notas.forEach(function (n) {
      if (n.tipo === "subrayado" && n.capitulo === L.estado.capitulo) envolver(doc, n);
    });
  }
  function envolver(doc, nota) {
    var paseo = doc.createTreeWalker(doc.getElementById("pagina"), 4), nodo, van = 0, trozos = [];
    while ((nodo = paseo.nextNode()) && van < nota.hasta) {
      var fin = van + nodo.data.length;
      if (fin > nota.desde && nodo.data.trim()) {
        trozos.push([nodo, Math.max(0, nota.desde - van), Math.min(nodo.data.length, nota.hasta - van)]);
      }
      van = fin;
    }
    trozos.forEach(function (t) {
      var parte = t[0];
      if (t[2] < parte.data.length) parte.splitText(t[2]);
      if (t[1] > 0) parte = parte.splitText(t[1]);
      var marca = doc.createElement("mark");
      marca.className = "sub " + nota.color + (nota.nota ? " con-nota" : "");
      marca.dataset.nota = nota.id;
      if (nota.nota) marca.title = nota.nota;
      parte.parentNode.insertBefore(marca, parte);
      marca.appendChild(parte);
    });
  }

  // ---------------------------------------------------------------- la barrita
  function enseñar(caja, conNota) {
    var marco = L.marco.getBoundingClientRect();
    barrita.hidden = false;
    barrita.querySelector('[data-hacer="borrar"]').hidden = !conNota;
    barrita.querySelector('[data-hacer="diccionario"]').hidden = !!conNota || elegido.texto.split(/\s+/).length > 2;
    barrita.querySelectorAll("[data-color], [data-hacer=nota]").forEach(function (b) { b.hidden = !!L.inicio.solo_lectura; });
    barrita.querySelectorAll("[data-color]").forEach(function (b) {
      b.classList.toggle("puesto", !!conNota && conNota.color === b.dataset.color);
    });
    var ancho = barrita.offsetWidth, alto = barrita.offsetHeight;
    var x = marco.left + (caja.left + caja.right) / 2 - ancho / 2;
    // Debajo de lo seleccionado: encima pone el móvil su propio menú.
    var y = marco.top + caja.bottom + 14;
    if (y + alto > window.innerHeight - 40) y = Math.max(8, marco.top + caja.top - alto - 14);
    barrita.style.left = Math.max(8, Math.min(window.innerWidth - ancho - 8, x)) + "px";
    barrita.style.top = y + "px";
  }
  function esconder() { barrita.hidden = true; elegido = null; }

  function mirarSeleccion() {
    var doc = L.estado.documento;
    if (!doc) return;
    var seleccion = doc.getSelection();
    var texto = String(seleccion).trim();
    if (!texto || !seleccion.rangeCount) { if (elegido && !elegido.nota) esconder(); return; }
    var rango = seleccion.getRangeAt(0);
    var desde = L.caracterDe(rango.startContainer, rango.startOffset);
    var hasta = L.caracterDe(rango.endContainer, rango.endOffset);
    if (desde === null || hasta === null || hasta <= desde) return;
    // Sin los espacios de los lados, que el doble clic se lleva puestos.
    var crudo = rango.toString();
    desde += crudo.length - crudo.trimStart().length;
    hasta -= crudo.length - crudo.trimEnd().length;
    elegido = { desde: desde, hasta: hasta, texto: texto.slice(0, 8000) };
    var cajas = rango.getClientRects();
    // La última línea seleccionada que esté en esta página.
    var caja = null;
    for (var i = 0; i < cajas.length; i++) {
      if (cajas[i].width > 1 && cajas[i].left >= 0 && cajas[i].left < doc.documentElement.clientWidth) caja = cajas[i];
    }
    if (caja) enseñar(caja, null);
  }

  L.avisos.capitulo.push(function (doc) {
    esconder();
    pintar(); mirarMarcador();
    var espera = null;
    doc.addEventListener("selectionchange", function () {
      clearTimeout(espera);
      espera = setTimeout(mirarSeleccion, 260);
    });
  });
  L.avisos.pagina.push(function () {
    if (elegido) esconder();
    mirarMarcador();
  });
  // Tocar un subrayado lo abre para cambiarlo. Devuelve true si era eso.
  L.avisos.toque.push(function (evento) {
    var marca = evento.target.closest ? evento.target.closest("mark.sub") : null;
    if (!marca) {
      if (barrita.hidden) return false;
      esconder();
      return true;                       // el toque solo era para cerrarla
    }
    var nota = notas.filter(function (n) { return String(n.id) === marca.dataset.nota; })[0];
    if (!nota) return false;
    elegido = { nota: nota, texto: nota.texto };
    enseñar(marca.getClientRects()[0], nota);
    return true;
  });

  // Que pulsar un botón no deshaga la selección.
  barrita.addEventListener("pointerdown", function (e) { e.preventDefault(); });
  barrita.addEventListener("click", function (e) {
    var boton = e.target.closest("button");
    if (!boton || !elegido) return;
    var esto = elegido;
    if (boton.dataset.color) {
      if (esto.nota) cambiar(esto.nota, { color: boton.dataset.color });
      else crearSubrayado(esto, boton.dataset.color);
      return cerrar();
    }
    switch (boton.dataset.hacer) {
      case "nota":
        cerrar();
        if (esto.nota) escribir(esto.nota);
        else crearSubrayado(esto, "ambar").then(function (nota) { if (nota) escribir(nota); });
        break;
      case "copiar": copiar(esto.texto); cerrar(); break;
      case "diccionario":
        var palabra = esto.texto.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
        var idioma = (L.inicio.idioma || "es").slice(0, 2).toLowerCase();
        window.open(idioma === "es" ? "https://dle.rae.es/" + encodeURIComponent(palabra)
          : "https://es.wiktionary.org/wiki/" + encodeURIComponent(palabra), "_blank", "noopener");
        cerrar(); break;
      case "borrar": borrar(esto.nota); cerrar(); break;
    }
  });
  function cerrar() {
    var doc = L.estado.documento;
    if (doc) doc.getSelection().removeAllRanges();
    esconder();
  }
  function copiar(texto) {
    // El portapapeles moderno pide https; en casa se va por http.
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(texto).then(function () { L.decir("Copiado."); });
      return;
    }
    L.decir(L.estado.documento.execCommand("copy") ? "Copiado." : "No he podido copiarlo.");
  }

  // ------------------------------------------------------------------- guardar
  function crearSubrayado(que, color) {
    return pedir(L.inicio.anotaciones, {
      tipo: "subrayado", capitulo: L.estado.capitulo, nombre_capitulo: L.nombreCapitulo(L.estado.capitulo),
      desde: que.desde, hasta: que.hasta, texto: que.texto, color: color, fraccion: L.fraccionLibro()
    }).then(function (r) { notas.push(r.anotacion); refrescar(); return r.anotacion; }).catch(fallo);
  }
  function cambiar(nota, cambios) {
    return pedir(RAIZ_NOTA + nota.id, cambios).then(function (r) {
      Object.assign(nota, r.anotacion); refrescar();
    }).catch(fallo);
  }
  function borrar(nota) {
    return pedir(RAIZ_NOTA + nota.id + "/borrar", {}).then(function () {
      notas = notas.filter(function (n) { return n !== nota; }); refrescar();
    }).catch(fallo);
  }
  function refrescar() { pintar(); listar(); mirarMarcador(); }

  var dialogo = document.getElementById("dialogo-nota");
  var campo = document.getElementById("texto-nota");
  var escribiendo = null;
  function escribir(nota) {
    escribiendo = nota;
    document.getElementById("cita-nota").textContent = nota.texto;
    campo.value = nota.nota || "";
    dialogo.returnValue = "";
    dialogo.showModal();
    campo.focus();
  }
  dialogo.addEventListener("close", function () {
    if (dialogo.returnValue === "si" && escribiendo) cambiar(escribiendo, { nota: campo.value });
    escribiendo = null;
  });

  // --------------------------------------------------------------- marcadores
  function enEstaPagina(nota) {
    var rango = nota.capitulo === L.estado.capitulo && L.rangoDe(nota.desde, nota.desde + 1);
    if (!rango) return false;
    var caja = rango.getClientRects()[0];
    if (!caja) return false;
    if (L.ajustes.modo === "desplazar") return caja.bottom > 0 && caja.top < L.estado.documento.documentElement.clientHeight;
    var origen = L.estado.documento.getElementById("pagina").getBoundingClientRect().left;
    return Math.floor((caja.left - origen + 1) / L.estado.paso) === L.estado.pagina;
  }
  function marcadorDeAqui() {
    if (!L.estado.documento) return null;
    return notas.filter(function (n) { return n.tipo === "marcador" && enEstaPagina(n); })[0];
  }
  function mirarMarcador() { botonMarcador.setAttribute("aria-pressed", marcadorDeAqui() ? "true" : "false"); }
  botonMarcador.addEventListener("click", function () {
    if (!L.estado.documento || L.inicio.solo_lectura) return;
    var puesto = marcadorDeAqui();
    if (puesto) { borrar(puesto); return; }
    // Hasta la primera letra: los saltos de línea del principio no están en
    // ninguna página, y un marcador puesto ahí no se vería nunca.
    var todo = L.estado.documento.getElementById("pagina").textContent;
    var desde = L.caracterVisible() || 0;
    desde += Math.max(0, todo.slice(desde).search(/\S/));
    var texto = todo.slice(desde, desde + 400);
    texto = texto.replace(/\s+/g, " ").trim();
    pedir(L.inicio.anotaciones, {
      tipo: "marcador", capitulo: L.estado.capitulo, nombre_capitulo: L.nombreCapitulo(L.estado.capitulo),
      desde: desde, hasta: desde, texto: texto.length > 90 ? texto.slice(0, 90) + "…" : texto, fraccion: L.fraccionLibro()
    }).then(function (r) { notas.push(r.anotacion); refrescar(); L.decir("Página marcada."); }).catch(fallo);
  });

  // ------------------------------------------------------------------ el panel
  function listar() {
    var lista = document.getElementById("lista-notas");
    lista.textContent = "";
    notas.sort(function (a, b) { return a.capitulo - b.capitulo || a.desde - b.desde; });
    if (!notas.length) {
      var vacio = document.createElement("li");
      vacio.className = "vacio"; vacio.textContent = "Todavía no hay nada en este libro.";
      lista.appendChild(vacio);
    }
    notas.forEach(function (n) {
      var li = document.createElement("li"), boton = document.createElement("button");
      var rotulo = document.createElement("b"), texto = document.createElement("span"), color = document.createElement("i");
      color.className = "marca " + n.color;
      rotulo.append(color, (n.tipo === "marcador" ? "Marcador · " : "") +
        (n.nombre_capitulo || "Capítulo " + (n.capitulo + 1)) + " · " + Math.round(n.fraccion * 100) + "%");
      texto.textContent = n.texto;
      boton.append(rotulo, texto);
      if (n.nota) { var em = document.createElement("em"); em.textContent = n.nota; boton.append(em); }
      boton.addEventListener("click", function () { L.saltar(n.capitulo, { caracter: n.desde, hasta: n.hasta }); });
      li.appendChild(boton);
      lista.appendChild(li);
    });
  }
})();
