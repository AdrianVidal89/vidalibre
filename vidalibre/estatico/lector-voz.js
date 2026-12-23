/* Leer en voz alta, con las voces que trae el propio aparato.
 *
 * Se va frase a frase: así se puede marcar la que suena, pasar la página a su
 * tiempo y esquivar el corte que hacen algunos navegadores a los 15 segundos.
 */
(function () {
  "use strict";
  var L = window.Lector, habla = window.speechSynthesis;
  if (!L || !habla || !window.SpeechSynthesisUtterance) return;
  var boton = document.getElementById("voz"), barra = document.getElementById("barra-voz");
  var ritmo = document.getElementById("ritmo"), voces = document.getElementById("voces"), dormir = document.getElementById("dormir");
  boton.hidden = false;

  var frases = [], cual = 0, sonando = false, turno = 0, hastaCuando = 0;
  var gustos = {};
  try { gustos = JSON.parse(localStorage.getItem("vidalibre:voz") || "{}"); } catch (e) {}
  ritmo.value = gustos.ritmo || "1";
  function recordar() { try { localStorage.setItem("vidalibre:voz", JSON.stringify(gustos)); } catch (e) {} }

  function ponerVoces() {
    var idioma = (L.inicio.idioma || "es").slice(0, 2).toLowerCase();
    var todas = habla.getVoices();
    var mias = todas.filter(function (v) { return v.lang.toLowerCase().indexOf(idioma) === 0; });
    if (!mias.length) mias = todas;
    voces.textContent = "";
    mias.forEach(function (v) {
      var o = document.createElement("option");
      o.value = v.voiceURI; o.textContent = v.name.replace(/\s*\(.*\)$/, "");
      o.selected = v.voiceURI === gustos.voz;
      voces.appendChild(o);
    });
    voces.hidden = mias.length < 2;
  }
  ponerVoces();
  if (habla.addEventListener) habla.addEventListener("voiceschanged", ponerVoces);

  // El capítulo, en frases con su sitio. Los párrafos no se mezclan.
  function partir() {
    var pagina = L.estado.documento.getElementById("pagina");
    var paseo = L.estado.documento.createTreeWalker(pagina, 4), nodo, van = 0, bloques = [], ultimo = null;
    while ((nodo = paseo.nextNode())) {
      var bloque = nodo.parentElement.closest("p,h1,h2,h3,h4,h5,h6,li,blockquote,td,dt,dd,pre,div,section") || pagina;
      if (bloque !== ultimo) { bloques.push({ desde: van, texto: "" }); ultimo = bloque; }
      bloques[bloques.length - 1].texto += nodo.data;
      van += nodo.data.length;
    }
    frases = [];
    bloques.forEach(function (b) {
      var patron = /[^.!?…]+(?:[.!?…]+["»”’)\]]*|$)/g, r;
      while ((r = patron.exec(b.texto))) {
        var inicio = r.index, resto = r[0];
        // Una frase de medio folio se parte por una coma.
        while (resto.length > 260) {
          var corte = Math.max(resto.lastIndexOf(", ", 240), resto.lastIndexOf("; ", 240));
          if (corte < 60) corte = resto.lastIndexOf(" ", 240);
          if (corte < 1) corte = 240;
          meter(b.desde + inicio, resto.slice(0, corte + 1));
          inicio += corte + 1; resto = resto.slice(corte + 1);
        }
        meter(b.desde + inicio, resto);
      }
    });
    function meter(desde, texto) {
      if (/[\p{L}\p{N}]/u.test(texto)) frases.push({ desde: desde, hasta: desde + texto.length, texto: texto.replace(/\s+/g, " ").trim() });
    }
  }

  function pintar(frase) {
    var ventana = L.marco.contentWindow;
    if (!ventana.Highlight || !ventana.CSS.highlights) return;
    if (!frase) { ventana.CSS.highlights.delete("voz"); return; }
    var rango = L.rangoDe(frase.desde, frase.hasta);
    if (rango) ventana.CSS.highlights.set("voz", new ventana.Highlight(rango));
  }

  function decir() {
    var mio = ++turno;
    habla.cancel();
    if (!L.estado.documento) return;
    if (cual >= frases.length) return finDeCapitulo();
    if (hastaCuando && Date.now() > hastaCuando) return parar("Lectura en voz alta apagada, como pediste.");
    var frase = frases[cual];
    pintar(frase);
    L.irACaracter(frase.desde, true);
    var u = new SpeechSynthesisUtterance(frase.texto);
    var voz = habla.getVoices().filter(function (v) { return v.voiceURI === voces.value; })[0];
    if (voz) { u.voice = voz; u.lang = voz.lang; } else u.lang = L.inicio.idioma || "es";
    u.rate = parseFloat(ritmo.value) || 1;
    u.onend = function () { if (mio === turno && sonando) { cual++; decir(); } };
    u.onerror = function (e) {
      if (mio !== turno || e.error === "interrupted" || e.error === "canceled") return;
      pausar();
      L.decir("La voz de este aparato no ha funcionado.");
    };
    habla.speak(u);
  }
  function finDeCapitulo() {
    pintar(null);
    if (dormir.value === "capitulo") return parar("Fin del capítulo.");
    if (L.estado.capitulo + 1 >= L.inicio.capitulos) return parar("Fin del libro.");
    L.cargarCapitulo(L.estado.capitulo + 1, {});     // sigue sola al llegar
  }
  L.avisos.capitulo.push(function () {
    if (barra.hidden) return;
    partir(); cual = 0;
    // Si se ha saltado a mitad de capítulo, se empieza por lo que se ve.
    setTimeout(function () { if (!barra.hidden) { colocarse(); if (sonando) decir(); } }, 60);
  });
  function colocarse() {
    var visto = L.caracterVisible() || 0;
    cual = 0;
    while (cual < frases.length - 1 && frases[cual].hasta <= visto) cual++;
  }

  function empezar() {
    if (!L.estado.documento) return;
    partir(); colocarse();
    barra.hidden = false; document.body.classList.add("con-voz");
    seguir();
  }
  function seguir() {
    sonando = true; barra.classList.remove("parada");
    barra.querySelector('[data-voz="pausa"]').setAttribute("aria-label", "Pausa");
    ponerHora();
    decir();
  }
  // Pausar de verdad falla en muchos Android: se corta y se repite la frase.
  function pausar() {
    sonando = false; turno++; habla.cancel(); barra.classList.add("parada");
    barra.querySelector('[data-voz="pausa"]').setAttribute("aria-label", "Seguir");
  }
  function parar(motivo) {
    pausar(); pintar(null);
    barra.hidden = true; document.body.classList.remove("con-voz");
    dormir.value = "0"; hastaCuando = 0;
    if (motivo && L.decir) L.decir(motivo);
  }
  function ponerHora() {
    var minutos = parseInt(dormir.value, 10);
    hastaCuando = minutos ? Date.now() + minutos * 60000 : 0;
  }

  boton.addEventListener("click", function () { if (barra.hidden) empezar(); else parar(); });
  barra.addEventListener("click", function (e) {
    var b = e.target.closest("[data-voz]");
    if (!b) return;
    if (b.dataset.voz === "cerrar") return parar();
    if (b.dataset.voz === "pausa") return sonando ? pausar() : seguir();
    cual = Math.max(0, Math.min(frases.length - 1, cual + (b.dataset.voz === "atras" ? -1 : 1)));
    if (sonando) decir(); else { pintar(frases[cual]); L.irACaracter(frases[cual].desde, true); }
  });
  ritmo.addEventListener("change", function () { gustos.ritmo = ritmo.value; recordar(); if (sonando) decir(); });
  voces.addEventListener("change", function () { gustos.voz = voces.value; recordar(); if (sonando) decir(); });
  dormir.addEventListener("change", ponerHora);
  window.addEventListener("pagehide", function () { habla.cancel(); });
})();
