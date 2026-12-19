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
  const res = await fetch(`/api${path}`, init);
  if (!res.ok) throw await errorDeRespuesta(res);
  return res.json() as Promise<T>;
}
