// Atividade dos itens (comentários + histórico), migration_067. Lógica pura,
// testada em scripts/testar_projetos.mjs. A tela só monta o que sai daqui.
import { STATUS_ITEM, NIVEL_ROTULO, fmtHoras } from './projetos.js'
import { anotacaoParaGravar } from './anotacoes.js'

export const ATIVIDADES_POR_PAGINA = 20
export const FUSAO_MINUTOS = 10
export const SELECT_ATIVIDADE = 'id, item_id, tipo, autor_id, corpo, acao, dados, created_at, editado_em'

export const FILTROS_ATIVIDADE = [
  { value: 'tudo', label: 'Tudo' },
  { value: 'comentario', label: 'Comentários' },
  { value: 'log', label: 'Histórico' },
]

const TZ = 'America/Sao_Paulo'

// "26/11/2026 às 16:02" (fuso de São Paulo)
export function fmtDataHora(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const data = d.toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' })
  const hora = d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })
  return `${data} às ${hora}`
}

// tooltip: "quinta-feira, 26 de novembro de 2026 às 16:02:05"
export function fmtDataHoraCompleta(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const data = d.toLocaleDateString('pt-BR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const hora = d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour12: false })
  return `${data} às ${hora}`
}

// '2026-11-30' → '30/11/2026' (sem passar por Date: não muda de dia com fuso)
function fmtDia(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v)
}

// valor de um campo do histórico, legível; null vira o "vazio" do campo
export function valorLog(campo, v) {
  const vazio = v == null || v === ''
  switch (campo) {
    case 'status': return vazio ? '—' : (STATUS_ITEM[v]?.rotulo || String(v))
    case 'responsavel': return vazio ? 'sem responsável' : String(v)
    case 'prazo': return vazio ? 'sem prazo' : fmtDia(v)
    case 'inicio': return vazio ? 'sem data' : fmtDia(v)
    case 'horas_realizadas': return `${fmtHoras(vazio ? 0 : Number(v))} h`
    case 'horas_estimadas': return vazio ? 'sem estimativa' : `${fmtHoras(Number(v))} h`
    case 'nome': return vazio ? '—' : `“${v}”`
    default: return vazio ? '—' : String(v)
  }
}

const FRASE_CAMPO = {
  nome_alterado: 'renomeou',
  status_alterado: 'alterou o status',
  responsavel_alterado: 'alterou o responsável',
  prazo_alterado: 'alterou o prazo',
  inicio_alterado: 'alterou o início',
  horas_trabalhadas_alteradas: 'alterou as horas trabalhadas',
  horas_estimadas_alteradas: 'alterou as horas estimadas',
}

// artigo do nível: "a tarefa", "a etapa", "a subtarefa"
const comArtigo = (nivel) => (NIVEL_ROTULO[nivel] ? `a ${NIVEL_ROTULO[nivel].toLowerCase()}` : 'o item')

// Texto do registro SEM o autor (a tela põe o nome em negrito antes):
//   "alterou o status de Fazendo para Concluído"
// nivel = nível do item da página (o subitem é nivel + 1)
export function textoLog(a, nivel) {
  const d = a?.dados || {}
  if (FRASE_CAMPO[a?.acao]) {
    return `${FRASE_CAMPO[a.acao]} de ${valorLog(d.campo, d.de)} para ${valorLog(d.campo, d.para)}`
  }
  switch (a?.acao) {
    case 'item_criado': return `criou ${comArtigo(nivel)}`
    case 'subitem_criado': return `adicionou ${comArtigo(nivel + 1)} “${d.nome || ''}”`
    case 'subitem_excluido': return `excluiu ${comArtigo(nivel + 1)} “${d.nome || ''}”`
    default: return 'fez uma alteração'
  }
}

// Nome mostrado no lugar do autor
export function nomeAutor(a, pessoas = []) {
  if (a?.tipo === 'comentario' && a?.dados?.anotacao_anterior) return 'Anotação anterior'
  if (!a?.autor_id) return a?.tipo === 'log' ? 'Sistema' : 'Autor desconhecido'
  const p = pessoas.find(x => x.id === a.autor_id)
  return p ? (p.nome || p.email || 'Pessoa') : 'Pessoa removida da equipe'
}

// Junta, para exibir, registros seguidos (lista do mais novo para o mais
// antigo) do MESMO autor no MESMO campo em até 10 min — o banco já funde ao
// gravar; isto cobre o que veio de antes ou de outra forma. Se o resultado
// volta ao valor inicial, o registro some. Comentários e registros sem campo
// passam como estão.
export function agruparLogs(lista, minutos = FUSAO_MINUTOS) {
  const saida = []
  for (const a of lista || []) {
    const ant = saida[saida.length - 1]
    if (
      ant && a.tipo === 'log' && ant.tipo === 'log' && a.autor_id && a.autor_id === ant.autor_id
      && a.acao === ant.acao && a.dados?.campo && FRASE_CAMPO[a.acao]
      && Math.abs(new Date(ant.created_at) - new Date(a.created_at)) <= minutos * 60000
    ) {
      // `ant` é o mais novo; `a` é o anterior a ele: de = o de `a`
      saida[saida.length - 1] = { ...ant, dados: { ...ant.dados, de: a.dados?.de } }
      continue
    }
    saida.push(a)
  }
  return saida.filter(a => !(a.tipo === 'log' && a.dados?.campo && FRASE_CAMPO[a.acao]
    && String(a.dados.de ?? '') === String(a.dados.para ?? '')))
}

// Comentário pronto para gravar: mesma limpeza e limite das anotações; vazio
// não é comentário.
export function comentarioParaGravar(doc) {
  const { valor, erro } = anotacaoParaGravar(doc)
  if (erro) return { valor: null, erro }
  if (!valor) return { valor: null, erro: 'Escreva um comentário.' }
  return { valor, erro: null }
}

// Permissões de um comentário (o banco confere tudo: RLS da 067).
//   perm: permissoesProjeto(...); usuarioId: usuarios.id de quem está logado
//   comentar: quem edita o item; editar: só o autor (sem autor: só master);
//   excluir: o autor ou o master. Histórico: ninguém.
export function permissoesAtividade(perm, papel, usuarioId, a) {
  const grava = !!perm?.editarItem
  const master = grava && (papel === 'master' || papel === 'prolu_admin')
  const comentario = a?.tipo === 'comentario'
  const meu = comentario && !!usuarioId && a.autor_id === usuarioId
  return {
    editar: comentario && grava && (meu || (!a.autor_id && master)),
    excluir: comentario && grava && (meu || master),
  }
}
