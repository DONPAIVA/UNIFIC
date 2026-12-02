import { timingSafeEqual } from "node:crypto";

/** Igualdade em tempo constante: não vaza, pelo tempo de resposta, o acerto. */
function tempoConstante(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/**
 * Guarda das rotas internas (/internal/*).
 * Exige o header x-internal-token igual a ML_INTERNAL_API_TOKEN.
 * Retorna uma Response quando o acesso deve ser negado, ou null quando liberado.
 */
export function requireInternalToken(request: Request): Response | null {
  const expected = (process.env["ML_INTERNAL_API_TOKEN"] ?? "").trim();
  const deny = (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "content-type": "application/json" },
    });

  if (!expected) return deny("ML_INTERNAL_API_TOKEN não configurado no servidor.", 503);

  // Só pelo header e em tempo constante: aceitar ?token= na URL deixava o
  // segredo cair em log de servidor/proxy.
  const provided = (request.headers.get("x-internal-token") ?? "").trim();
  if (!provided || !tempoConstante(provided, expected)) return deny("unauthorized", 401);

  return null;
}

/** E-mail do responsável pela ação, para a auditoria. */
export function adminEmailFrom(request: Request): string | null {
  const email = (request.headers.get("x-admin-email") ?? "").trim().toLowerCase();
  return email || null;
}

/** IP de origem, para a auditoria. */
export function ipFrom(request: Request): string | null {
  const h = request.headers;
  return (
    h.get("cf-connecting-ip") ??
    h.get("x-real-ip") ??
    (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() ??
    null
  );
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
