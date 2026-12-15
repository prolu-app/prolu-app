import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DatePicker } from './DatePicker.jsx'
import { IconCalendar } from './Icons.jsx'
import { lerValorDigitado, temValor, numeroOuNulo } from '../utils/fechamento.js'
import './FechamentoModal.css'

// Popups daqui vão num portal no body, acima da gaveta do CRM (scrim 90,
// gaveta 95) e de outros modais: com fundo escuro próprio, foco preso
// dentro, Esc = Cancelar e, ao fechar, o foco volta para quem abriu (o
// campo de status da tabela ou da gaveta). O calendário (800) e as listas
// do Select (300) continuam por cima.
const Z_POPUP = 120
const FOCAVEIS = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function usePopupAcessivel(dialogRef, onCancelar) {
  // foco volta para o elemento que abriu o popup
  useEffect(() => {
    const origem = document.activeElement
    return () => { if (origem && typeof origem.focus === 'function' && document.contains(origem)) origem.focus() }
  }, [])
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') {
        // calendário aberto dentro do popup: o Esc é dele
        if (document.querySelector('.dp-calendar')) return
        e.stopPropagation(); e.preventDefault(); onCancelar(); return
      }
      if (e.key !== 'Tab' || !dialogRef.current) return
      const lista = [...dialogRef.current.querySelectorAll(FOCAVEIS)].filter(el => el.offsetParent !== null)
      if (!lista.length) return
      const primeiro = lista[0], ultimo = lista[lista.length - 1]
      const dentro = dialogRef.current.contains(document.activeElement)
      if (!dentro) { e.preventDefault(); primeiro.focus(); return }
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus() }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [dialogRef, onCancelar])
}

// fundo do popup: o clique não chega na gaveta nem em nada por baixo
function FundoPopup({ onCancelar, children }) {
  const parar = (e) => e.stopPropagation()
  return createPortal(
    <div className="modal-overlay fm-fundo" style={{ zIndex: Z_POPUP }}
      onMouseDown={parar} onTouchStart={parar}
      onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) onCancelar() }}>
      {children}
    </div>,
    document.body,
  )
}

const fmtBRL = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0, maximumFractionDigits: 2 })

