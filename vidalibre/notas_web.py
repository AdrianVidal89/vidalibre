"""Subrayados, notas, marcadores y tiempo de lectura.

Se guardan en el diario (`lecturas.db`), que solo existe en la biblioteca de
casa. La copia del portátil no tiene uno propio: lo que se subraya leyendo allí
se le manda al NAS por el puente, y se lee de él. Así hay un solo cuaderno.
"""

from __future__ import annotations

import re

from flask import (Blueprint, Response, abort, current_app, flash, jsonify, redirect,
                   render_template, request, url_for)

from .lecturas_web import _en_casa, registro, registro_aqui
from .puente import ErrorPuente

paginas_notas = Blueprint("notas", __name__)


def _libro_o_404(id_libro):
    datos = current_app.config["CATALOGO"].fichas_basicas([id_libro]).get(id_libro)
    if not datos:
        abort(404)
    return datos


def _comprobar_escritura():
    if current_app.config["AJUSTES"].solo_lectura:
        abort(403, "Vidalibre está en modo de solo lectura.")


def _pedir_a_casa(datos=None):
    """La misma petición, a la biblioteca de casa, y su respuesta de vuelta."""
    try:
        return jsonify(current_app.config["PUENTE"].json(request.path, datos))
    except ErrorPuente as ex:
        return jsonify({"error": str(ex)}), 502


def _cuerpo():
    cuerpo = request.get_json(silent=True)
    return cuerpo if isinstance(cuerpo, dict) else {}


# ------------------------------------------------------------- desde el lector
@paginas_notas.route("/libro/<int:id_libro>/anotaciones")
def del_libro(id_libro):
    if not registro_aqui():
        return _pedir_a_casa()
    return jsonify({"anotaciones": registro().anotaciones(id_libro)})


@paginas_notas.route("/libro/<int:id_libro>/anotaciones", methods=["POST"])
def anotar(id_libro):
    _comprobar_escritura()
    if not registro_aqui():
        return _pedir_a_casa(_cuerpo())
    datos = current_app.config["CATALOGO"].libro(id_libro)
    if not datos:
        abort(404)
    try:
        return jsonify({"anotacion": registro().anotar(datos, _cuerpo())})
    except ValueError as ex:
        return jsonify({"error": str(ex)}), 400


@paginas_notas.route("/anotaciones/<int:id_anotacion>", methods=["POST"])
def cambiar(id_anotacion):
    _comprobar_escritura()
    if not registro_aqui():
        return _pedir_a_casa(_cuerpo())
    cuerpo = _cuerpo()
    anotacion = registro().cambiar_anotacion(id_anotacion, cuerpo.get("nota"), cuerpo.get("color"))
    if not anotacion:
        abort(404)
    return jsonify({"anotacion": anotacion})


@paginas_notas.route("/anotaciones/<int:id_anotacion>/borrar", methods=["POST"])
def borrar(id_anotacion):
    _comprobar_escritura()
    if not registro_aqui():
        return _pedir_a_casa({})
    registro().borrar_anotacion(id_anotacion)
    if request.form.get("volver"):
        flash("Borrado.", "ok")
        return redirect(url_for("notas.cuaderno"))
    return jsonify({"borrada": True})


@paginas_notas.route("/libro/<int:id_libro>/sesion", methods=["POST"])
def sesion(id_libro):
    """Un rato de lectura, que manda el lector solo cada par de minutos."""
    if current_app.config["AJUSTES"].solo_lectura:
        return jsonify({"apuntado": False})
    if not registro_aqui():
        return _pedir_a_casa(_cuerpo())
    _libro_o_404(id_libro)
    try:
        registro().apuntar_sesion(id_libro, _cuerpo().get("segundos"), _cuerpo().get("palabras"))
    except (TypeError, ValueError):
        abort(400)
    return jsonify({"apuntado": True})


