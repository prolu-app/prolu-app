// Anotações de etapa, tarefa e subtarefa (projeto_itens.anotacoes, migration_065).
//
// Formato: JSON do editor (TipTap/ProseMirror), gravado como jsonb — nunca HTML.
// Por isso a limpeza é lógica pura (sem DOM, testada em
// scripts/testar_projetos.mjs) e a exibição monta elementos React a partir do
// JSON (AnotacaoLeitura.jsx), sem dangerouslySetInnerHTML.
//
// sanitizarAnotacao roda ao SALVAR (antes do update) e de novo ao EXIBIR (o que
// vem do banco pode ter sido gravado por fora do app). Só passa o que a barra
// do editor gera:
//   blocos: paragraph (tamanho 'pequeno' opcional), heading (só nível 2 =
//           "grande"), bulletList, orderedList, listItem
//   inline: text, hardBreak
//   marcas: bold, italic, underline, link (href só http/https)
// Tudo o mais (imagem, iframe, script, atributos soltos, style, class, on*) cai.
// O banco também recusa link que não seja http/https e conteúdo acima do limite
// (constraint projeto_itens_anotacoes_valida).

export const ANOTACAO_MAX = 100000      // caracteres do JSON (o banco aceita até 120 000; ver migration_065)
const TEXTO_MAX = 20000                 // por pedaço de texto
const URL_MAX = 2000
const PROFUNDIDADE_MAX = 8              // listas dentro de listas
const NOS_MAX = 5000
// espaço, caracteres de controle (C0, DEL, C1) e separadores de linha/parágrafo
const cp = (...n) => String.fromCharCode(...n)
const CONTROLE = new RegExp(`[${cp(0)}-${cp(0x20)}${cp(0x7f)}-${cp(0x9f)}${cp(0x2028)}${cp(0x2029)}]`)

const MARCAS = new Set(['bold', 'italic', 'underline', 'link'])
const BLOCOS = new Set(['paragraph', 'heading', 'bulletList', 'orderedList'])
const INLINE = new Set(['text', 'hardBreak'])

