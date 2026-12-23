"""Limpiar el HTML que viene de fuera (las sinopsis de los libros).

Se hace por lista de lo permitido y no quitando lo peligroso: siempre hay una
forma más de colar un guion que a quien escribió el filtro no se le ocurrió
(`<svg/onload=…>`, atributos sin comillas, `java&#115;cript:`…). Lo que no está
en la lista, desaparece; el texto se queda.
"""

from __future__ import annotations

from html import escape
from html.parser import HTMLParser

PERMITIDAS = {
    "p", "br", "b", "strong", "i", "em", "u", "s", "sub", "sup", "small", "blockquote",
    "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "div", "span", "hr", "a",
    "table", "thead", "tbody", "tr", "td", "th", "pre", "code", "dl", "dt", "dd", "cite", "q",
}
SIN_CIERRE = {"br", "hr"}
# De estas no se quiere ni lo de dentro.
FUERA_ENTERAS = {"script", "style", "iframe", "object", "noscript", "template", "title", "svg", "math"}


class _Limpiador(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.salida, self.abiertas, self.dentro_de = [], [], 0

    def handle_starttag(self, etiqueta, atributos):
        if etiqueta in FUERA_ENTERAS:
            self.dentro_de += 1
        if self.dentro_de or etiqueta not in PERMITIDAS:
            return
        extra = ""
        if etiqueta == "a":
            destino = (dict(atributos).get("href") or "").strip()
            if destino.lower().startswith(("http://", "https://", "mailto:")):
                extra = f' href="{escape(destino)}" target="_blank" rel="noopener noreferrer"'
        self.salida.append(f"<{etiqueta}{extra}>")
        if etiqueta not in SIN_CIERRE:
            self.abiertas.append(etiqueta)

    def handle_startendtag(self, etiqueta, atributos):
        if etiqueta in FUERA_ENTERAS:
            return
        self.handle_starttag(etiqueta, atributos)
        if etiqueta not in SIN_CIERRE:
            self.handle_endtag(etiqueta)

    def handle_endtag(self, etiqueta):
        if etiqueta in FUERA_ENTERAS:
            self.dentro_de = max(0, self.dentro_de - 1)
            return
        if self.dentro_de or etiqueta not in self.abiertas:
            return
        # Se cierran también las que se quedaron abiertas por el camino.
        while self.abiertas:
            ultima = self.abiertas.pop()
            self.salida.append(f"</{ultima}>")
            if ultima == etiqueta:
                break

    def handle_data(self, texto):
        if not self.dentro_de:
            self.salida.append(escape(texto, quote=False))

    def resultado(self):
        self.close()
        # Una sinopsis con un <div> sin cerrar descolocaba la página entera.
        return "".join(self.salida) + "".join(f"</{e}>" for e in reversed(self.abiertas))


def html_limpio(texto):
    limpiador = _Limpiador()
    limpiador.feed(texto or "")
    return limpiador.resultado()