// Campo de data com ícone de calendário, no estilo dos campos de modal
// (fundo creme, anel verde no foco). Usado aqui e no "Criar projeto".
export function CampoData({ value, onChange, ariaLabel, obrigatorio = false }) {
  return (
    <span className="cd-campo">
      <IconCalendar className="cd-icone" aria-hidden="true" />
      <DatePicker
        value={value || ''}
        onChange={(v) => onChange(v || '')}
        ariaLabel={ariaLabel}
        className="dp-field cd-gatilho"
        renderValue={(v) => v
          ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`
          : <span className="dp-placeholder">{obrigatorio ? 'Escolha a data' : 'dd/mm/aaaa'}</span>}
      />
    </span>
  )
}

// Popup ao passar um negócio para "Fechado" (tabela, gaveta, mobile).
// Valor de fechamento obrigatório (R$ 0 vale; vazio não). Cancelar mantém o
// status anterior (quem chamou só grava no Confirmar).
//   proposta: valor da proposta do negócio (null = sem proposta)
//   onConfirmar({ valor, data }) · onCancelar()
export default function FechamentoModal({ nome, proposta, dataInicial, onConfirmar, onCancelar }) {
  const [valor, setValor] = useState('')
  const [data, setData] = useState(dataInicial)
  const [tocado, setTocado] = useState(false)
  const inputRef = useRef(null)
  const dialogRef = useRef(null)
  usePopupAcessivel(dialogRef, onCancelar)
  const temProposta = temValor(proposta)
  const lido = lerValorDigitado(valor)
  const erroValor = tocado && lido === null
    ? (String(valor).trim() === '' ? 'Informe o valor de fechamento (R$ 0 também vale).' : 'Valor inválido. Use só números, como 12500 ou 12.500,00.')
    : ''
  const pode = lido !== null && !!data

  useEffect(() => { inputRef.current?.focus() }, [])

  function confirmar(e) {
    e?.preventDefault()
    setTocado(true)
    if (!pode) { inputRef.current?.focus(); return }
    onConfirmar({ valor: lido, data })
  }

  return (
    <FundoPopup onCancelar={onCancelar}>
      <form ref={dialogRef} className="modal fm-modal" role="dialog" aria-modal="true" aria-labelledby="fm-titulo" onSubmit={confirmar} noValidate>
        <div className="modal-title" id="fm-titulo">Fechar negócio</div>
        {nome && <p className="fm-nome">{nome}</p>}
        <div className="modal-field">
          <label className="modal-label" htmlFor="fm-valor">Valor de fechamento <span className="fm-obrig" aria-hidden="true">*</span></label>
          <div className="fm-valor-linha">
            <span className="fm-moeda-campo">
              <span className="fm-moeda" aria-hidden="true">R$</span>
              <input
                ref={inputRef}
                id="fm-valor"
                className="modal-input fm-valor"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0,00"
                value={valor}
                required
                aria-required="true"
                aria-invalid={erroValor ? true : undefined}
                aria-describedby={erroValor ? 'fm-valor-erro' : undefined}
                onChange={e => setValor(e.target.value)}
                onBlur={() => setTocado(true)}
              />
            </span>
            {temProposta && (
              <button type="button" className="btn-cancel fm-usar" onClick={() => { setValor(String(numeroOuNulo(proposta)).replace('.', ',')); setTocado(true) }}>
                Usar o valor da proposta
              </button>
            )}
          </div>
          {temProposta && <p className="fm-dica">Proposta: {fmtBRL(numeroOuNulo(proposta))}</p>}
          {erroValor && <p className="fm-erro" id="fm-valor-erro" role="alert">{erroValor}</p>}
        </div>
        <div className="modal-field">
          <span className="modal-label" id="fm-data-rotulo">Data de fechamento <span className="fm-obrig" aria-hidden="true">*</span></span>
          <CampoData value={data} onChange={setData} ariaLabel="Data de fechamento" obrigatorio />
        </div>
        <div className="modal-actions">
          <button className="btn-cancel" type="button" onClick={onCancelar}>Cancelar</button>
          <button className="btn-primary" type="submit">Confirmar fechamento</button>
        </div>
      </form>
    </FundoPopup>
  )
}

// Confirmação da ação em massa para "Fechado"
export function FechamentoMassaModal({ qtd, pulados, onConfirmar, onCancelar }) {
  const dialogRef = useRef(null)
  usePopupAcessivel(dialogRef, onCancelar)
  useEffect(() => { dialogRef.current?.querySelector('.btn-primary, .btn-cancel')?.focus() }, [])
  return (
    <FundoPopup onCancelar={onCancelar}>
      <div ref={dialogRef} className="modal fm-modal" role="dialog" aria-modal="true" aria-labelledby="fm-massa-titulo">
        <div className="modal-title" id="fm-massa-titulo">Fechar {qtd} {qtd === 1 ? 'negócio' : 'negócios'}</div>
        {qtd > 0 && (
          <p className="fm-texto">
            Cada negócio será fechado com o <strong>valor da proposta</strong> como valor de fechamento e a data de hoje
            (quem já tem data de fechamento mantém a sua). Depois, dá para ajustar o valor de cada um na gaveta.
          </p>
        )}
        {pulados.length > 0 && (
          <div className="fm-pulados" role="status">
            <p>{pulados.length === 1 ? 'Este negócio está sem valor de proposta e não será fechado:' : `Estes ${pulados.length} negócios estão sem valor de proposta e não serão fechados:`}</p>
            <ul>{pulados.slice(0, 8).map(p => <li key={p.id}>{p.nome}</li>)}</ul>
            {pulados.length > 8 && <p>e mais {pulados.length - 8}.</p>}
            <p>Feche cada um pela tabela ou pela gaveta, informando o valor.</p>
          </div>
        )}
        <div className="modal-actions">
          <button className="btn-cancel" type="button" onClick={onCancelar}>Cancelar</button>
          {qtd > 0 && <button className="btn-primary" type="button" onClick={onConfirmar}>Fechar {qtd}</button>}
        </div>
      </div>
    </FundoPopup>
  )
}
