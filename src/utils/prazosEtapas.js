// Prazos das ETAPAS da precificação → datas de início e prazo das etapas do
// projeto (só na criação do projeto). Lógica pura, sem React nem Supabase,
// testada em scripts/testar_projetos.mjs. É a ÚNICA implementação do
// cálculo: o modal "Criar projeto" calcula aqui e manda as datas prontas para
// projeto_criar_da_precificacao (migration_068), que só as grava.
//
// Datas sempre como texto 'AAAA-MM-DD' (dias do calendário de São Paulo).
// Nada de objetos Date: a conta é feita com números de dia (algoritmo civil
// de Howard Hinnant), então fuso e horário de verão não interferem.
//
// Cada etapa (precificacao_etapas) pode ter:
//   prazo_dias           inteiro 1…PRAZO_DIAS_MAX (vazio = sem prazo)
//   prazo_tipo           'uteis' | 'corridos'
//   prazo_apos_etapa_id  null = "Início do projeto"; senão, uma etapa ANTERIOR

export const PRAZO_DIAS_MAX = 1000
export const TIPOS_PRAZO = [
  { value: 'uteis', label: 'úteis' },
  { value: 'corridos', label: 'corridos' },
]

// ── Feriados nacionais (dias úteis = segunda a sexta, menos estes) ──
// Fixos, como 'MM-DD'
export const FERIADOS_FIXOS = [
  { dia: '01-01', nome: 'Confraternização Universal' },
  { dia: '04-21', nome: 'Tiradentes' },
  { dia: '05-01', nome: 'Dia do Trabalho' },
  { dia: '09-07', nome: 'Independência' },
  { dia: '10-12', nome: 'Nossa Senhora Aparecida' },
  { dia: '11-02', nome: 'Finados' },
  { dia: '11-15', nome: 'Proclamação da República' },
  { dia: '11-20', nome: 'Consciência Negra' },
  { dia: '12-25', nome: 'Natal' },
]
// Móveis, em dias a partir do domingo de Páscoa. Para passar a contar o
// Carnaval (segunda −48, terça −47) ou Corpus Christi (+60), que hoje são
// pontos facultativos, basta incluí-los aqui.
export const FERIADOS_MOVEIS = [
  { deslocamento: -2, nome: 'Sexta-feira Santa' },
]

// ── calendário em números de dia (0 = 1970-01-01) ──
function diaDoCivil(a, m, d) {
  const y = m <= 2 ? a - 1 : a
  const era = Math.floor(y / 400)
  const yoe = y - era * 400
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}
function civilDoDia(n) {
  const z = n + 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1
  const m = mp + (mp < 10 ? 3 : -9)
  return [m <= 2 ? yoe + era * 400 + 1 : yoe + era * 400, m, d]
}
const dois = (n) => String(n).padStart(2, '0')
const paraTexto = (n) => { const [a, m, d] = civilDoDia(n); return `${String(a).padStart(4, '0')}-${dois(m)}-${dois(d)}` }
function paraNumero(iso) {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
  if (!r) return null
  const [a, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])]
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const n = diaDoCivil(a, m, d)
  return paraTexto(n) === iso ? n : null // recusa 2026-02-30
}

export const dataValida = (iso) => paraNumero(iso) !== null
export function somarDias(iso, n) { return paraTexto(paraNumero(iso) + n) }
// 0 = domingo … 6 = sábado (1970-01-01 foi quinta)
export function diaDaSemana(iso) { return (((paraNumero(iso) + 4) % 7) + 7) % 7 }

// Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano)
export function pascoa(ano) {
  const a = ano % 19
  const b = Math.floor(ano / 100)
  const c = ano % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31)
  const dia = ((h + l - 7 * m + 114) % 31) + 1
  return `${ano}-${dois(mes)}-${dois(dia)}`
}

const cacheFeriados = new Map()
export function feriadosDoAno(ano) {
  if (!cacheFeriados.has(ano)) {
    const p = pascoa(ano)
    cacheFeriados.set(ano, new Set([
      ...FERIADOS_FIXOS.map(f => `${ano}-${f.dia}`),
      ...FERIADOS_MOVEIS.map(f => somarDias(p, f.deslocamento)),
    ]))
  }
  return cacheFeriados.get(ano)
}
export function ehFeriado(iso) { return feriadosDoAno(Number(iso.slice(0, 4))).has(iso) }
export function ehDiaUtil(iso) {
  const s = diaDaSemana(iso)
  return s !== 0 && s !== 6 && !ehFeriado(iso)
}
// o próprio dia, se for útil; senão o próximo dia útil
export function proximoDiaUtil(iso) {
  let d = iso
  while (!ehDiaUtil(d)) d = somarDias(d, 1)
  return d
}

