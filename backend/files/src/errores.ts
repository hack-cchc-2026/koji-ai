// Errores con mensaje en español para el cliente.

/** Error de la petición: se responde con su estado y `{ error }`. */
export class ErrorHttp extends Error {
  constructor(public estado: number, mensaje: string) {
    super(mensaje);
  }
}

/** El archivo no se puede leer (corrupto, formato no soportado). No vale la pena reintentar. */
export class ErrorDeContenido extends Error {}
