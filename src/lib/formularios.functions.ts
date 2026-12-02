/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Envio dos formulários PÚBLICOS do site (cotação, 2ª via de NF, reclamação).
 *
 * Por que isto existe:
 *  1. Os formulários mandavam colunas com nomes que NÃO existem na tabela
 *     (ex.: `cep_dest`, `weight`, `price`), e a tabela usa nomes em português
 *     (`destino_cep`, `peso`, `valor`). O insert caía com "column does not
 *     exist" e NADA era salvo. Aqui os campos são traduzidos para as colunas
 *     reais e o que não tem coluna é descartado.
 *  2. O envio passava direto pela chave pública. Agora passa pelo SERVIDOR, com
 *     o mesmo firewall de rate-limit do rastreio e gravando com service_role —
 *     então a escrita anônima na tabela pode ser fechada no banco.
 *
 * Nada é devolvido ao navegador além de { ok }.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

type Tabela = "reclamacoes" | "solicitacoes_nf" | "cotacoes_frete";
const TABELAS: Tabela[] = ["reclamacoes", "solicitacoes_nf", "cotacoes_frete"];

/**
 * Campo do formulário (como o front manda) → coluna REAL da tabela.
 * O que não estiver aqui é descartado, então lixo e coluna inexistente não
 * chegam ao banco.
 */
const MAPA: Record<Tabela, Record<string, string>> = {
  cotacoes_frete: {
    cep_origin: "origem_cep",
    cep_dest: "destino_cep",
    weight: "peso",
    price: "valor",
    nome: "nome",
    email: "email",
    telefone: "telefone",
  },
  solicitacoes_nf: {
    order_code: "tracking_code",
    tracking_code: "tracking_code",
    full_name: "nome",
    nome: "nome",
    cpf: "cpf",
    email: "email",
    doc_type: "observacao",
    observacao: "observacao",
  },
  reclamacoes: {
    name: "nome",
    nome: "nome",
    email: "email",
    phone: "telefone",
    telefone: "telefone",
    message: "mensagem",
    mensagem: "mensagem",
    tipo: "tipo",
    tracking_code: "tracking_code",
  },
};

/** Campos mínimos por tabela — espelha as policies WITH CHECK do banco. */
function temObrigatorios(t: Tabela, r: Record<string, unknown>): boolean {
  if (t === "cotacoes_frete") return Boolean(r.origem_cep && r.destino_cep);
  if (t === "solicitacoes_nf") return Boolean(r.tracking_code && r.nome);
  return Boolean(r.mensagem && (r.nome || r.email || r.tracking_code));
}

export const enviarFormulario = createServerFn({ method: "POST" })
  .inputValidator((input: { tabela: string; campos: Record<string, unknown> }) => ({
    tabela: String(input?.tabela ?? ""),
    campos:
      input?.campos && typeof input.campos === "object" ? (input.campos as Record<string, unknown>) : {},
  }))
  .handler(async ({ data }) => {
    if (!TABELAS.includes(data.tabela as Tabela)) throw new Error("Formulário inválido.");
    const tabela = data.tabela as Tabela;

    // Firewall: mesmo rate-limit do rastreio (corta flood por IP + auto-bloqueio).
    const { guardRastreio } = await import("./server/rate-limit.server");
    const guard = await guardRastreio(getRequest().headers, "formulario");
    if (!guard.ok) {
      if (guard.motivo === "flood") {
        throw new Error("Muitos envios em pouco tempo. Aguarde um minuto e tente de novo.");
      }
      return { ok: false }; // IP bloqueado
    }

    // Traduz para as colunas reais e descarta o resto (coluna inexistente/lixo).
    const mapa = MAPA[tabela];
    const linha: Record<string, unknown> = {};
    for (const [chave, valor] of Object.entries(data.campos)) {
      const coluna = mapa[chave];
      if (coluna && valor != null && String(valor).trim() !== "") linha[coluna] = valor;
    }

    if (!temObrigatorios(tabela, linha)) throw new Error("Preencha os campos obrigatórios.");

    const { db } = await import("./server/db.server");
    const { error } = await db(tabela).insert(linha);
    if (error) throw new Error("Não foi possível enviar agora. Tente de novo em instantes.");

    return { ok: true };
  });
