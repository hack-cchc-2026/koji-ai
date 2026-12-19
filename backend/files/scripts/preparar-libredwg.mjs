// Prepara LibreDWG (WebAssembly) para que corra en Cloudflare Workers.
//
// El "pegamento" JavaScript que genera emscripten usa `new Function` en dos lugares
// (prohibido en Workers) y detecta Node mirando `globalThis.process`. Este script copia el
// .wasm y escribe una versión parchada del pegamento en src/vendor/. Se corre en postinstall.
// Es la versión en JS de scripts/referencia-parche-libredwg.py.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const origen = join(raiz, "node_modules/@mlightcad/libredwg-web/wasm");
const destino = join(raiz, "src/vendor");

function reemplazarEntre(texto, desde, hasta, nuevo) {
  const a = texto.indexOf(desde);
  if (a < 0) throw new Error(`No se encontró el fragmento a parchar: ${desde.slice(0, 60)}`);
  const b = hasta === null ? a + desde.length : texto.indexOf(hasta, a);
  if (b < 0) throw new Error(`No se encontró el final del fragmento: ${hasta.slice(0, 60)}`);
  return texto.slice(0, a) + nuevo + texto.slice(b);
}

let w = readFileSync(join(origen, "libredwg-web.js"), "utf8");

// 1) Invocador de funciones de Embind sin new Function (clausura genérica, misma semántica).
const invocador =
  "var expectedArgCount=argCount-2;var invokerFn=function(...args){if(args.length!==expectedArgCount){throwBindingError(`function ${humanName} called with ${args.length} arguments, expected ${expectedArgCount}`)}var destructors=needsDestructorStack?[]:null;var thisWired;var wired=[cppTargetFunc];if(isClassMethodFunc){thisWired=instType.toWireType(destructors,this);wired.push(thisWired)}var argsWired=[];for(var i=0;i<expectedArgCount;++i){var aw=argTypes[i+2].toWireType(destructors,args[i]);argsWired.push(aw);wired.push(aw)}var rv=cppInvokerFunc(...wired);if(needsDestructorStack){runDestructors(destructors)}else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){var p=i===1?thisWired:argsWired[i-2];if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(p)}}}if(returns){return retType.fromWireType(rv)}};";
w = reemplazarEntre(
  w,
  "let invokerFactory=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);var invokerFn=invokerFactory(...closureArgs);",
  null,
  invocador,
);

// 2) Llamador de métodos de Emval sin new Function.
const llamador =
  "var invokerFunction=function(handle,methodName,destructorsRef,args){var vals=argFromPtr.map((f,i)=>f(args+i*GenericWireTypeSize));var r;switch(kind){case 0:r=Emval.toValue(handle)(...vals);break;case 2:r=new(Emval.toValue(handle))(...vals);break;case 3:r=vals.length?vals[vals.length-1]:undefined;break;case 1:r=Emval.toValue(handle)[getStringOrSymbol(methodName)](...vals);break}if(!retType.isVoid){return emval_returnValue(toReturnWire,destructorsRef,r)}};";
w = reemplazarEntre(w, "var captures={toValue:Emval.toValue};", "var functionName=`methodCaller<", llamador);

// 3) Nunca detectar Node (en Workers con nodejs_compat existe globalThis.process).
const deteccion = 'var ENVIRONMENT_IS_NODE=globalThis.process?.versions?.node&&globalThis.process?.type!="renderer";';
if (!w.includes(deteccion)) throw new Error("No se encontró la detección de Node a parchar");
w = w.replace(deteccion, "var ENVIRONMENT_IS_NODE=false;");

// createJsInvoker queda definido pero sin usar.
if (!w.includes("new Function(args1")) throw new Error("El pegamento cambió: revisar el parche");

mkdirSync(destino, { recursive: true });
writeFileSync(join(destino, "libredwg-glue.js"), w);
copyFileSync(join(origen, "libredwg-web.d.ts"), join(destino, "libredwg-glue.d.ts"));
copyFileSync(join(origen, "libredwg-web.wasm"), join(destino, "libredwg-web.wasm"));
console.log("LibreDWG preparado en src/vendor/");
