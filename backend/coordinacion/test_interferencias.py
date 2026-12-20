import unittest

import manifold3d as md
import numpy as np
from interferencias import Elemento, evaluar


def pieza(guid, solido):
    minimo, maximo = np.array(solido.bounding_box()).reshape(2, 3)
    return Elemento({"guid": guid}, minimo, maximo, solido)


class Pruebas(unittest.TestCase):
    def setUp(self):
        self.uno = pieza("A", md.Manifold.cube())

    def comparar(self, b, unidos=frozenset(), umbral=0):
        h, e, _ = evaluar([self.uno, pieza("B", b)], unidos, umbral)
        self.assertEqual(e, [])
        return h

    def test_contacto_y_separacion(self):
        for x in [1, 1.1]:
            self.assertFalse(self.comparar(md.Manifold.cube().translate((x, 0, 0))))

    def test_contenido_y_duplicado(self):
        self.assertAlmostEqual(
            self.comparar(md.Manifold.cube())[0]["volumen_mm3"], 1e9, places=4
        )
        self.assertAlmostEqual(
            self.comparar(md.Manifold.cube((0.2, 0.2, 0.2)).translate((0.3, 0.3, 0.3)))[
                0
            ]["volumen_mm3"],
            8e6,
            places=4,
        )

    def test_tubo_inclinado_y_puertos(self):
        tubo = (
            md.Manifold.cylinder(3, 0.1).rotate((0, 45, 0)).translate((-0.5, 0.5, -0.5))
        )
        h = self.comparar(tubo, {("A", "B")})
        self.assertTrue(h[0]["unidos"])
        self.assertGreater(h[0]["volumen_mm3"], 0)

    def test_hueco_real(self):
        exterior = md.Manifold.cube((3, 3, 3)).translate((-1, -1, -1))
        hueco = md.Manifold.cube((1.2, 1.2, 4)).translate((-0.1, -0.1, -1.5))
        self.assertFalse(self.comparar(exterior - hueco))

    def test_dos_regiones(self):
        caja = md.Manifold.cube((0.1, 0.1, 0.1)).translate((0.1, 0.1, 0.1))
        self.assertEqual(len(self.comparar(caja + caja.translate((0.5, 0, 0)))), 2)

    def test_umbral_explicito(self):
        cubo = md.Manifold.cube((0.00005,) * 3).translate((0.1, 0.1, 0.1))
        self.assertEqual(len(self.comparar(cubo)), 1)
        self.assertFalse(self.comparar(cubo, umbral=0.001))
        with self.assertRaises(ValueError):
            self.comparar(cubo, umbral=-1)
