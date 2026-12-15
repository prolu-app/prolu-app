import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, supabaseReady } from '../../services/supabaseClient.js'
import { idsDaSubarvore, moverItem, proximaOrdem, gravarItemOtimista } from '../../utils/projetos.js'
import { msgErro } from '../../screens/Projetos.jsx'

// Itens (etapas, tarefas e subtarefas) de um projeto, com as gravações usadas
// pela tabela (ProjetoDetalhe) e pela página do item (ProjetoItem). Gravação
// otimista: a tela muda na hora e volta atrás se o servidor recusar (RLS e
// gatilhos da migration_063 continuam sendo a regra).
//
// anotacoes NÃO vem aqui: a coluna antiga não é mais lida (virou comentário na Atividade, migration_067).

export const SELECT_ITEM =
  'id, projeto_id, parent_id, nivel, nome, ordem, data_inicio, prazo, responsavel_id, status, concluido_em, horas_estimadas, horas_realizadas, created_at'

export default function useItensProjeto(projetoId, toast) {
  const [itens, setItens] = useState([])
  const [estado, setEstado] = useState('carregando') // 'carregando' | 'pronto' | 'erro'
  const itensRef = useRef(itens)
  itensRef.current = itens

  const carregar = useCallback(async () => {
    if (!supabaseReady || !projetoId) { setItens([]); setEstado('pronto'); return }
    setEstado('carregando')
    const { data, error } = await supabase
      .from('projeto_itens').select(SELECT_ITEM).eq('projeto_id', projetoId).order('ordem').order('created_at')
    if (error) { setEstado('erro'); return }
    setItens(data || [])
    setEstado('pronto')
  }, [projetoId])

  useEffect(() => { carregar() }, [carregar])

  const { atualizar, excluir } = useGravacoesItens(setItens, itensRef, toast)

  const criar = useCallback(async (parentId, nome) => {
    const irmaos = itensRef.current.filter(i => (i.parent_id || null) === (parentId || null))
    const { data, error } = await supabase
      .from('projeto_itens')
      .insert({ projeto_id: projetoId, parent_id: parentId || null, nome, ordem: proximaOrdem(irmaos) })
      .select(SELECT_ITEM)
      .single()
    if (error) { toast(msgErro(error, 'Não foi possível criar o item')); return null }
    setItens(lista => [...lista, data])
    return data
  }, [projetoId, toast])

  const mover = useCallback(async (itemId, direcao) => {
    const lista = itensRef.current
    const item = lista.find(i => i.id === itemId)
    if (!item) return
    const irmaos = lista.filter(i => (i.parent_id || null) === (item.parent_id || null))
    const mudancas = moverItem(irmaos, itemId, direcao)
    if (!mudancas.length) return
    const nova = new Map(mudancas.map(m => [m.id, m.ordem]))
    setItens(l => l.map(i => (nova.has(i.id) ? { ...i, ordem: nova.get(i.id) } : i)))
    const resultados = await Promise.all(mudancas.map(m =>
      supabase.from('projeto_itens').update({ ordem: m.ordem }).eq('id', m.id).select('id').maybeSingle()))
    const falha = resultados.find(r => r.error || !r.data)
    if (falha) { setItens(lista); toast(msgErro(falha.error, 'Não foi possível reordenar')) }
  }, [toast])

  return { itens, estado, recarregar: carregar, atualizar, criar, excluir, mover }
}

// Gravações de um item, usadas pela página do projeto/item e pelas listas de
// Controle e Alinhamento (useItensEscritorio). Otimista: a tela muda na hora
// e volta atrás se o servidor recusar.
//   atualizar(id, campos) → true/false · excluir(id) → true/false
export function useGravacoesItens(setItens, itensRef, toast) {
  const atualizar = useCallback((itemId, campos) => gravarItemOtimista({
    ler: () => itensRef.current,
    escrever: setItens,
    salvar: (id, c) => supabase.from('projeto_itens').update(c).eq('id', id).select(SELECT_ITEM).maybeSingle(),
    avisar: (error) => toast(msgErro(error, 'Não foi possível salvar a alteração')),
  }, itemId, campos), [setItens, itensRef, toast])

  const excluir = useCallback(async (itemId) => {
    const { data, error } = await supabase.from('projeto_itens').delete().eq('id', itemId).select('id')
    if (error || !data?.length) { toast(msgErro(error, 'Não foi possível excluir')); return false }
    const saem = idsDaSubarvore(itensRef.current, itemId)
    setItens(lista => lista.filter(i => !saem.has(i.id)))
    toast('Excluído')
    return true
  }, [setItens, itensRef, toast])

  return { atualizar, excluir }
}
