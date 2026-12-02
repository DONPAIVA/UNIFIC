/**
 * Firewall das buscas PÚBLICAS de rastreio.
 *
 * O rastreio é aberto (quem não tem conta precisa consultar), então estas
 * funções não têm login. É exatamente a porta por onde um atacante tenta
 * ENUMERAR códigos por força bruta — e ele faz isso chamando a função do
 * servidor DIRETO, por script/curl/Kali, sem passar pela tela. Por isso o
 * controle fica AQUI, no servidor: o bloqueio por IP do Layout só protege a
 * interface, não a função.
 *
 * Três camadas:
 *   1. IP já bloqueado (ips_bloqueados) → barrado na hora.
 *   2. Limite por minuto por IP → acima de LIMITE_MIN, recusa.
 *   3. Bloqueio AUTOMÁTICO → quem passa de LIMITE_BLOQUEIO entra em
 *      ips_bloqueados e fica barrado no site inteiro.
 *
 * Regra de ouro: falha no firewall LIBERA. Observação/proteção de abuso nunca
 * pode derrubar o rastreio de um cliente legítimo por causa de uma oscilação
 * do banco.
 */

/** Consultas por minuto por IP. Um humano real não chega nem perto disso. */
const LIMITE_MIN = 30;

/** Acima disso em um minuto = ataque. O IP é bloqueado automaticamente. */
const LIMITE_BLOQUEIO = 100;

export type GuardResult = { ok: true } | { ok: false; motivo: "bloqueado" | "flood" };

/**
 * Decide se esta consulta de rastreio pode seguir.
 * `kind` é só para o registro (código ou cpf).
 */
export async function guardRastreio(headers: Headers, kind: "codigo" | "cpf"): Promise<GuardResult> {
  try {
    const { db } = await import("./db.server");
    const { ipDeHeaders } = await import("./ip.server");

    const ip = ipDeHeaders(headers);
    // Sem IP não há como limitar com justiça — não travamos ninguém.
    if (!ip) return { ok: true };

    // 1) Já bloqueado? Barra antes de tocar em qualquer dado.
    const { data: bloqueado } = await db("ips_bloqueados").select("ip").eq("ip", ip).maybeSingle();
    if (bloqueado) return { ok: false, motivo: "bloqueado" };

    // 2) Quantas consultas este IP fez no último minuto.
    const umMinutoAtras = new Date(Date.now() - 60_000).toISOString();
    const { count } = await db("rastreio_rate")
      .select("id", { count: "exact", head: true })
      .eq("ip", ip)
      .gte("created_at", umMinutoAtras);
    const recentes = (count ?? 0) + 1; // +1 contando esta

    // Registra a batida.
    await db("rastreio_rate").insert({ ip, kind });

    // Limpeza oportunista: de vez em quando apaga o que já passou de 10 min,
    // para a tabela não crescer sem fim.
    if (Math.random() < 0.02) {
      await db("rastreio_rate").delete().lt("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
    }

    // 3) Passou do teto de ataque → bloqueio automático no site inteiro.
    if (recentes > LIMITE_BLOQUEIO) {
      await db("ips_bloqueados").upsert(
        {
          ip,
          motivo: "Bloqueio automático: excesso de consultas de rastreio (possível força bruta).",
          bloqueado_em: new Date().toISOString(),
          bloqueado_por: "sistema",
        },
        { onConflict: "ip" },
      );
      try {
        const { logEvent } = await import("./logs.server");
        await logEvent({
          category: "rastreio",
          action: "rastreio.ip_bloqueado_auto",
          endpoint: "/",
          actor: "sistema",
          ip,
          success: false,
          error: `IP bloqueado automaticamente: ${recentes} consultas em 1 min.`,
        });
      } catch {
        /* o log é complemento; nunca atrapalha o bloqueio */
      }
      return { ok: false, motivo: "bloqueado" };
    }

    // Acima do limite normal, mas ainda não no teto de ataque: só recusa esta.
    if (recentes > LIMITE_MIN) return { ok: false, motivo: "flood" };

    return { ok: true };
  } catch {
    // Firewall quebrado nunca derruba o rastreio legítimo.
    return { ok: true };
  }
}
