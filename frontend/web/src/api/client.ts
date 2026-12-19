/** Cliente base. Las rutas son relativas: mismo dominio en local y en Cloudflare. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message?: string,
  ) {
    super(message ?? `HTTP ${status}`);
    this.name = "ApiError";
  }
}

/** Lee `{ error }` del cuerpo si el backend lo manda; si no, deja el código HTTP. */
export async function errorDeRespuesta(res: Response): Promise<ApiError> {
  const cuerpo = await res.json().catch(() => null);
  const mensaje = cuerpo && typeof cuerpo.error === "string" ? cuerpo.error : undefined;
  return new ApiError(res.status, mensaje);
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  // Sin respuesta (servicio apagado, sin red): un ApiError con estado 0, para no adivinar por el texto.
  const res = await fetch(`/api${path}`, init).catch(() => {
    throw new ApiError(0);
  });
  // La sesión venció: worker.ts responde 401. /login no es una página de Next sino del Worker,
  // así que hace falta una navegación completa.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (res.status === 401 && typeof window !== "undefined") window.location.assign("/login");
  if (!res.ok) throw await errorDeRespuesta(res);
  return res.json() as Promise<T>;
}
