"""El catálogo y los ficheros: cada prueba, un fallo que hubo."""
import io
import threading
import time
import zipfile

import muestra
import pytest

from vidalibre import drm, ficheros, motor
from vidalibre.catalogo import ErrorCatalogo
from vidalibre.motor import ColaTrabajos, Trabajo

con_calibre = pytest.mark.skipif(not motor.hay_motor(), reason="sin Calibre")


def titulos(catalogo, consulta):
    return [catalogo.libro(i)["titulo"] for i in catalogo.buscar_ids(consulta)]


def test_busca_sin_tildes_y_con_varias_palabras(catalogo):
    assert titulos(catalogo, "galdos") == ["Fortunata y Jacinta"]
    assert titulos(catalogo, "DRÁCULA stoker") == ["Drácula"]
    assert titulos(catalogo, "verne isla")[0] == "La isla misteriosa"
    assert titulos(catalogo, "sherlock escarlata") == ["Estudio en escarlata"]
    assert titulos(catalogo, "%") == [] and titulos(catalogo, "_") == []


def test_el_titulo_pesa_mas_que_la_sinopsis(catalogo, por_titulo):
    with catalogo.escribir() as cx:
        catalogo.guardar_metadatos(cx, por_titulo("Niebla"), {"descripcion": "Nada que ver con Emma"})
    assert titulos(catalogo, "emma") == ["Emma", "Niebla"]


def test_el_indice_se_entera_de_los_cambios(catalogo, por_titulo):
    assert titulos(catalogo, "bruma") == []
    with catalogo.escribir() as cx:
        catalogo.guardar_metadatos(cx, por_titulo("Niebla"), {"titulo": "Bruma"})
    assert titulos(catalogo, "bruma") == ["Bruma"]


def test_relevancia_pagina_bien(catalogo):
    todos, total = catalogo.libros(busqueda="clasicos", orden="relevancia", por_pagina=100)
    una, _ = catalogo.libros(busqueda="clasicos", orden="relevancia", por_pagina=5)
    dos, _ = catalogo.libros(busqueda="clasicos", orden="relevancia", por_pagina=5, pagina=2)
    assert [l["id"] for l in una + dos] == [l["id"] for l in todos][:10]


def test_el_primer_autor_es_el_primero(catalogo, por_titulo):
    id_libro = por_titulo("Manifiesto de prueba")
    with catalogo.escribir() as cx:
        catalogo.guardar_metadatos(cx, id_libro, {"autores": ["Zoe Última", "Karl Marx"]})
    assert catalogo.libro(id_libro)["autores"] == ["Zoe Última", "Karl Marx"]


def test_autor_con_coma_como_lo_guarda_calibre(catalogo, por_titulo):
    id_libro = por_titulo("Emma")
    with catalogo.escribir() as cx:
        catalogo.guardar_metadatos(cx, id_libro, {"autores": ["Austen, Jane"]})
    with catalogo.conectar() as cx:
        assert cx.execute("SELECT 1 FROM authors WHERE name = 'Austen| Jane'").fetchone()
    assert catalogo.libro(id_libro)["autores"] == ["Austen, Jane"]
    assert catalogo.ids_filtrados(autor="Austen, Jane") == [id_libro]


def test_serie_cero(app, catalogo, por_titulo):
    id_libro = por_titulo("Emma")
    app.config["BIBLIOTECA"].guardar_edicion(id_libro, {"serie": "Precuelas", "indice_serie": 0})
    libro = catalogo.libro(id_libro)
    assert libro["indice_serie"] == 0
    assert ficheros.indice_de_serie(libro) == 0 and ficheros.indice_de_serie({}) == 1
    opf = (catalogo.raiz / libro["ruta"] / "metadata.opf").read_text(encoding="utf-8")
    assert 'calibre:series_index" content="0"' in opf


def test_libros_por_ids_igual_que_uno_a_uno(catalogo):
    ids = catalogo.ids_filtrados()
    lote = catalogo.libros_por_ids(ids)
    assert lote == {i: catalogo.libro(i) for i in ids}
    assert catalogo.libros_por_ids([]) == {} and catalogo.libro(9999) is None


def test_si_el_catalogo_falla_la_carpeta_vuelve(app, catalogo, por_titulo, monkeypatch):
    id_libro = por_titulo("Emma")
    antes = catalogo.libro(id_libro)
    def falla(*a, **k):
        raise ErrorCatalogo("no")
    monkeypatch.setattr(catalogo, "guardar_metadatos", falla)
    with pytest.raises(ErrorCatalogo):
        app.config["BIBLIOTECA"].guardar_edicion(id_libro, {"titulo": "Otro nombre"})
    monkeypatch.undo()
    despues = catalogo.libro(id_libro)
    assert despues["ruta"] == antes["ruta"]
    assert ficheros.ruta_fichero(catalogo.raiz, despues, "EPUB").is_file()


