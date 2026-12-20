// El expediente guarda las referencias internas. El diálogo se centra en el plano.
export function sinHistorial(texto:string,docs:{nombre:string;id:string;rol:string}[]){
 for(const d of docs){
 if(d.nombre.length>3)texto=texto.replaceAll(d.nombre,d.rol);
 if(d.id.length>8)texto=texto.replaceAll(d.id,d.rol);
 }
 return texto.replace(/(?:^|(?<=[^a-z0-9]))v(?:ersi[oó]n)?\s*[\d]+(?:\.\d+)*(?![a-z0-9])/gi,"plano")
 .replace(/\bversiones\b/gi,"planos").replace(/\bversi[oó]n\b/gi,"plano");
}