// Prazo: o dia de início conta como dia 1.
//   úteis: o N-ésimo dia útil a partir do início (o início já é útil)
//   corridos: início + (N − 1)
export function prazoDaEtapa(inicio, dias, tipo) {
  if (tipo === 'corridos') return somarDias(inicio, dias - 1)
  let d = inicio
  let conta = 1
  while (conta < dias) {
    d = somarDias(d, 1)
    if (ehDiaUtil(d)) conta++
  }
  return d
}

export function diasValidos(v) {
  const n = Number(v)
  return v !== null && v !== '' && Number.isInteger(n) && n >= 1 && n <= PRAZO_DIAS_MAX ? n : null
}

// Situação da referência "Após etapa X" de cada etapa, pela ordem da lista:
//   'inicio'   → sem referência (início do projeto)
//   'ok'       → aponta para uma etapa anterior
//   'removida' → a etapa de referência não existe mais
//   'depois'   → a etapa de referência está na mesma posição ou depois
export function situacaoReferencia(etapas, etapa) {
  if (!etapa?.prazo_apos_etapa_id) return 'inicio'
  const lista = etapas || []
  const iRef = lista.findIndex(e => e.id === etapa.prazo_apos_etapa_id)
  if (iRef < 0) return 'removida'
  return iRef < lista.findIndex(e => e.id === etapa.id) ? 'ok' : 'depois'
}
export const AVISO_REFERENCIA = {
  removida: 'A etapa de referência foi excluída. Escolha outra referência.',
  depois: 'A etapa de referência agora vem depois desta. Escolha uma etapa anterior.',
}

// Datas de todas as etapas (na ordem da precificação).
// Devolve [{ id, nome, inicio, prazo, motivo }]; inicio/prazo null quando a
// etapa não recebe datas, com o motivo:
//   'semInicioProjeto' (falta a data de início do projeto), 'semDias',
//   'refRemovida', 'refDepois', 'refSemDatas' (a etapa de referência não
//   recebeu datas)
export function calcularDatasEtapas(etapas, dataInicioProjeto) {
  const lista = [...(etapas || [])]
  const inicioOk = dataValida(dataInicioProjeto)
  const porId = new Map()
  return lista.map((e) => {
    const dias = diasValidos(e.prazo_dias)
    const tipo = e.prazo_tipo === 'corridos' ? 'corridos' : 'uteis'
    const ref = situacaoReferencia(lista, e)
    let r
    if (!dias) r = { inicio: null, prazo: null, motivo: 'semDias' }
    else if (ref === 'removida') r = { inicio: null, prazo: null, motivo: 'refRemovida' }
    else if (ref === 'depois') r = { inicio: null, prazo: null, motivo: 'refDepois' }
    else if (!inicioOk) r = { inicio: null, prazo: null, motivo: 'semInicioProjeto' }
    else {
      let base
      if (ref === 'inicio') base = dataInicioProjeto
      else {
        const anterior = porId.get(e.prazo_apos_etapa_id)
        base = anterior?.prazo ? somarDias(anterior.prazo, 1) : null
      }
      if (!base) r = { inicio: null, prazo: null, motivo: 'refSemDatas' }
      else {
        const inicio = tipo === 'uteis' ? proximoDiaUtil(base) : base
        r = { inicio, prazo: prazoDaEtapa(inicio, dias, tipo), motivo: null }
      }
    }
    const res = { id: e.id, nome: e.nome, ...r }
    porId.set(e.id, res)
    return res
  })
}

// Alguma etapa tem prazo configurado? (para o aviso da data de início)
export const temPrazoEmEtapas = (etapas) => (etapas || []).some(e => diasValidos(e.prazo_dias))

// Lista para a RPC: só as etapas com as duas datas
export function datasParaCriarProjeto(calculadas) {
  return (calculadas || []).filter(c => c.inicio && c.prazo).map(c => ({ etapa_id: c.id, inicio: c.inicio, prazo: c.prazo }))
}

// 'AAAA-MM-DD' → 'DD/MM' (o ano só quando difere do ano de referência)
export function fmtDiaMes(iso, anoRef) {
  if (!iso) return ''
  const [a, m, d] = iso.split('-')
  return `${d}/${m}${anoRef && String(anoRef) !== a ? `/${a.slice(2)}` : ''}`
}
