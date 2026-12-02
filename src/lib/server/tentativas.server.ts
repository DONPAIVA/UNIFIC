/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Registro das tentativas de entrada nos painéis.
 *
 * Antes havia duas cópias deste insert — uma para a senha, outra para o
 * código do segundo fator — e nenhuma dizia QUAL painel estava sendo acessado.
 * A Olho de Deus ML e o painel de rastreios caíam na mesma lista sem distinção.
 *
 * Registrar nunca pode impedir alguém de entrar: toda falha aqui é engolida.
 */

/** De qual painel veio a tentativa. */
export type Painel = "olho_de_deus" | "rastreios";

export function painelValido(v: unknown): Painel | null {
  return v === "olho_de_deus" || v === "rastreios" ? v : null;
}

export async function gravarTentativa(dados: {
  email: string | null;
  sucesso: boolean;
  motivo: string;
  painel: Painel | null;
}): Promise<boolean> {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { db } = await import("./db.server");
    const { ipDeHeaders } = await import("./ip.server");

    const request = getRequest();
    const ip = ipDeHeaders(request.headers);
    const linha: Record<string, unknown> = {
      email: dados.email || null,
      ip,
      navegador: (request.headers.get("user-agent") ?? "").slice(0, 300),
      sucesso: dados.sucesso,
      motivo: dados.motivo,
      painel: dados.painel,
    };

    let gravou = false;
    const { error } = await db("tentativas_painel").insert(linha);
    if (!error) {
      gravou = true;
    } else {
      /*
       * A coluna `painel` pode ainda não existir — ela nasce de uma migração que
       * roda à parte. Sem esta segunda tentativa, o código novo publicado antes
       * do SQL pararia de registrar QUALQUER tentativa, e você ficaria cego
       * justamente para quem tenta entrar.
       */
      const semColuna = /painel/i.test(String(error.message ?? "")) || ["PGRST204", "42703"].includes(String(error.code));
      if (semColuna) {
        const { painel: _fora, ...semPainel } = linha;
        const segunda = await db("tentativas_painel").insert(semPainel);
        gravou = !segunda.error;
      }
    }

    /*
     * Firewall do login: um IP que erra a senha muitas vezes em 15 minutos é
     * bloqueado automaticamente no site inteiro (o Layout barra IP bloqueado).
     * Só conta FALHA — acerto nunca bloqueia. Falhar aqui nunca trava ninguém.
     */
    if (!dados.sucesso && ip) {
      try {
        const quinzeMin = new Date(Date.now() - 15 * 60_000).toISOString();
        const LIMITE_FALHAS = 10;
        const { count } = await db("tentativas_painel")
          .select("id", { count: "exact", head: true })
          .eq("ip", ip)
          .eq("sucesso", false)
          .gte("criado_em", quinzeMin);
        if ((count ?? 0) >= LIMITE_FALHAS) {
          await db("ips_bloqueados").upsert(
            {
              ip,
              motivo: "Bloqueio automático: muitas senhas erradas no painel (possível força bruta).",
              bloqueado_em: new Date().toISOString(),
              bloqueado_por: "sistema",
            },
            { onConflict: "ip" },
          );
        }
      } catch {
        /* auto-bloqueio é proteção extra; nunca atrapalha o registro */
      }
    }

    return gravou;
  } catch {
    return false;
  }
}
