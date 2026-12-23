"""Lo que se le hace a cada petición y a cada respuesta, sea de la pantalla que sea.

- **Comprimir**: la portada de la biblioteca son 40 KB de HTML que comprimidos
  se quedan en 5. Por el WiFi de casa da igual; por Tailscale desde la calle, no.
- **Guardar en el navegador** lo que lleva marca de versión (`?v=`): al cambiar
  la versión cambia la dirección, así que se puede guardar para siempre.
- **No dejar que otra web dé órdenes**: Vidalibre no tiene contraseña porque
  solo se ve desde casa, pero el navegador sí está en casa. Sin esto, una página
  cualquiera abierta en otra pestaña podía mandar un formulario de borrar libros.
"""

from __future__ import annotations

import gzip
import os
import secrets
from urllib.parse import urlparse

from flask import abort, request

COMPRIMIBLES = ("text/", "application/json", "application/javascript", "image/svg+xml",
                "application/atom+xml", "application/manifest+json")


def _viene_de_otra_web():
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return False
    # Lo dice el propio navegador, cuando la conexión es segura.
    procedencia = request.headers.get("Sec-Fetch-Site")
    if procedencia:
        return procedencia == "cross-site"
    # Si no, el origen. Sin cabecera no hay navegador de por medio: es la copia
    # del portátil (`puente.py`) o un guion de casa, y esos pueden pasar.
    origen = request.headers.get("Origin")
    if not origen:
        return False
    sitio = urlparse(origen).netloc.lower()
    propios = {request.host.lower(), request.headers.get("X-Forwarded-Host", "").lower()}
    return sitio not in propios


def _comprimir(respuesta):
    if (respuesta.status_code != 200
            or "gzip" not in request.headers.get("Accept-Encoding", "").lower()
            or respuesta.headers.get("Content-Encoding")
            or not (respuesta.mimetype or "").startswith(COMPRIMIBLES)):
        return respuesta
    # Los ficheros de `estatico/` llegan sin leer, listos para mandarse a trozos.
    if respuesta.direct_passthrough:
        if not request.path.startswith("/estatico/"):
            return respuesta          # un libro en .txt o .html: tal cual
        respuesta.direct_passthrough = False
    datos = respuesta.get_data()
    if len(datos) < 1000:
        return respuesta
    respuesta.set_data(gzip.compress(datos, compresslevel=5, mtime=0))
    respuesta.headers["Content-Encoding"] = "gzip"
    respuesta.vary.add("Accept-Encoding")
    etiqueta, _debil = respuesta.get_etag()
    if etiqueta:
        respuesta.set_etag(etiqueta, weak=True)
    return respuesta


def instalar(app):
    @app.before_request
    def _solo_desde_aqui():
        if _viene_de_otra_web():
            abort(403, "Esa orden venía de otra página web y no la he hecho.")

    @app.after_request
    def _rematar(respuesta):
        respuesta.headers.setdefault("X-Content-Type-Options", "nosniff")
        respuesta.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        respuesta.headers.setdefault("Referrer-Policy", "same-origin")
        if request.path.startswith("/estatico/") and (
                request.args.get("v") or request.path.startswith("/estatico/fuentes/")):
            respuesta.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return _comprimir(respuesta)


def clave_de_sesion(ajustes):
    """La clave que firma los avisos, propia de cada instalación.

    Se inventa la primera vez y se guarda junto a los demás datos. Antes, si no
    se ponía a mano, era la misma en todas partes y estaba escrita en GitHub.
    """
    if os.environ.get("VIDALIBRE_CLAVE"):
        return os.environ["VIDALIBRE_CLAVE"]
    fichero = ajustes.datos / "clave.txt"
    try:
        guardada = fichero.read_text(encoding="utf-8").strip()
        if guardada:
            return guardada
    except OSError:
        pass
    nueva = secrets.token_hex(32)
    try:
        fichero.write_text(nueva, encoding="utf-8")
        fichero.chmod(0o600)
    except OSError:
        pass
    return nueva
