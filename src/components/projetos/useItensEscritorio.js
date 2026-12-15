import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, supabaseReady, fetchAllRows } from '../../services/supabaseClient.js'
import { SELECT_PROJETO_LISTAS } from '../../utils/projetos.js'
import { SELECT_ITEM, useGravacoesItens } from './useItensProjeto.js'

// Itens de TODOS os projetos ATIVOS do escritório, para as listas de Controle
// e Alinhamento (/projetos/tarefas). Uma consulta só: projeto_itens com os
// projetos ativos junto (inner join do PostgREST), paginada de 500 em 500.
// Lê a árvore inteira de cada projeto ativo porque as horas de quem tem itens
// dentro são somas (horasPorItem) e o contexto "Projeto › Etapa" precisa dos pais.
// NUNCA lê projeto_financeiro: nenhuma destas telas mostra R$.
// Gestor e comum não recebem projeto arquivado do servidor (RLS da 063); aqui
// só entram os ativos de qualquer forma.
//
// FONTE ÚNICA: `itens` é o estado que as listas desenham. Toda gravação
// (useGravacoesItens) muda esse estado na hora e volta atrás se falhar.
// Ao abrir a tela os dados são buscados de novo; enquanto isso aparece o que
// a última visita deixou (cache do módulo, por escritório), sem esqueleto,
// para refletir mudanças feitas em outras telas sem F5.
//
// Situação dos projetos: 'ativo' (padrão, as listas) ou a do filtro do
// Cronograma: 'pausado', 'concluido', 'arquivado' (só o master recebe, RLS
// da 063) ou 'abertos' (tudo menos arquivado). Cada situação tem seu cache.
//
// Índices usados: projetos (empresa_id, situacao) e projeto_itens
// (projeto_id, parent_id, ordem), da migration_063.

export const SELECT_ITEM_LISTAS = `${SELECT_ITEM}, projetos!inner(${SELECT_PROJETO_LISTAS})`
const PAGINA = 500

// última leitura (por escritório), só para mostrar algo enquanto atualiza
let cache = null // { chave: "empresa|situação", itens, projetos }

export default function useItensEscritorio(empresaId, toast, { situacao = 'ativo' } = {}) {
  const chave = empresaId ? `${empresaId}|${situacao}` : null
  const doCache = cache && chave && cache.chave === chave ? cache : null
  const [itens, setItens] = useState(() => doCache?.itens || [])
  const [projetos, setProjetos] = useState(() => doCache?.projetos || new Map())
  const [estado, setEstado] = useState(doCache ? 'pronto' : 'carregando') // 'carregando' | 'pronto' | 'erro'
  const [atualizando, setAtualizando] = useState(false)
  const itensRef = useRef(itens)
  itensRef.current = itens
  // de qual escritório e situação são os dados na tela (trocar não mostra os do outro)
  const dadosDe = useRef(doCache ? chave : null)
  const pedido = useRef(0)

  const carregar = useCallback(async () => {
    const meu = ++pedido.current
    if (!supabaseReady || !empresaId) {
      setItens([]); setProjetos(new Map()); setEstado('pronto'); dadosDe.current = chave; return
    }
    const temDados = dadosDe.current === chave
    if (temDados) setAtualizando(true)
    else { setItens([]); setProjetos(new Map()); setEstado('carregando') }
    const { data, error } = await fetchAllRows(() => supabase
      .from('projeto_itens')
      .select(SELECT_ITEM_LISTAS)
      .eq('empresa_id', empresaId)
      .filter('projetos.situacao', situacao === 'abertos' ? 'neq' : 'eq', situacao === 'abertos' ? 'arquivado' : situacao)
      .order('id'), PAGINA)
    if (meu !== pedido.current) return // resposta velha: outra busca já começou
    setAtualizando(false)
    if (error) {
      if (temDados) toast('Não foi possível atualizar a lista. Mostrando a última versão carregada.')
      else setEstado('erro')
      return
    }
    const porId = new Map()
    const lista = (data || []).map(({ projetos: projeto, ...item }) => {
      if (projeto) porId.set(projeto.id, projeto)
      return item
    })
    dadosDe.current = chave
    setProjetos(porId)
    setItens(lista)
    setEstado('pronto')
  }, [empresaId, situacao, chave, toast])

  useEffect(() => { carregar() }, [carregar])

  // guarda a última versão (já com as gravações feitas aqui) para a próxima visita
  useEffect(() => {
    if (estado === 'pronto' && chave && dadosDe.current === chave) cache = { chave, itens, projetos }
  }, [estado, chave, itens, projetos])

  const { atualizar, excluir } = useGravacoesItens(setItens, itensRef, toast)

  return { itens, projetos, estado, atualizando, recarregar: carregar, atualizar, excluir }
}
