import { useEffect, useId, useState } from 'react'
import Select from './Select.jsx'
import { TIPOS_PRAZO, PRAZO_DIAS_MAX, diasValidos, situacaoReferencia, AVISO_REFERENCIA } from '../utils/prazosEtapas.js'

// Bloco "Prazo  [ 20 dias ] · [úteis ▾] · [desde o início do projeto ▾]" de
// cada etapa da precificação (migration_068). Os seletores aparecem sempre
// (apagados enquanto não há dias). Sem dias, o campo fica tracejado na cor
// de atenção: a etapa não recebe datas ao criar o projeto. A referência
// "após" lista só as etapas ANTERIORES; se a escolhida for excluída ou
// passar para depois, aparece um aviso (nada muda em silêncio).
//   etapa: { id, nome, prazo_dias, prazo_tipo, prazo_apos_etapa_id }
//   etapas: a lista na ordem atual · onSalvar(campos) grava no banco
export default function PrazoEtapaCampos({ etapa, etapas, onSalvar, readOnly = false }) {
  const [texto, setTexto] = useState(etapa.prazo_dias ?? '')
  const [erro, setErro] = useState('')
  const idBase = useId()
  useEffect(() => { setTexto(etapa.prazo_dias ?? '') }, [etapa.prazo_dias])

  const dias = diasValidos(etapa.prazo_dias)
  const nomeEtapa = (e) => (e?.nome && e.nome !== '(etapa sem nome)' ? e.nome : 'etapa sem nome')
  const situacao = situacaoReferencia(etapas, etapa)
  const refInvalida = situacao === 'removida' || situacao === 'depois'
  const indice = etapas.findIndex(e => e.id === etapa.id)
  const anteriores = etapas.slice(0, Math.max(0, indice))
  const ref = etapas.find(e => e.id === etapa.prazo_apos_etapa_id)
  const tipo = etapa.prazo_tipo === 'corridos' ? 'corridos' : 'uteis'

  function salvarDias() {
    const t = String(texto).trim()
    setErro('')
    if (t === '') {
      if (etapa.prazo_dias != null) onSalvar({ prazo_dias: null })
      return
    }
    const n = diasValidos(t)
    if (!n) {
      setErro(`Use um número inteiro de 1 a ${PRAZO_DIAS_MAX}.`)
      setTexto(etapa.prazo_dias ?? '')
      return
    }
    if (n !== etapa.prazo_dias) onSalvar({ prazo_dias: n, ...(etapa.prazo_tipo ? {} : { prazo_tipo: 'uteis' }) })
  }

  if (readOnly) {
    return (
      <span className="ee-prazo ee-prazo-leitura">
        <span className="ee-prazo-rotulo">Prazo</span>
        {dias
          ? <span>{dias} {dias === 1 ? 'dia' : 'dias'} {tipo === 'corridos' ? 'corridos' : 'úteis'} · {situacao === 'inicio' ? 'desde o início do projeto' : `após ${nomeEtapa(ref)}`}</span>
          : <span className="ee-prazo-sem">sem prazo</span>}
      </span>
    )
  }

  const opcoesRef = [
    { value: '', label: 'desde o início do projeto' },
    ...anteriores.map(a => ({ value: a.id, label: `após ${nomeEtapa(a)}` })),
    ...(situacao === 'removida' ? [{ value: etapa.prazo_apos_etapa_id, label: 'após (etapa excluída)' }] : []),
    ...(situacao === 'depois' ? [{ value: etapa.prazo_apos_etapa_id, label: `após ${nomeEtapa(ref)} (vem depois)` }] : []),
  ]
  const idSem = `${idBase}-sem`
  const idAviso = `${idBase}-aviso`

  return (
    <div className={`ee-prazo${dias ? '' : ' ee-prazo-vazio'}`} role="group" aria-label={`Prazo da etapa “${nomeEtapa(etapa)}”`}>
      <span className="ee-prazo-rotulo" aria-hidden="true">Prazo</span>
      <span className="ee-prazo-controles">
        <label className={`ee-campo ee-campo-dias${dias ? '' : ' ee-campo-vazio'}${erro ? ' ee-campo-erro' : ''}`}
          title={dias ? undefined : 'Sem prazo: ao criar o projeto, esta etapa fica sem datas'}>
          <input
            type="number" inputMode="numeric" min="1" max={PRAZO_DIAS_MAX} step="1"
            className="ee-campo-input"
            value={texto}
            placeholder="0"
            aria-label={`Prazo da etapa “${nomeEtapa(etapa)}”, em dias`}
            aria-invalid={erro ? true : undefined}
            aria-describedby={[!dias && idSem, (erro || refInvalida) && idAviso].filter(Boolean).join(' ') || undefined}
            onChange={(ev) => setTexto(ev.target.value)}
            onBlur={salvarDias}
            onKeyDown={(ev) => { if (ev.key === 'Enter') ev.currentTarget.blur() }}
          />
          <span className="ee-campo-unidade" aria-hidden="true">{dias === 1 ? 'dia' : 'dias'}</span>
        </label>
        <span className="ee-prazo-sep" aria-hidden="true">·</span>
        <Select className="ee-prazo-sel ee-prazo-tipo" value={tipo}
          options={TIPOS_PRAZO} ariaLabel={`Tipo de dias da etapa “${nomeEtapa(etapa)}”`}
          onChange={(v) => v !== etapa.prazo_tipo && onSalvar({ prazo_tipo: v })} />
        <span className="ee-prazo-sep" aria-hidden="true">·</span>
        <Select className={`ee-prazo-sel ee-prazo-ref${refInvalida ? ' ee-prazo-ref-invalida' : ''}`}
          value={etapa.prazo_apos_etapa_id || ''} options={opcoesRef}
          ariaLabel={`Início da etapa “${nomeEtapa(etapa)}”`}
          onChange={(v) => (v || null) !== (etapa.prazo_apos_etapa_id || null) && onSalvar({ prazo_apos_etapa_id: v || null })} />
      </span>
      {!dias && <span id={idSem} className="ee-sr">Sem prazo: ao criar o projeto, esta etapa fica sem datas.</span>}
      {(erro || refInvalida) && (
        <span className="ee-prazo-aviso" id={idAviso} role="alert">{erro || AVISO_REFERENCIA[situacao]}</span>
      )}
    </div>
  )
}