// Link aceito: http(s) absoluto, sem usuário/senha embutidos, sem espaço nem
// caractere de controle (evita "java\tscript:" e afins). Devolve o endereço
// normalizado ou null.
export function urlSegura(href) {
  if (typeof href !== 'string') return null
  const s = href.trim()
  if (!s || s.length > URL_MAX) return null
  if (CONTROLE.test(s)) return null
  if (!/^https?:\/\//i.test(s)) return null
  let u
  try { u = new URL(s) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (u.username || u.password || !u.hostname) return null
  return u.href
}

// O que a pessoa digitou no campo de link: sem protocolo vira https://
export function urlDigitada(texto) {
  const s = String(texto ?? '').trim()
  if (!s) return null
  // outro protocolo (javascript:, mailto:…); "site.com:8080" não conta
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s) && !/^https?:/i.test(s)) return null
  return urlSegura(/^https?:\/\//i.test(s) ? s : `https://${s}`)
}

function limparMarcas(marcas) {
  if (!Array.isArray(marcas)) return undefined
  const vistas = new Set()
  const saida = []
  for (const m of marcas) {
    const tipo = m && typeof m === 'object' ? m.type : null
    if (!MARCAS.has(tipo) || vistas.has(tipo)) continue
    if (tipo === 'link') {
      const href = urlSegura(m.attrs?.href)
      if (!href) continue
      saida.push({ type: 'link', attrs: { href } })
    } else {
      saida.push({ type: tipo })
    }
    vistas.add(tipo)
  }
  return saida.length ? saida : undefined
}

function limparInline(no, ctx) {
  if (ctx.nos++ > NOS_MAX || !no || typeof no !== 'object') return null
  if (no.type === 'hardBreak') return { type: 'hardBreak' }
  if (no.type !== 'text' || typeof no.text !== 'string' || !no.text) return null
  const texto = no.text.slice(0, TEXTO_MAX)
  const marks = limparMarcas(no.marks)
  return marks ? { type: 'text', text: texto, marks } : { type: 'text', text: texto }
}

function limparInlines(conteudo, ctx) {
  if (!Array.isArray(conteudo)) return []
  return conteudo.map(n => limparInline(n, ctx)).filter(Boolean)
}

function paragrafo(inlines, tamanho) {
  const p = { type: 'paragraph' }
  if (tamanho === 'pequeno') p.attrs = { tamanho: 'pequeno' }
  if (inlines.length) p.content = inlines
  return p
}

// Lista de nós em posição de bloco → só blocos válidos. Texto solto (fora de
// parágrafo) vira parágrafo; nó desconhecido cai inteiro.
function limparBlocos(conteudo, ctx, profundidade) {
  if (!Array.isArray(conteudo)) return []
  const saida = []
  let soltos = []
  const fecharSoltos = () => { if (soltos.length) { saida.push(paragrafo(soltos)); soltos = [] } }
  for (const no of conteudo) {
    if (ctx.nos > NOS_MAX) break
    const tipo = no && typeof no === 'object' ? no.type : null
    if (INLINE.has(tipo)) {
      const i = limparInline(no, ctx)
      if (i) soltos.push(i)
      continue
    }
    fecharSoltos()
    if (!BLOCOS.has(tipo)) { ctx.nos++; continue }
    const b = limparBloco(no, ctx, profundidade)
    if (b) saida.push(b)
  }
  fecharSoltos()
  return saida
}

function limparBloco(no, ctx, profundidade) {
  ctx.nos++
  switch (no.type) {
    case 'paragraph':
      return paragrafo(limparInlines(no.content, ctx), no.attrs?.tamanho)
    case 'heading': {
      const h = { type: 'heading', attrs: { level: 2 } }
      const inl = limparInlines(no.content, ctx)
      if (inl.length) h.content = inl
      return h
    }
    case 'bulletList':
    case 'orderedList': {
      if (profundidade >= PROFUNDIDADE_MAX || !Array.isArray(no.content)) return null
      const itens = []
      for (const li of no.content) {
        if (!li || typeof li !== 'object' || li.type !== 'listItem') continue
        ctx.nos++
        let filhos = limparBlocos(li.content, ctx, profundidade + 1)
        // o editor exige parágrafo como primeiro filho do item da lista
        if (!filhos.length || filhos[0].type !== 'paragraph') filhos = [paragrafo([]), ...filhos]
        itens.push({ type: 'listItem', content: filhos })
      }
      if (!itens.length) return null
      if (no.type !== 'orderedList') return { type: no.type, content: itens }
      const inicio = Number(no.attrs?.start)
      return {
        type: 'orderedList',
        attrs: { start: Number.isInteger(inicio) && inicio >= 1 && inicio <= 100000 ? inicio : 1 },
        content: itens,
      }
    }
    default:
      return null
  }
}

// Documento limpo, ou null se vazio/inválido. Não altera a entrada.
export function sanitizarAnotacao(doc) {
  let d = doc
  if (typeof d === 'string') {
    try { d = JSON.parse(d) } catch { return null }
  }
  if (!d || typeof d !== 'object' || Array.isArray(d) || d.type !== 'doc') return null
  const ctx = { nos: 0 }
  const content = limparBlocos(d.content, ctx, 0)
  const limpo = { type: 'doc', content }
  return anotacaoVazia(limpo) ? null : limpo
}

// Sem texto nenhum (só parágrafos vazios, listas vazias)
export function anotacaoVazia(doc) {
  if (!doc || typeof doc !== 'object') return true
  const pilha = [doc]
  while (pilha.length) {
    const n = pilha.pop()
    if (n?.type === 'text' && typeof n.text === 'string' && n.text.trim()) return false
    if (Array.isArray(n?.content)) pilha.push(...n.content)
  }
  return true
}

export function tamanhoAnotacao(doc) {
  return doc ? JSON.stringify(doc).length : 0
}

// Pronto para gravar: { valor } (null = sem anotação) ou { erro }
export function anotacaoParaGravar(doc) {
  const limpo = sanitizarAnotacao(doc)
  if (tamanhoAnotacao(limpo) > ANOTACAO_MAX) {
    return { erro: 'A anotação passou do tamanho máximo. Divida o texto ou apague um trecho para voltar a salvar.' }
  }
  return { valor: limpo }
}
