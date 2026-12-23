"""Una biblioteca de mentira para las pruebas: catálogo de Calibre y EPUB.

Se usa desde las pruebas y también a mano, para tener algo que enseñar sin
tocar la biblioteca de verdad:

    python tests/muestra.py /tmp/biblioteca 40
"""

from __future__ import annotations

import io
import sqlite3
import sys
import zipfile
from html import escape
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

ESQUEMA = Path(__file__).with_name("esquema_calibre.sql")

# Clásicos de dominio público: título, autores, serie, nº, etiquetas, año, idioma.
LIBROS = [
    ("Don Quijote de la Mancha", ["Miguel de Cervantes"], "", 1, ["Clásicos", "Humor"], 1605, "spa"),
    ("La vuelta al mundo en ochenta días", ["Julio Verne"], "Viajes extraordinarios", 11, ["Aventuras"], 1872, "spa"),
    ("Veinte mil leguas de viaje submarino", ["Julio Verne"], "Viajes extraordinarios", 6, ["Aventuras", "Ciencia ficción"], 1870, "spa"),
    ("La isla misteriosa", ["Julio Verne"], "Viajes extraordinarios", 12, ["Aventuras"], 1875, "spa"),
    ("Frankenstein", ["Mary Shelley"], "", 1, ["Terror", "Ciencia ficción"], 1818, "spa"),
    ("Drácula", ["Bram Stoker"], "", 1, ["Terror"], 1897, "spa"),
    ("Orgullo y prejuicio", ["Jane Austen"], "", 1, ["Romance", "Clásicos"], 1813, "spa"),
    ("Emma", ["Jane Austen"], "", 1, ["Romance"], 1815, "spa"),
    ("Persuasión", ["Jane Austen"], "", 1, ["Romance"], 1817, "spa"),
    ("La máquina del tiempo", ["H. G. Wells"], "", 1, ["Ciencia ficción"], 1895, "spa"),
    ("La guerra de los mundos", ["H. G. Wells"], "", 1, ["Ciencia ficción"], 1898, "spa"),
    ("Estudio en escarlata", ["Arthur Conan Doyle"], "Sherlock Holmes", 1, ["Misterio"], 1887, "spa"),
    ("El signo de los cuatro", ["Arthur Conan Doyle"], "Sherlock Holmes", 2, ["Misterio"], 1890, "spa"),
    ("El sabueso de los Baskerville", ["Arthur Conan Doyle"], "Sherlock Holmes", 3, ["Misterio"], 1902, "spa"),
    ("Cumbres borrascosas", ["Emily Brontë"], "", 1, ["Romance", "Clásicos"], 1847, "spa"),
    ("Jane Eyre", ["Charlotte Brontë"], "", 1, ["Romance", "Clásicos"], 1847, "spa"),
    ("Moby Dick", ["Herman Melville"], "", 1, ["Aventuras", "Clásicos"], 1851, "eng"),
    ("Crimen y castigo", ["Fiódor Dostoyevski"], "", 1, ["Clásicos"], 1866, "spa"),
    ("Fortunata y Jacinta", ["Benito Pérez Galdós"], "", 1, ["Clásicos"], 1887, "spa"),
    ("La Regenta", ["Leopoldo Alas"], "", 1, ["Clásicos"], 1884, "spa"),
    ("Niebla", ["Miguel de Unamuno"], "", 1, ["Clásicos"], 1914, "spa"),
    ("El retrato de Dorian Gray", ["Oscar Wilde"], "", 1, ["Clásicos", "Terror"], 1890, "spa"),
    ("La metamorfosis", ["Franz Kafka"], "", 1, ["Clásicos"], 1915, "spa"),
    ("Manifiesto de prueba", ["Karl Marx", "Friedrich Engels"], "", 1, ["Ensayo"], 1848, "spa"),
]

PARRAFO = ("En un lugar cuyo nombre no viene al caso, la tarde caía despacio sobre los tejados "
           "y nadie tenía prisa por encender la luz. El corazón de la casa latía en la cocina, "
           "donde siempre había alguien contando una historia que empezaba igual y acababa distinta. ")


