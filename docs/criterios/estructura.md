# Criterios Estructura

Cómo revisa el departamento de estructura las interferencias con sus elementos.

## Artículo 1. Prioridad de la estructura

**Criterio:** los elementos estructurales (fundaciones, columnas, muros, vigas, losas) no se desplazan
para resolver una interferencia. Cede la instalación.
**Aplica cuando:** una instalación choca con un elemento estructural.
**Preferimos:** que la instalación cambie de trazado o de cota.
**No aceptamos:** mover ejes, reducir secciones o cortar armaduras para dar paso a una instalación.
**Fuente:** semilla, por validar.

## Artículo 2. Pasadas en vigas

**Criterio:** una pasada en viga se acepta solo si la aprueba el calculista, lejos de los apoyos y en
la zona central de la altura de la viga, con diámetro acotado.
**Aplica cuando:** una tubería o ducto no puede rodear la viga.
**Preferimos:** pasar bajo la viga; si no hay altura, pasada con camisa dejada antes de hormigonar.
**No aceptamos:** pasadas en la zona de apoyo [validar: distancia mínima al apoyo], ni diámetros
mayores que [validar: fracción de la altura de la viga], ni pasadas por perforación posterior sin
revisión del calculista.
**Fuente:** semilla, por validar.

## Artículo 3. Pasadas en losas y muros

**Criterio:** las pasadas en losas y muros se agrupan en shafts definidos por arquitectura y
estructura. Pasadas aisladas fuera de shaft requieren revisión.
**Aplica cuando:** una bajada o montante atraviesa una losa o un muro.
**Preferimos:** llevar la instalación al shaft más cercano.
**No aceptamos:** pasadas en muros de corte cerca de sus bordes [validar: distancia] ni que corten
armadura principal.
**Fuente:** semilla, por validar.

## Artículo 4. Fierro contra tubería

**Criterio:** un fierro que cruza una tubería es siempre grave: la armadura no se mueve; la tubería
se reubica o se deja camisa.
**Aplica cuando:** detect_choques informa `fierro_tuberia`.
**Preferimos:** reubicar la tubería.
**No aceptamos:** cortar o doblar fierros en obra.
**Fuente:** semilla, por validar.
