import { supabase, fetchAllRows } from './supabaseClient.js'
import { valorEfetivoFechamento, numeroOuNulo, totaisFechamentos, isoLocal, fechamentosLocais } from '../utils/fechamento.js'

// isoLocal e fechamentosLocais moram em utils/fechamento.js (lógica pura, testada em Node)
export { isoLocal, fechamentosLocais }

/* Fonte única de "fechamentos" (projetos fechados + valor fechado).
   A regra vive no banco — fn_fechamentos / fn_fechamentos_periodo
   (migration_020, 069 e 071):
     fechado = status "Fechado" + data_fechamento dentro do período
     inicio/fim omitidos = 01/01 do ano corrente até hoje
     valor = "Valor de fechamento", SEM reserva na proposta (071):
       vazio → null: conta como fechado, fica fora da soma e do ticket
       R$ 0 (permuta) → soma 0 e fica fora do ticket
   Espelho em JS (modo demonstração e totais): utils/fechamento.js
   (valorEfetivoFechamento, totaisFechamentos, ticketMedio).
   Nenhuma tela deve recalcular isso por conta própria. */

export const FECHAMENTOS_VAZIO = { qtd: 0, valor: 0, qtdComValor: 0, qtdSemValor: 0 }

// Linha a linha: [{ linhaId, empresaId, dataFechamento, valor, valorProposta, valorFechamento }]
// valor = valor de fechamento (null = vazio); valorProposta só para o desconto médio
export async function listarFechamentos({ empresaId = null, inicio = null, fim = null } = {}) {
  const { data, error } = await fetchAllRows(() => supabase
    .rpc('fn_fechamentos', { p_empresa_id: empresaId, p_data_inicio: inicio, p_data_fim: fim })
    .order('linha_id'))
  if (error) return { data: [], error }
  return {
    data: data.map(r => ({
      linhaId: r.linha_id,
      empresaId: r.empresa_id,
      dataFechamento: r.data_fechamento,
      valor: valorEfetivoFechamento(r.valor),
      valorProposta: numeroOuNulo(r.valor_proposta),
      valorFechamento: numeroOuNulo(r.valor_fechamento),
    })),
    error: null,
  }
}

// Agregado por empresa: { [empresaId]: { qtd, valor, qtdComValor, qtdSemValor } }.
// Empresa sem fechamento não aparece. Ticket médio: ticketMedio(valor, qtdComValor).
export async function resumoFechamentos({ empresaId = null, inicio = null, fim = null } = {}) {
  const { data, error } = await supabase
    .rpc('fn_fechamentos_periodo', { p_empresa_id: empresaId, p_data_inicio: inicio, p_data_fim: fim })
  if (error) return { data: {}, error }
  const porEmpresa = {}
  for (const r of data || []) {
    porEmpresa[r.empresa_id] = {
      qtd: Number(r.qtd_fechados) || 0,
      valor: Number(r.valor_fechado) || 0,
      qtdComValor: Number(r.qtd_com_valor) || 0,
      qtdSemValor: Number(r.qtd_sem_valor) || 0,
    }
  }
  return { data: porEmpresa, error: null }
}

// Lista de fechamentos → { qtd, valor, qtdComValor, qtdSemValor, ticket }
export function somarFechamentos(lista) {
  return totaisFechamentos(lista)
}

