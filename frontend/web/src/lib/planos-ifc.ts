export const roles = [
  ["arquitectura", "Arquitectura", /^(?:arquitect.*|arq\d*)$/],
  ["estructura", "Estructura", /^(?:estruct.*|calculo|est\d*|estr\d*)$/],
  ["agua", "Agua potable", /^(?:agua|potable|ap\d*)$/],
  ["alcantarillado", "Alcantarillado", /^(?:alcantar.*|desag.*|alc\d*)$/],
] as const;

// Los separadores de los nombres CAD incluyen guiones bajos, que no delimitan palabras en una expresión regular.
export function disciplinaIfc(nombre: string) {
  const tokens = nombre.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/);
  const candidatas = roles.filter(([, , patron]) => tokens.some(token => patron.test(token)));
  return candidatas.length === 1 ? candidatas[0][0] : undefined;
}