# ---------------------------------------------------------------- el cuaderno
def _por_libro(anotaciones):
    grupos = {}
    for a in anotaciones:
        grupo = grupos.setdefault(a["libro"], {
            "id": a["libro"], "titulo": a["titulo"], "autores": a["autores"],
            "anotaciones": [], "ultima": ""})
        grupo["anotaciones"].append(a)
        grupo["ultima"] = max(grupo["ultima"], a["actualizada"])
    # El libro donde se ha anotado hace menos, arriba.
    lista = sorted(grupos.values(), key=lambda g: g["ultima"], reverse=True)
    fichas = current_app.config["CATALOGO"].fichas_basicas(list(grupos))
    for grupo in lista:
        grupo["ficha"] = fichas.get(grupo["id"])
    return lista


@paginas_notas.route("/notas")
def cuaderno():
    if not registro_aqui():
        return render_template("lecturas_fuera_de_casa.html", seccion="lecturas",
                               enlace=_en_casa("/notas"))
    consulta = request.args.get("q", "").strip()
    anotaciones = registro().anotaciones(request.args.get("libro", type=int), consulta)
    return render_template("notas.html", seccion="lecturas", consulta=consulta,
                           libros=_por_libro(anotaciones), total=len(anotaciones))


def _markdown(libros):
    """En Markdown, que es lo que entienden Obsidian y compañía."""
    lineas = []
    for libro in libros:
        lineas += [f"# {libro['titulo']}", ""]
        if libro["autores"]:
            lineas += [f"*{', '.join(libro['autores'])}*", ""]
        capitulo = None
        for a in libro["anotaciones"]:
            nombre = a["nombre_capitulo"] or f"Capítulo {a['capitulo'] + 1}"
            if nombre != capitulo:
                lineas += [f"## {nombre}", ""]
                capitulo = nombre
            sitio = f"{a['fraccion'] * 100:.0f} %"
            if a["tipo"] == "marcador":
                lineas += [f"- Marcador ({sitio}){': ' + a['texto'] if a['texto'] else ''}", ""]
            else:
                lineas += ["> " + parrafo for parrafo in a["texto"].split("\n")]
                lineas += [f"> — {sitio}", ""]
            if a["nota"]:
                lineas += [f"**Nota:** {a['nota']}", ""]
    return "\n".join(lineas)


@paginas_notas.route("/notas.md")
def exportar():
    if not registro_aqui():
        return redirect(_en_casa("/notas.md"))
    id_libro = request.args.get("libro", type=int)
    libros = _por_libro(registro().anotaciones(id_libro))
    nombre = "subrayados"
    if id_libro and libros:
        nombre = re.sub(r"[^\w\- ]+", "", libros[0]["titulo"]).strip()[:80] or nombre
    respuesta = Response(_markdown(libros), mimetype="text/markdown")
    respuesta.headers.set("Content-Disposition", "attachment", filename=f"{nombre}.md")
    return respuesta


# -------------------------------------------------------------- los números
MESES = ("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")


@paginas_notas.route("/lecturas/estadisticas")
def estadisticas():
    if not registro_aqui():
        return render_template("lecturas_fuera_de_casa.html", seccion="lecturas",
                               enlace=_en_casa("/lecturas/estadisticas"))
    return render_template("estadisticas.html", seccion="lecturas",
                           e=registro().estadisticas(), MESES=MESES)


@paginas_notas.route("/lecturas/objetivo", methods=["POST"])
def objetivo():
    _comprobar_escritura()
    if not registro_aqui():
        return redirect(_en_casa())
    texto = (request.form.get("objetivo") or "0").strip()
    if not texto.isdigit() or int(texto) > 999:
        flash("El objetivo es un número de libros al año.", "error")
    else:
        registro().fijar_preferencia("objetivo", int(texto))
        flash(f"Objetivo: {int(texto)} libros este año." if int(texto) else "Sin objetivo.", "ok")
    return redirect(url_for("notas.estadisticas"))