def test_renombrar_autor_mueve_y_junta(app, catalogo):
    assert app.config["BIBLIOTECA"].renombrar("autores", "Emily Brontë", "Charlotte Brontë") == 1
    ids = catalogo.ids_filtrados(autor="Charlotte Brontë")
    assert len(ids) == 2
    for i in ids:
        libro = catalogo.libro(i)
        assert libro["ruta"].startswith("Charlotte")
        assert ficheros.ruta_fichero(catalogo.raiz, libro, "EPUB").is_file()
    assert "Emily Brontë" not in [a["nombre"] for a in catalogo.categoria("autores")]


def test_cambiar_etiquetas_en_bloque(app, catalogo, por_titulo):
    ids = [por_titulo("Emma"), por_titulo("Drácula")]
    app.config["BIBLIOTECA"].cambiar_etiquetas(ids, poner=["Verano"], quitar=["romance"])
    assert catalogo.libro(ids[0])["etiquetas"] == ["Verano"]
    assert catalogo.libro(ids[1])["etiquetas"] == ["Terror", "Verano"]


def test_portada_que_no_es_imagen(catalogo, por_titulo):
    libro = catalogo.libro(por_titulo("Emma"))
    with pytest.raises(ErrorCatalogo):
        ficheros.guardar_portada(catalogo.raiz, libro, b"<html>no</html>")
    assert not ficheros.ruta_portada(catalogo.raiz, libro)


def test_la_cola_no_deja_trabajos_olvidados():
    cola, hechos = ColaTrabajos(), []
    for n in range(400):
        cola.encolar(Trabajo(f"t{n}", tipo="x"), lambda t: hechos.append(1))
        if n % 7 == 0:
            time.sleep(0.0005)
    tope = time.time() + 10
    while cola.activos() and time.time() < tope:
        time.sleep(0.01)
    assert len(hechos) == 400


def test_cancelar_corta_el_programa(monkeypatch):
    cola, salida = ColaTrabajos(), []
    trabajo = Trabajo("largo", tipo="x")
    cola.encolar(trabajo, lambda t: salida.append(motor._ejecutar(["sleep", "30"])))
    time.sleep(0.4)
    trabajo.cancelar = True
    principio = time.time()
    while not salida and time.time() - principio < 5:
        time.sleep(0.05)
    assert salida == [(False, "Cancelado.")]


def test_drm_no_relee_lo_que_no_cambia(tmp_path, monkeypatch):
    epub = muestra.crear_epub(tmp_path / "a.epub", "A", ["B"])
    primero = drm.estado(epub)
    monkeypatch.setattr(drm, "_mirar", lambda r: pytest.fail("lo ha vuelto a leer"))
    assert drm.estado(epub) == primero
    assert drm.estado(None) == drm.SIN_CANDADO


@con_calibre
def test_anadir_no_bloquea_el_catalogo(app, catalogo, tmp_path, monkeypatch):
    epub = muestra.crear_epub(tmp_path / "n.epub", "Nuevo", ["Alguien"], serie="S", indice_serie=0,
                              portada=muestra.crear_portada("Nuevo", "Alguien", 1))
    original, abiertas = motor.leer_fichero, []
    def espia(*a, **k):
        with catalogo.escribir() as cx:      # si estuviera bloqueado, fallaría aquí
            cx.execute("UPDATE books SET last_modified = last_modified WHERE id = 1")
        abiertas.append(1)
        return original(*a, **k)
    monkeypatch.setattr(motor, "leer_fichero", espia)
    id_libro, avisos = app.config["BIBLIOTECA"].anadir_libro(epub, "epub", mover=True)
    libro = catalogo.libro(id_libro)
    assert abiertas and not epub.exists() and avisos == []
    assert (libro["titulo"], libro["serie"], libro["indice_serie"]) == ("Nuevo", "S", 0)
    assert libro["tiene_portada"]


@con_calibre
def test_lo_que_se_da_a_mano_manda_y_lo_demas_sale_del_fichero(app, catalogo, tmp_path):
    epub = muestra.crear_epub(tmp_path / "g.epub", "Del fichero", ["X"])
    id_libro, _ = app.config["BIBLIOTECA"].anadir_libro(epub, "epub", metadatos={"titulo": "Mío", "autores": ["Yo"]})
    libro = catalogo.libro(id_libro)
    assert libro["titulo"] == "Mío" and libro["etiquetas"] == ["Prueba"]


def test_anadir_que_falla_no_deja_rastro(app, catalogo, tmp_path, monkeypatch):
    epub = muestra.crear_epub(tmp_path / "f.epub", "Falla", ["Nadie"])
    monkeypatch.setattr(motor, "leer_fichero", lambda *a, **k: ({"titulo": "Falla", "autores": ["Nadie"]}, None))
    monkeypatch.setattr(catalogo, "anadir_formato", lambda *a, **k: (_ for _ in ()).throw(ErrorCatalogo("x")))
    with pytest.raises(ErrorCatalogo):
        app.config["BIBLIOTECA"].anadir_libro(epub, "epub", mover=True)
    assert epub.exists() and not (catalogo.raiz / "Nadie").exists()
    assert catalogo.buscar_ids("falla") == []
