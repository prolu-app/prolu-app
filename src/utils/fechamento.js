// Valor da proposta × valor de fechamento no CRM (migration_069) — lógica
// pura, sem React nem Supabase, testada em scripts/testar_projetos.mjs e
// scripts/testar_fechamentos.mjs.
//
// As colunas do CRM são de cada escritório e marcadas por slug:
//   'valor'            → "Valor da proposta"
//   'valor_fechamento' → "Valor de fechamento"
// Vazio (null/undefined/'') é diferente de 0: R$ 0 é um fechamento de valor zero.

export const STATUS_FECHADO = 'Fechado'
export const SLUG_PROPOSTA = 'valor'
export const SLUG_VALOR_FECHAMENTO = 'valor_fechamento'

// número ou null (vazio / inválido); 0 continua 0
export function numeroOuNulo(v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const t = String(v).trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
export const temValor = (v) => numeroOuNulo(v) !== null

// Texto digitado num campo de dinheiro → número ≥ 0 ou null.
// Aceita "1234.5", "1234,50", "1.234,50" e "R$ 1.234,50".
export function lerValorDigitado(texto) {
  if (texto === null || texto === undefined) return null
  if (typeof texto === 'number') return Number.isFinite(texto) && texto >= 0 ? texto : null
  let t = String(texto).replace(/R\$|\s/g, '')
  if (t === '') return null
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '') // "12.500" = doze mil e quinhentos
  if (!/^\d+(\.\d+)?$/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

// ── REGRA ÚNICA DOS FECHAMENTOS (espelho de _fechamentos_base e
// fn_fechamentos_periodo, migration_071) ──
// Valor de um negócio fechado = o "Valor de fechamento", e só ele. A proposta
// NUNCA serve de reserva. Vazio → null: conta como fechamento, fica fora da
// soma e do ticket. R$ 0 (permuta) → 0: conta, soma 0, fica fora do ticket.
export function valorEfetivoFechamento(valorFechamento) {
  return numeroOuNulo(valorFechamento)
}

// Totais de uma lista de fechamentos [{ valor }] (valor = valorEfetivoFechamento):
//   qtd          → todos os fechados (inclusive vazio e R$ 0)
//   valor        → soma dos valores de fechamento (vazio fica fora)
//   qtdComValor  → fechados com valor > 0 (base do ticket médio)
//   qtdSemValor  → fechados com o campo vazio (aviso "N sem valor de fechamento")
//   ticket       → valor ÷ qtdComValor; null sem nenhum fechado com valor > 0
export function totaisFechamentos(lista) {
  let qtd = 0, valor = 0, qtdComValor = 0, qtdSemValor = 0
  for (const f of lista || []) {
    qtd++
    const v = numeroOuNulo(f?.valor)
    if (v === null) { qtdSemValor++; continue }
    valor += v
    if (v > 0) qtdComValor++
  }
  return { qtd, valor, qtdComValor, qtdSemValor, ticket: ticketMedio(valor, qtdComValor) }
}

// Ticket médio a partir de totais já somados (ex.: fn_fechamentos_periodo)
export function ticketMedio(valor, qtdComValor) {
  return qtdComValor > 0 ? valor / qtdComValor : null
}

// Date local → 'YYYY-MM-DD' (toISOString converteria pra UTC e pularia o dia à noite)
export function isoLocal(d) {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/* Modo demonstração (sem Supabase): mesma regra da função SQL, aplicada ao
   seed em memória. `ids` = { status, dataFechamento, valor, valorFechamento } (ids das colunas);
   `valor` (proposta) só alimenta valorProposta (desconto médio), nunca o valor do fechado. */
export function fechamentosLocais(rows, ids, inicio = null, fim = null) {
  const hoje = new Date()
  const ini = inicio || `${hoje.getFullYear()}-01-01`
  const end = fim || isoLocal(hoje)
  if (!ids.status || !ids.dataFechamento) return []
  return rows
    .filter(r => {
      const df = typeof r[ids.dataFechamento] === 'string' ? r[ids.dataFechamento].slice(0, 10) : ''
      return r[ids.status] === 'Fechado' && df >= ini && df <= end
    })
    .map(r => ({
      linhaId: r.id,
      empresaId: r.empresaId ?? null,
      dataFechamento: r[ids.dataFechamento].slice(0, 10),
      valor: valorEfetivoFechamento(ids.valorFechamento ? r[ids.valorFechamento] : null),
      valorProposta: ids.valor ? numeroOuNulo(r[ids.valor]) : null,
      valorFechamento: ids.valorFechamento ? numeroOuNulo(r[ids.valorFechamento]) : null,
    }))
}

// Desconto médio = proposta − fechamento, só nos negócios com OS DOIS valores.
// lista: [{ valorProposta, valorFechamento }] → { qtd, medio, pct } (null sem dados)
export function descontoMedio(lista) {
  const comOsDois = (lista || []).filter(f => temValor(f.valorProposta) && temValor(f.valorFechamento))
  if (!comOsDois.length) return { qtd: 0, medio: null, pct: null }
  const somaProp = comOsDois.reduce((s, f) => s + numeroOuNulo(f.valorProposta), 0)
  const somaDesc = comOsDois.reduce((s, f) => s + (numeroOuNulo(f.valorProposta) - numeroOuNulo(f.valorFechamento)), 0)
  return { qtd: comOsDois.length, medio: somaDesc / comOsDois.length, pct: somaProp > 0 ? (somaDesc / somaProp) * 100 : null }
}

// A troca de status pede o popup de fechamento? (só ao ENTRAR em "Fechado")
export function pedeFechamento(statusAtual, statusNovo) {
  return statusNovo === STATUS_FECHADO && statusAtual !== STATUS_FECHADO
}

// Efeito da troca de status nos campos de fechamento (edição individual):
//   sair de "Fechado" → limpa data e valor de fechamento (o gatilho da 069
//   faz o mesmo no banco); entrar sem popup → data de hoje se vazia.
// ids: { status, dataFechamento, valorFechamento } (ids das colunas)
export function efeitoTrocaStatus(row, ids, statusNovo, hoje) {
  if (!row || !ids?.status) return {}
  const atual = row[ids.status]
  const extra = {}
  if (statusNovo === STATUS_FECHADO && atual !== STATUS_FECHADO) {
    if (ids.dataFechamento && !row[ids.dataFechamento]) extra[ids.dataFechamento] = hoje
  } else if (statusNovo !== STATUS_FECHADO && atual === STATUS_FECHADO) {
    if (ids.dataFechamento) extra[ids.dataFechamento] = null
    if (ids.valorFechamento) extra[ids.valorFechamento] = null
  }
  return extra
}

// Campos gravados ao confirmar o popup de fechamento.
export function camposDoFechamento(ids, statusId, { valor, data }) {
  const v = lerValorDigitado(valor)
  if (v === null || !data) return null
  const out = { [statusId]: STATUS_FECHADO }
  if (ids.valorFechamento) out[ids.valorFechamento] = v
  if (ids.dataFechamento) out[ids.dataFechamento] = data
  return out
}

// Ação em massa → "Fechado": cada negócio usa o valor da proposta.
// Já fechados passam (não mudam); sem proposta ficam de fora e são listados.
// → { aplicar: [ids], pulados: [{ id, nome }] }
export function separarFechamentoEmMassa(rows, ids, cols) {
  const porId = new Map((rows || []).map(r => [r.id, r]))
  const aplicar = []
  const pulados = []
  for (const id of ids || []) {
    const r = porId.get(id)
    if (!r) continue
    if (r[cols.status] === STATUS_FECHADO || temValor(r[cols.proposta])) aplicar.push(id)
    else pulados.push({ id, nome: (cols.cliente && String(r[cols.cliente] || '').trim()) || 'Sem nome' })
  }
  return { aplicar, pulados }
}

// "Fulano, Beltrano e mais 3" — para avisos curtos
export function listarNomes(nomes, max = 3) {
  const l = (nomes || []).filter(Boolean)
  if (l.length <= max) return l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : (l[0] || '')
  return `${l.slice(0, max).join(', ')} e mais ${l.length - max}`
}
