# Criterios por disciplina (semilla)

Cómo revisa cada departamento de la empresa cuando resuelve interferencias. Son el contexto de los
agentes especialistas: al proponer una solución a un choque, el agente busca en el documento de su
disciplina y cita el criterio, igual que un artículo de norma.

**Estado: semilla.** Están escritos a partir de práctica general de coordinación, no de los
proyectos de la empresa. Cada jefe de disciplina debe revisarlos y completar los valores marcados
`[validar]`. La fase 2 los va a completar con lo que se aprenda de las versiones históricas de los
planos (qué disciplina cedió en cada choque resuelto).

## Cómo se usan

Hay dos formas de llevarlos a los agentes:

- **Al contexto del agente revisor** (`koji-ai-agentes`): solo a través de un estudio de proyectos
  (rutina `estudiar_proyectos`), cuando una persona aprueba sus criterios en `/estudios/<id>`. Los
  criterios de estas semillas sirven de guía para validar los que salgan del estudio. Estructura,
  clima y coordinación no tienen agente: sus criterios llegan a los roles que involucran sus casos.
- **Como norma local**: se suben a cada proyecto desde la web, con el nombre lógico
`Criterios <Disciplina>` (p. ej. `Criterios Sanitaria`). Así quedan en el índice de texto
(`read_normas`) y versionados: una corrección del jefe de disciplina es una versión nueva.

| Archivo | Nombre lógico | Lo usa |
|---|---|---|
| `coordinacion.md` | Criterios Coordinación | El coordinador: jerarquía para decidir quién cede |
| `estructura.md` | Criterios Estructura | Especialista de estructura |
| `sanitaria.md` | Criterios Sanitaria | Especialista sanitario (agua potable y alcantarillado) |
| `electrica.md` | Criterios Eléctrica | Especialista eléctrico |
| `clima.md` | Criterios Clima | Especialista de clima y ventilación |
| `gas.md` | Criterios Gas | Especialista de gas |
| `arquitectura.md` | Criterios Arquitectura | Arquitectura |

## Formato

Un artículo por criterio (`## Artículo N. Título`), para que el lector de normas los corte uno a uno.
Cada artículo dice:

- **Criterio:** la regla.
- **Aplica cuando:** el tipo de choque o la situación.
- **Preferimos:** la maniobra que la disciplina acepta primero.
- **No aceptamos:** lo que la disciplina rechaza.
- **Fuente:** de dónde sale (semilla, acta, proyecto y versión). Las semillas dicen `semilla, por validar`.
