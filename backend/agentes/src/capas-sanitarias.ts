// Prefijos de especialidad anclados para evitar coincidencias como S-ALCANCE.
export const redAgua = /^s[-_ ]+ap[-_ ]+(?:fr[ií]a|cal(?:iente)?)(?:$|[-_ ])/i;
export const redDesague = /alcantar|desag|sewer|^s[-_ ]+alc(?:$|[-_ ])/i;
export const aguaCaliente = /caliente|hot|\bACS?\b|^s[-_ ]+ap[-_ ]+cal(?:$|[-_ ])/i;
export const capaArtefactos = /(?:^|[-_ ])(?:artef(?:actos?)?|aparatos?|fixtures?)(?:$|[-_ ])/i;
