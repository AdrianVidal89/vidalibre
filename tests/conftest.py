import os
import shutil
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

import muestra  # noqa: E402


@pytest.fixture(scope="session")
def molde(tmp_path_factory):
    raiz = tmp_path_factory.mktemp("molde") / "libros"
    muestra.crear_biblioteca(raiz)
    return raiz


@pytest.fixture
def biblioteca(tmp_path, molde):
    return Path(shutil.copytree(molde, tmp_path / "libros"))


@pytest.fixture(autouse=True)
def sin_internet(monkeypatch):
    from vidalibre import fuentes

    def nada(url, **_):
        fuentes._comprobar_url(url)
        raise fuentes.ErrorFuente("En las pruebas no hay internet.")
    monkeypatch.setattr(fuentes, "_traer", nada)


@pytest.fixture
def app(tmp_path, biblioteca, monkeypatch):
    for clave in list(os.environ):
        if clave.startswith("VIDALIBRE_"):
            monkeypatch.delenv(clave)
    monkeypatch.setenv("VIDALIBRE_BIBLIOTECA", str(biblioteca))
    monkeypatch.setenv("VIDALIBRE_DATOS", str(tmp_path / "datos"))
    from vidalibre import crear_app

    app = crear_app()
    app.config["TESTING"] = False
    return app


@pytest.fixture
def cliente(app):
    return app.test_client()


@pytest.fixture
def catalogo(app):
    return app.config["CATALOGO"]


@pytest.fixture
def diario(app):
    return app.config["LECTURAS"]


@pytest.fixture
def por_titulo(catalogo):
    def buscar(titulo):
        with catalogo.conectar() as cx:
            return cx.execute("SELECT id FROM books WHERE title = ?", (titulo,)).fetchone()[0]
    return buscar