def crear_epub(ruta, titulo, autores, capitulos=5, parrafos=24, extra="", portada=None,
               indice_serie=None, serie=""):
    """Un EPUB 2 mínimo pero correcto: con índice, estilos e imagen de cubierta."""
    ruta = Path(ruta)
    ruta.parent.mkdir(parents=True, exist_ok=True)
    piezas = [f'<item id="c{i}" href="c{i}.xhtml" media-type="application/xhtml+xml"/>'
              for i in range(capitulos)]
    if portada:
        piezas.append('<item id="cubierta" href="cubierta.jpg" media-type="image/jpeg"/>')
    metas = '<meta name="cover" content="cubierta"/>' if portada else ""
    if serie:
        metas += f'<meta name="calibre:series" content="{escape(serie)}"/>'
        metas += f'<meta name="calibre:series_index" content="{indice_serie}"/>'
    creadores = "".join(f'<dc:creator opf:role="aut">{escape(a)}</dc:creator>' for a in autores)
    opf = f"""<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="u" version="2.0">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
<dc:title>{escape(titulo)}</dc:title>{creadores}<dc:language>es</dc:language>
<dc:subject>Prueba</dc:subject>
<dc:identifier id="u">x-{escape(titulo)}</dc:identifier>{metas}</metadata>
<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="e.css" media-type="text/css"/>{''.join(piezas)}</manifest>
<spine toc="ncx">{''.join(f'<itemref idref="c{i}"/>' for i in range(capitulos))}</spine></package>"""
    puntos = "".join(
        f'<navPoint id="n{i}" playOrder="{i + 1}"><navLabel><text>Capítulo {i + 1}</text></navLabel>'
        f'<content src="c{i}.xhtml"/></navPoint>' for i in range(capitulos))
    with zipfile.ZipFile(ruta, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("mimetype", "application/epub+zip", zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml",
                   '<?xml version="1.0"?><container version="1.0" '
                   'xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>'
                   '<rootfile full-path="OEBPS/content.opf" '
                   'media-type="application/oebps-package+xml"/></rootfiles></container>')
        z.writestr("OEBPS/content.opf", opf)
        z.writestr("OEBPS/toc.ncx",
                   '<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" '
                   f'version="2005-1"><navMap>{puntos}</navMap></ncx>')
        z.writestr("OEBPS/e.css", "p{text-indent:1.2em;margin:0 0 .4em}")
        for i in range(capitulos):
            cuerpo = "".join(f"<p>{PARRAFO}Párrafo {n} del capítulo {i + 1}.</p>"
                             for n in range(parrafos))
            z.writestr(f"OEBPS/c{i}.xhtml",
                       '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head>'
                       '<title>x</title><link rel="stylesheet" href="e.css"/></head><body>'
                       f"<h1>Capítulo {i + 1}</h1>{extra if i == 0 else ''}{cuerpo}</body></html>")
        if portada:
            z.writestr("OEBPS/cubierta.jpg", portada)
    return ruta


def crear_portada(titulo, autor, numero):
    """Una cubierta tipográfica, para que la rejilla no sea toda gris."""
    import textwrap

    from PIL import Image, ImageDraw, ImageFont

    fondos = ["#1d3b53", "#7a2e2e", "#27524a", "#b0803a", "#3d2f55", "#87492b", "#20262e", "#5b6b3a",
              "#9b3d4f", "#24557a"]
    imagen = Image.new("RGB", (800, 1200), fondos[numero % len(fondos)])
    d = ImageDraw.Draw(imagen)

    def letra(cuerpo):
        try:
            return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf", cuerpo)
        except OSError:
            return ImageFont.load_default(cuerpo)

    if numero % 3 == 0:
        d.ellipse((180, 620, 940, 1380), fill="#e8dcc0")
    elif numero % 3 == 1:
        for y in range(700, 1200, 60):
            d.rectangle((0, y, 800, y + 22), fill="#e0c892")
    else:
        d.polygon([(0, 1200), (420, 640), (800, 1200)], fill="#d7cdb8")
    d.multiline_text((70, 90), "\n".join(textwrap.wrap(titulo, 13)), font=letra(82), fill="#fbf5e6",
                     spacing=14)
    d.text((72, 1100), autor, font=letra(38), fill="#15181b" if numero % 3 != 2 else "#30251a")
    salida = io.BytesIO()
    imagen.save(salida, "JPEG", quality=85)
    return salida.getvalue()


def crear_catalogo(raiz):
    raiz = Path(raiz)
    raiz.mkdir(parents=True, exist_ok=True)
    cx = sqlite3.connect(raiz / "metadata.db")
    cx.executescript(ESQUEMA.read_text(encoding="utf-8"))
    cx.close()
    return raiz


def crear_biblioteca(raiz, cuantos=len(LIBROS), portadas=False, ficheros_epub=True):
    """Crea la biblioteca directamente (sin pasar por Calibre) y devuelve sus ids."""
    from vidalibre import ficheros
    from vidalibre.catalogo import Catalogo

    raiz = crear_catalogo(raiz)
    catalogo = Catalogo(raiz)
    ids = []
    with catalogo.escribir() as cx:
        for n in range(cuantos):
            titulo, autores, serie, indice, etiquetas, anio, idioma = LIBROS[n % len(LIBROS)]
            if n >= len(LIBROS):
                titulo = f"{titulo} (tomo {n // len(LIBROS) + 1})"
            id_libro = catalogo.crear_libro(
                cx, titulo, autores, "x", publicado=f"{anio}-01-01 00:00:00+00:00",
                anadido=f"2026-{1 + n % 9:02d}-{1 + n % 27:02d} 10:00:00+00:00")
            ruta = ficheros.carpeta_relativa(titulo, autores[0], id_libro)
            catalogo.fijar_ruta(cx, id_libro, ruta)
            catalogo.guardar_metadatos(cx, id_libro, {
                "serie": serie, "indice_serie": indice, "etiquetas": etiquetas,
                "idiomas": [idioma], "editorial": "Clásicos de casa",
                "descripcion": f"<p><b>{escape(titulo)}</b>, de {escape(autores[0])}. {PARRAFO}</p>",
                "tiene_portada": portadas,
            })
            base = ficheros.nombre_base(titulo, autores[0])
            tamano = 1000
            if ficheros_epub:
                imagen = crear_portada(titulo, autores[0], n) if portadas else None
                epub = crear_epub(raiz / ruta / f"{base}.epub", titulo, autores,
                                  capitulos=6, portada=imagen)
                tamano = epub.stat().st_size
                if imagen:
                    (raiz / ruta / "cover.jpg").write_bytes(imagen)
            catalogo.anadir_formato(cx, id_libro, "epub", base, tamano)
            ids.append(id_libro)
    return ids


if __name__ == "__main__":
    destino = Path(sys.argv[1])
    print(len(crear_biblioteca(destino, int(sys.argv[2]) if len(sys.argv) > 2 else len(LIBROS),
                               portadas=True)), "libros en", destino)
