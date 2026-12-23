"""Las pantallas y la API."""
import io
import json
import re
import time

import muestra
import pytest

from vidalibre import fuentes, motor
from vidalibre.limpieza import html_limpio

con_calibre = pytest.mark.skipif(not motor.hay_motor(), reason="sin Calibre")

PANTALLAS = ["/", "/?q=verne", "/?agrupar=autor", "/?agrupar=genero", "/?estado=sin-leer", "/?estado=leido",
             "/?todo=1", "/catalogo?q=e", "/estantes/autores", "/estantes/series", "/estantes/etiquetas",
             "/libro/1", "/libro/1/editar", "/libro/1/leer", "/subir", "/convertir", "/descubrir",
             "/trabajos", "/trabajos.json", "/dispositivo", "/estado", "/acerca", "/lecturas",
             "/lecturas/estadisticas", "/notas", "/notas.md", "/revision", "/opds", "/opds/todos",
             "/api/buscar?q=verne", "/sin-conexion", "/sw.js"]


@pytest.mark.parametrize("ruta", PANTALLAS)
def test_todas_las_pantallas_abren(cliente, ruta):
    assert cliente.get(ruta).status_code == 200


@pytest.mark.parametrize("ruta", PANTALLAS)
def test_el_portatil_con_puente_tambien_abre(app, cliente, ruta):
    app.config["AJUSTES"].servidor = "http://127.0.0.1:9"
    respuesta = cliente.get(ruta)
    assert respuesta.status_code in (200, 302)


def test_estado_filtra_por_el_diario(cliente, catalogo, diario, por_titulo):
    libro = catalogo.libro(por_titulo("Emma"))
    diario.empezar(diario.asegurar_obra_de_libro(libro)["id"])
    assert "Emma" in cliente.get("/?estado=leyendo").text
    assert "Emma" not in cliente.get("/?estado=sin-leer").text


def test_error_de_libro_que_no_existe(cliente):
    assert cliente.get("/libro/9999").status_code == 404
    assert cliente.get("/libro/9999", headers={"X-Requested-With": "fetch"}).is_json


def test_ordenes_de_otra_web(cliente):
    datos = {"que": "poner-etiqueta", "etiqueta": "x", "ids": "1"}
    assert cliente.post("/en-bloque", data=datos, headers={"Origin": "https://malo.example"}).status_code == 403
    assert cliente.post("/en-bloque", data=datos, headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert cliente.post("/en-bloque", data=datos, headers={"Origin": "http://localhost"}).status_code == 302
    assert cliente.post("/en-bloque", data=datos).status_code == 302      # el puente


def test_en_bloque_no_sale_de_la_web(cliente):
    for volver in ("//malo.example", "https://malo.example", "/\\malo.example"):
        r = cliente.post("/en-bloque", data={"que": "quiero", "ids": "1", "volver": volver})
        assert r.headers["Location"] == "/"


def test_comprime_y_guarda_lo_versionado(cliente):
    r = cliente.get("/", headers={"Accept-Encoding": "gzip"})
    assert r.headers["Content-Encoding"] == "gzip" and len(r.data) < 15000
    r = cliente.get("/estatico/estilo.css?v=1", headers={"Accept-Encoding": "gzip"})
    assert "immutable" in r.headers["Cache-Control"] and r.headers["Content-Encoding"] == "gzip"


def test_epub_y_libros_no_se_comprimen(cliente):
    r = cliente.get("/libro/1/descargar/epub", headers={"Accept-Encoding": "gzip"})
    assert r.status_code == 200 and "Content-Encoding" not in r.headers and r.data[:2] == b"PK"


@pytest.mark.parametrize("malo", [
    "<svg/onload=alert(1)>", "<img src=x onerror=alert(1)>", "<a href='java&#115;cript:alert(1)'>x</a>",
    "<script>alert(1)</script>", "<p onclick=alert(1)>x</p>", "<iframe src=//x></iframe>"])
def test_sinopsis_sin_guiones(malo):
    limpio = html_limpio(malo)
    assert not re.search(r"alert|on\w+=|script:", limpio)


def test_sinopsis_se_conserva_y_se_cierra():
    assert html_limpio("<div><p>Hola <b>tú</p>") == "<div><p>Hola <b>tú</b></p></div>"
    assert html_limpio("a<br/>b & c") == "a<br>b &amp; c"


@pytest.mark.parametrize("url", ["file:///etc/passwd", "http://127.0.0.1/x", "http://192.168.1.1/",
                                 "https://malo.example/gutenberg.org", "https://xgutenberg.org/"])
def test_fuentes_solo_de_donde_toca(url):
    with pytest.raises(fuentes.ErrorFuente):
        fuentes._comprobar_url(url)
    fuentes._comprobar_url("https://www.gutenberg.org/ebooks/1.epub")


def test_portada_ajena_no_mira_en_casa():
    with pytest.raises(fuentes.ErrorFuente):
        fuentes._comprobar_url("http://127.0.0.1/foto.jpg", solo_conocidos=False)


def test_descarga_de_trabajo_con_id_raro(cliente):
    assert cliente.get("/trabajos/../descargar/x").status_code == 404
    assert cliente.get("/trabajos/%2e%2e/descargar/clave.txt").status_code == 404


def test_api_con_basura(cliente):
    assert cliente.post("/api/posicion", json={"libro": "x"}).status_code == 400
    assert cliente.post("/api/registrar-formato", json={"libro": 1, "formato": "../x"}).status_code == 400
    assert cliente.post("/libro/1/leer/posicion", json={"fraccion": "x"}).status_code == 400


def test_opds_conserva_la_busqueda(cliente, tmp_path):
    texto = cliente.get("/opds/todos").text
    assert "<updated>" in texto and "&lt;p&gt;" not in texto


def test_fecha_se_puede_borrar(cliente, catalogo):
    datos = {"titulo": "Don Quijote de la Mancha", "autores": "Miguel de Cervantes", "publicado": ""}
    cliente.post("/libro/1/editar", data=datos)
    assert catalogo.libro(1)["publicado"].startswith("0101")
    assert "0101" not in cliente.get("/libro/1").text
    assert 'value="0101' not in cliente.get("/libro/1/editar").text


# ------------------------------------------------------------------ el lector
def test_epub_roto_no_revienta(cliente, catalogo):
    libro = catalogo.libro(1)
    ruta = next((catalogo.raiz / libro["ruta"]).glob("*.epub"))
    ruta.write_bytes(b"PK esto no es un epub")
    assert cliente.get("/libro/1/leer").status_code < 500


def test_el_capitulo_va_con_candado(cliente):
    r = cliente.get("/libro/1/leer/pagina/0")
    if r.status_code == 404:
        pytest.skip("la ruta del capítulo es otra")
    assert "default-src 'none'" in r.headers["Content-Security-Policy"]


def test_subrayar_editar_exportar_y_borrar(cliente):
    r = cliente.post("/libro/1/anotaciones", json={
        "tipo": "subrayado", "capitulo": 0, "nombre_capitulo": "Capítulo 1", "desde": 5, "hasta": 20,
        "texto": "la tarde caía", "color": "verde", "fraccion": .1})
    ident = r.get_json()["anotacion"]["id"]
    assert cliente.post(f"/anotaciones/{ident}", json={"nota": "bonito"}).get_json()["anotacion"]["nota"] == "bonito"
    texto = cliente.get("/notas.md?libro=1").text
    assert "> la tarde caía" in texto and "**Nota:** bonito" in texto and texto.startswith("# Don Quijote")
    assert "la tarde caía" in cliente.get("/notas?q=CAIA").text
    assert "la tarde caía" in cliente.get("/libro/1").text
    cliente.post(f"/anotaciones/{ident}/borrar", json={})
    assert cliente.get("/libro/1/anotaciones").get_json() == {"anotaciones": []}


@pytest.mark.parametrize("malo", [{}, {"tipo": "x"}, {"tipo": "subrayado", "desde": 9, "hasta": 3, "texto": "a"},
                                  {"tipo": "marcador", "capitulo": "nada"}])
def test_anotacion_que_no_vale(cliente, malo):
    assert cliente.post("/libro/1/anotaciones", json=malo).status_code == 400


def test_borrar_un_libro_leido_conserva_el_diario(cliente, catalogo, diario):
    obra = diario.asegurar_obra_de_libro(catalogo.libro(1))["id"]
    diario.empezar(obra)
    cliente.post("/libro/1/anotaciones", json={"tipo": "marcador", "capitulo": 1})
    ruta = catalogo.raiz / catalogo.libro(1)["ruta"]
    cliente.post("/libro/1/accion/borrar", data={"confirmar": "Don Quijote de la Mancha"})
    if catalogo.libro(1):
        pytest.fail("no se ha borrado")
    assert not ruta.exists() and diario.obra(obra)["libro"] is None
    assert cliente.get("/lecturas").status_code == 200 and cliente.get("/notas").status_code == 200
    assert cliente.get(f"/lecturas/obra/{obra}").status_code == 200


# --------------------------------------------------------------- con Calibre
def _esperar(cliente):
    tope = time.time() + 120
    while time.time() < tope:
        datos = cliente.get("/trabajos.json").get_json()["trabajos"]
        if not [t for t in datos if t["estado"] in ("en cola", "en marcha")]:
            return
        time.sleep(0.3)
    pytest.fail("no acaba")


@con_calibre
def test_markdown_en_bloque_se_puede_descargar(app, cliente):
    r = cliente.post("/convertir", data={"formato": "md", "destino": "biblioteca", "alcance": "seleccion",
                                         "ids": ["1", "2"]})
    assert r.status_code == 302
    _esperar(cliente)
    trabajo = app.config["COLA"].trabajo(app.config["COLA"].listar()[0]["id"])
    descargas = [x["descarga"] for x in trabajo.resultados if x.get("descarga")]
    assert len(descargas) == 2, [vars(trabajo)]
    r = cliente.get(f"/trabajos/{trabajo.id}/descargar/{descargas[0]}")
    assert r.status_code == 200 and "Capítulo 1" in r.data.decode()
