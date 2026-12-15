import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import Select from '../Select.jsx'
import { DatePicker } from '../DatePicker.jsx'
import SeletorPessoa, { nomePessoa, RotuloPessoa } from '../SeletorPessoa.jsx'
import { IconCheck, IconChevronDown, IconChevronRight, IconMore } from '../Icons.jsx'
import {
  STATUS_ITEM, NIVEL_ROTULO, fmtData, fmtHoras, parseHoras, passoHoras, itemAtrasado, alternarConcluido, textosExcluir,
} from '../../utils/projetos.js'
import { useToast } from '../../contexts/ToastContext.jsx'
import './ItensTabela.css'

// Linha única de etapa/tarefa/subtarefa (tabela do projeto, "Itens dentro" da
// página do item e, no futuro, as listas de Controle e Alinhamento). Tudo é
// editado na própria linha: o campo em edição ocupa a MESMA caixa do valor
// exibido (classe .pj-cx, altura fixa), então nada ao redor se mexe.
// Quem não pode editar (permissoesItem) vê o valor, sem controle.

// ── caixa de texto em linha (renomear e criar) ──
// Enter salva, Esc cancela, sair do campo salva (vazio ou igual = cancela).
//   onSalvar(texto) → true/false; onFechar({ foco }) — foco: voltar o foco ao
//   botão de origem (teclado), não quando a pessoa clicou em outro lugar.
//   manterAberto: depois do Enter o campo limpa e segue aberto (criar vários).
export function TextoEmLinha({ valorInicial = '', onSalvar, onFechar, ariaLabel, placeholder, manterAberto = false, className = '' }) {
  const [valor, setValor] = useState(valorInicial)
  const salvando = useRef(false)
  const fechado = useRef(false)
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus(); ref.current?.select() }, [])

  function fechar(foco) { if (!fechado.current) { fechado.current = true; onFechar({ foco }) } }

  async function salvar(viaTeclado) {
    if (salvando.current || fechado.current) return
    const v = valor.trim()
    if (!v || v === valorInicial.trim()) { fechar(viaTeclado); return }
    salvando.current = true
    const ok = await onSalvar(v)
    salvando.current = false
    if (!ok) { if (!viaTeclado) fechar(false); return } // erro: no Enter o texto fica para tentar de novo
    if (manterAberto && viaTeclado) { setValor(''); ref.current?.focus() } else fechar(viaTeclado)
  }

  return (
    <input
      ref={ref}
      className={`pj-cx pj-cx-input ${className}`}
      value={valor}
      maxLength={300}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(e) => setValor(e.target.value)}
      onBlur={() => salvar(false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); salvar(true) }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true) }
      }}
    />
  )
}

// ── horas (aceita 1,5) ──
// vazio: null (estimada) ou 0 (trabalhada, nunca vazia no banco)
// Setas ▲▼ (clique, segurar, ou ↑/↓ no teclado) somam/subtraem 0,5 dentro de
// 0…100 000 e o número muda NA HORA; grava sozinho após PAUSA_SALVAR sem novo
// passo (o campo segue aberto e com foco), no Enter ou ao sair do campo com
// valor válido. Esc descarta o que ainda não foi gravado. Sair com valor
// inválido descarta e avisa. Falha ao gravar: o hook desfaz e avisa; aqui o
// rascunho volta ao valor salvo.
// No modo exibição as setas (hover/foco) também são clicáveis: abrem o campo
// já com o passo aplicado.
// No toque as setas somem e fica o teclado numérico (inputMode decimal).
// unidade: mostra "4 h" com a unidade colada ao número (página do item).
// mostrarZero: trabalhadas em 0 aparecem como "0", não "—" (popover de horas).
// onSalvar(valor) pode devolver uma Promise<boolean> (false = falhou).
const PAUSA_SALVAR = 500
const SEGURAR_ATRASO = 400
const SEGURAR_INTERVALO = 90
export function CampoHoras({ valor, editavel, onSalvar, ariaLabel, vazioVira = null, className = '', unidade, mostrarZero = false }) {
  const toast = useToast()
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState('')
  const [invalido, setInvalido] = useState(false)
  const botaoRef = useRef(null)
  const inputRef = useRef(null)
  const fechando = useRef(false)
  // timers e callbacks leem refs (não o estado do render em que nasceram)
  const textoRef = useRef('')
  const valorRef = useRef(valor)
  const onSalvarRef = useRef(onSalvar)
  const pausa = useRef(null)
  const segurar = useRef(null)
  const montado = useRef(true)
  valorRef.current = valor
  onSalvarRef.current = onSalvar
  const vazio = mostrarZero && vazioVira === 0 ? false : valor == null || (vazioVira === 0 && Number(valor) === 0)
  const exibido = vazio ? '—' : fmtHoras(valor ?? 0)
  const classes = `pj-cx pj-cx-num${unidade ? ' pj-cx-unid' : ''} ${className}`
  const comUnidade = (t) => (unidade && t !== '—' ? <><span>{t}</span><span className="pj-unid">{unidade}</span></> : t)

  useLayoutEffect(() => { if (editando) { inputRef.current?.focus(); inputRef.current?.select() } }, [editando])
  // ao desmontar (ex.: popover fechado), grava o passo pendente
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
      clearTimeout(segurar.current)
      if (pausa.current) { clearTimeout(pausa.current); pausa.current = null; gravar() }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!editavel) return <span className={`${classes} pj-cx-leitura`}>{comUnidade(exibido)}</span>

  function mudar(t) { textoRef.current = t; setTexto(t); setInvalido(false) }
  function cancelarPausa() { clearTimeout(pausa.current); pausa.current = null }
  function pararSegurar() { clearTimeout(segurar.current); segurar.current = null }

  // grava o rascunho se for válido e diferente do salvo; não fecha o campo
  function gravar() {
    const n = parseHoras(textoRef.current)
    if (Number.isNaN(n)) return false
    const novo = n == null ? vazioVira : n
    const anterior = valorRef.current
    if (novo === (anterior == null ? null : Number(anterior))) return true
    Promise.resolve(onSalvarRef.current(novo)).then((ok) => {
      // falhou: o hook já desfez o valor e avisou; o rascunho aberto volta ao salvo
      // (só se a pessoa não mexeu de novo nesse meio-tempo)
      if (ok === false && montado.current && parseHoras(textoRef.current) === n) {
        mudar(anterior == null ? '' : fmtHoras(anterior))
      }
    })
    return true
  }
  function agendar() { cancelarPausa(); pausa.current = setTimeout(() => { pausa.current = null; gravar() }, PAUSA_SALVAR) }
  function passo(direcao) { mudar(passoHoras(textoRef.current, direcao)); agendar() }

  function abrir(direcao = 0) {
    fechando.current = false
    const base = vazio ? '' : fmtHoras(valor ?? 0)
    mudar(direcao ? passoHoras(base, direcao) : base)
    setEditando(true)
    if (direcao) agendar()
  }
  // foco: volta ao botão só quando a pessoa fechou pelo teclado (Enter/Esc)
  function fechar(foco) {
    fechando.current = true
    cancelarPausa()
    pararSegurar()
    setEditando(false)
    if (foco) requestAnimationFrame(() => botaoRef.current?.focus())
  }
  function salvarEFechar(viaTeclado) {
    if (fechando.current) return
    if (Number.isNaN(parseHoras(textoRef.current))) {
      if (viaTeclado) { setInvalido(true); inputRef.current?.focus(); return }
      fechar(false)
      toast('Horas não alteradas: use um número de 0 a 100 000 (ex.: 1,5).')
      return
    }
    cancelarPausa()
    gravar()
    fechar(viaTeclado)
  }
  // segurar a seta repete o passo; clique simples = um passo
  function apertarSeta(e, direcao) {
    if (e.button !== 0) return
    passo(direcao)
    pararSegurar()
    const repetir = () => { passo(direcao); segurar.current = setTimeout(repetir, SEGURAR_INTERVALO) }
    segurar.current = setTimeout(repetir, SEGURAR_ATRASO)
  }
  const seta = (direcao) => ({
    type: 'button',
    tabIndex: -1,
    'aria-label': direcao > 0 ? 'Mais 0,5 h' : 'Menos 0,5 h',
    onMouseDown: (e) => e.preventDefault(), // o foco fica no campo
    onPointerDown: (e) => apertarSeta(e, direcao),
    onPointerUp: pararSegurar,
    onPointerLeave: pararSegurar,
    onPointerCancel: pararSegurar,
    onClick: (e) => { if (e.detail === 0) passo(direcao) }, // leitor de tela (sem ponteiro)
  })

  // mesma caixa nos dois modos: o rascunho e as setas ficam dentro dela
  return editando ? (
    <span className={`${classes} pj-cx-campo pj-hr${invalido ? ' pj-cx-invalido' : ''}`} onClick={() => inputRef.current?.focus()}>
      <input
        ref={inputRef}
        className="pj-hr-input"
        style={unidade ? { width: `${Math.max(texto.length, 1) + 0.5}ch` } : undefined}
        inputMode="decimal"
        value={texto}
        aria-label={ariaLabel}
        aria-invalid={invalido || undefined}
        title={invalido ? 'Use um número de 0 a 100 000 (ex.: 1,5)' : 'Setas: 0,5 h'}
        onChange={(e) => { cancelarPausa(); mudar(e.target.value) }}
        onBlur={() => salvarEFechar(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); salvarEFechar(true) }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); passo(1) }
          else if (e.key === 'ArrowDown') { e.preventDefault(); passo(-1) }
        }}
      />
      {unidade && <span className="pj-unid">{unidade}</span>}
      <span className="pj-hr-setas">
        <button {...seta(1)}><SetaHoras /></button>
        <button {...seta(-1)}><SetaHoras baixo /></button>
      </span>
    </span>
  ) : (
    // as setas da dica ficam no mesmo lugar das do campo: clicar nelas já
    // aplica o passo (antes só abria o campo, e o número não mudava)
    <button ref={botaoRef} type="button" className={`${classes} pj-cx-editavel`}
      onClick={(e) => abrir(Number(e.target.closest?.('[data-passo]')?.dataset.passo) || 0)}
      aria-label={`${ariaLabel}: ${exibido === '—' ? 'sem valor' : `${exibido} h`}. Editar`}>
      {comUnidade(exibido)}
      <span className="pj-hr-dica" aria-hidden="true">
        <span data-passo="1"><SetaHoras /></span>
        <span data-passo="-1"><SetaHoras baixo /></span>
      </span>
    </button>
  )
}

const SetaHoras = ({ baixo = false }) => (
  <svg viewBox="0 0 10 6" aria-hidden="true"><path d={baixo ? 'M1 1l4 4 4-4' : 'M1 5l4-4 4 4'} /></svg>
)

// ── status ──
const STATUS_OPCOES = Object.entries(STATUS_ITEM).map(([value, s]) => ({ value, label: s.rotulo, cor: s.cor }))
const pilula = (opt) => <span className={`pill pill-${opt.cor} pj-pill`}><span className="dot" />{opt.label}</span>

export function CampoStatus({ status, editavel, onChange }) {
  const atual = STATUS_OPCOES.find(o => o.value === status) || STATUS_OPCOES[0]
  if (!editavel) return <span className="pj-cx pj-cx-leitura">{pilula(atual)}</span>
  return (
    <Select
      value={atual.value}
      onChange={onChange}
      options={STATUS_OPCOES}
      renderOption={pilula}
      ariaLabel={`Status: ${atual.label}. Alterar`}
      variante="pj-celula"
      className="pj-cx pj-cx-editavel"
    />
  )
}

// ── responsável ──
export function CampoResponsavel({ responsavelId, pessoas, editavel, onChange }) {
  const pessoa = responsavelId ? pessoas.find(p => p.id === responsavelId) : null
  const nome = responsavelId ? (nomePessoa(pessoa) || 'Pessoa removida da equipe') : ''
  const mostrar = (opt) => (opt?.value
    ? <RotuloPessoa opt={opt} />
    : <span className="pj-cel-vazia">—</span>)
  if (!editavel) {
    return <span className="pj-cx pj-cx-leitura">{mostrar(responsavelId ? { value: responsavelId, label: nome } : null)}</span>
  }
  return (
    <SeletorPessoa
      pessoas={pessoas}
      value={responsavelId}
      onChange={onChange}
      ariaLabel={`Responsável: ${nome || 'ninguém'}. Alterar`}
      variante="pj-celula"
      className="pj-cx pj-cx-editavel"
      renderValue={mostrar}
    />
  )
}

// ── prazo (vermelho com rótulo quando atrasado) ──
export function TextoPrazo({ prazo, atrasado }) {
  if (!prazo) return <span className="pj-cel-vazia">—</span>
  const [a, m, d] = prazo.split('-')
  return (
    <span className={`pj-prazo${atrasado ? ' pj-prazo-atrasado' : ''}`}>
      <span className="pj-prazo-data">
        <span className="pj-d-longa">{fmtData(prazo)}</span>
        <span className="pj-d-curta">{`${d}/${m}`}{a !== String(new Date().getFullYear()) ? `/${a.slice(2)}` : ''}</span>
      </span>
      {atrasado && <span className="pj-prazo-rotulo">Atrasado</span>}
    </span>
  )
}

export function CampoPrazo({ item, editavel, hoje, onChange, rotulo = 'Prazo', campo = 'prazo' }) {
  const valor = item[campo]
  const atrasado = campo === 'prazo' && itemAtrasado(item, hoje)
  const descricao = valor ? `${fmtData(valor)}${atrasado ? ', atrasado' : ''}` : 'sem data'
  if (!editavel) return <span className="pj-cx pj-cx-leitura"><TextoPrazo prazo={valor} atrasado={atrasado} /></span>
  return (
    <DatePicker
      value={valor || ''}
      onChange={(v) => v !== valor && onChange(v || null)}
      onClear={() => onChange(null)}
      min={campo === 'prazo' ? item.data_inicio || undefined : undefined}
      max={campo === 'data_inicio' ? item.prazo || undefined : undefined}
      className="pj-cx pj-cx-editavel"
      ariaLabel={`${rotulo}: ${descricao}. Alterar`}
      renderValue={(v) => <TextoPrazo prazo={v} atrasado={atrasado} />}
    />
  )
}

// ── círculo de concluir ──
export function CirculoConcluir({ item, editavel, onChange }) {
  const feito = item.status === 'concluido'
  return (
    <button
      type="button"
      className={`pj-circulo${feito ? ' pj-circulo-on' : ''}`}
      disabled={!editavel}
      onClick={() => onChange(alternarConcluido(item.status))}
      aria-label={`${feito ? 'Desmarcar' : 'Concluir'} “${item.nome}”`}
      aria-pressed={feito}
    >
      <span className="pj-circulo-marca" aria-hidden="true">{feito && <IconCheck />}</span>
    </button>
  )
}

// ── menu ⋯ ──
// itens: [{ rotulo, onClick, perigo? }]. Setas/Home/End navegam, Esc fecha.
export function MenuAcoes({ rotulo, itens }) {
  const [aberto, setAberto] = useState(false)
  const [pos, setPos] = useState(null)
  const botaoRef = useRef(null)
  const menuRef = useRef(null)
  const id = useId()

  function abrir() {
    const r = botaoRef.current.getBoundingClientRect()
    const altura = itens.length * 44 + 12
    const acima = window.innerHeight - r.bottom < altura + 8 && r.top > altura
    setPos({
      right: Math.max(8, window.innerWidth - r.right),
      ...(acima ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    })
    setAberto(true)
  }
  function fechar(focar = true) { setAberto(false); if (focar) botaoRef.current?.focus() }

  useLayoutEffect(() => { if (aberto) menuRef.current?.querySelector('[role="menuitem"]')?.focus() }, [aberto])
  useEffect(() => {
    if (!aberto) return
    const fora = (e) => { if (!menuRef.current?.contains(e.target) && !botaoRef.current?.contains(e.target)) fechar(false) }
    const rolar = (e) => { if (!menuRef.current?.contains(e.target)) fechar(false) }
    document.addEventListener('mousedown', fora)
    document.addEventListener('touchstart', fora)
    window.addEventListener('scroll', rolar, true)
    window.addEventListener('resize', rolar)
    return () => {
      document.removeEventListener('mousedown', fora)
      document.removeEventListener('touchstart', fora)
      window.removeEventListener('scroll', rolar, true)
      window.removeEventListener('resize', rolar)
    }
  }, [aberto])

  function tecla(e) {
    const opcoes = [...menuRef.current.querySelectorAll('[role="menuitem"]')]
    const i = opcoes.indexOf(document.activeElement)
    const ir = (j) => { e.preventDefault(); opcoes[(j + opcoes.length) % opcoes.length]?.focus() }
    if (e.key === 'ArrowDown') ir(i + 1)
    else if (e.key === 'ArrowUp') ir(i - 1)
    else if (e.key === 'Home') ir(0)
    else if (e.key === 'End') ir(opcoes.length - 1)
    else if (e.key === 'Escape') { e.preventDefault(); fechar() }
    else if (e.key === 'Tab') fechar(false)
    else return
    e.stopPropagation()
  }

  return (
    <>
      <button ref={botaoRef} type="button" className="pj-cx pj-mais" aria-label={rotulo}
        aria-haspopup="menu" aria-expanded={aberto} aria-controls={aberto ? id : undefined}
        onClick={() => (aberto ? fechar() : abrir())}>
        <IconMore />
      </button>
      {aberto && pos && createPortal(
        <div ref={menuRef} id={id} role="menu" aria-label={rotulo} className="pj-menu" style={pos} onKeyDown={tecla}>
          {itens.map(it => (
            <button key={it.rotulo} type="button" role="menuitem" tabIndex={-1}
              className={`pj-menu-item${it.perigo ? ' pj-menu-perigo' : ''}`}
              onClick={() => { fechar(!it.semFoco); it.onClick() }}>
              {it.rotulo}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  )
}

// ── confirmação de exclusão ──
export function ConfirmarExclusao({ item, itens, onConfirmar, onCancelar }) {
  const t = textosExcluir(item, itens)
  const [excluindo, setExcluindo] = useState(false)
  const cancelarRef = useRef(null)
  const id = useId()
  useEffect(() => { cancelarRef.current?.focus() }, [])
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape' && !excluindo) { e.stopPropagation(); onCancelar() } }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [excluindo, onCancelar])

  async function confirmar() {
    setExcluindo(true)
    const ok = await onConfirmar()
    if (!ok) setExcluindo(false)
  }

  return createPortal(
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !excluindo) onCancelar() }}>
      <div className="modal pj-confirmar-modal" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`}>
        <h2 className="modal-title" id={`${id}-t`}>{t.titulo}</h2>
        <p className="pj-confirmar-texto" id={`${id}-d`}>{t.aviso}</p>
        <div className="modal-actions">
          <button ref={cancelarRef} type="button" className="btn-cancel" onClick={onCancelar} disabled={excluindo}>Cancelar</button>
          <button type="button" className="btn-danger" onClick={confirmar} disabled={excluindo}>{excluindo ? 'Excluindo…' : t.botao}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ── a linha ──
//   item: linha de projeto_itens; profundidade: recuo visual (0…2)
//   horas: { estimadas, realizadas, editavel } (horasPorItem)
//   pi: permissoesItem(perm, item.nivel)
//   expansivel/expandido/onAlternar: seta à esquerda (null = sem seta)
//   grupo: linha de etapa (contagem e progresso); progresso: resumoItens
//   acoes: { atualizar(campos), excluir() → bool, mover(direcao), adicionarFilho() }
//   contexto: texto pequeno sob o nome ("Projeto › Etapa"), nas listas de
//     Controle e Alinhamento; contextoEstreito: só aparece no quadro estreito
//     (ex.: o responsável, quando a coluna dele some)
//   aviso: { texto, onDesfazer } — o item vai sair da lista em instantes
//     ("Concluído · Desfazer"); sumindo: fase final (some suavemente)
//   colunaData: 'prazo' (padrão) ou 'inicio' — na aba "Por data de início" a
//     coluna de data edita a data de início e mostra o prazo final ao lado, menor
export default function ItemLinha({
  item, href, profundidade = 0, horas, pi, hoje, pessoas, itens,
  expansivel = false, expandido = false, onAlternar,
  grupo = false, contagem, progresso, podeSubir = false, podeDescer = false, acoes,
  contexto, contextoEstreito, aviso, sumindo = false, colunaData = 'prazo',
}) {
  const [renomeando, setRenomeando] = useState(false)
  const [excluindo, setExcluindo] = useState(false)
  const nomeRef = useRef(null)
  const linhaRef = useRef(null)
  const rotulo = NIVEL_ROTULO[item.nivel] || 'Item'
  const filhoRotulo = NIVEL_ROTULO[item.nivel + 1]
  const feito = item.status === 'concluido'
  // só folha (tarefa/subtarefa sem itens dentro) é editável; com itens dentro
  // mostra a soma. Trabalhadas: quem edita o item. Estimadas: só o master.
  const editaTrab = pi.editarHoras && !!horas?.editavel
  const editaEst = pi.editarEstimadas && !!horas?.editavel

  const menu = [
    { rotulo: 'Abrir', onClick: () => nomeRef.current?.click(), semFoco: true },
    pi.renomear && { rotulo: 'Renomear', onClick: () => setRenomeando(true), semFoco: true },
    pi.criarFilho && acoes.adicionarFilho && { rotulo: `Adicionar ${filhoRotulo.toLowerCase()}`, onClick: acoes.adicionarFilho, semFoco: true },
    pi.reordenar && podeSubir && { rotulo: 'Mover para cima', onClick: () => acoes.mover(-1) },
    pi.reordenar && podeDescer && { rotulo: 'Mover para baixo', onClick: () => acoes.mover(1) },
    pi.excluir && { rotulo: 'Excluir', onClick: () => setExcluindo(true), perigo: true, semFoco: true },
  ].filter(Boolean)

  return (
    <div role="row" ref={linhaRef}
      className={`pj-tr pj-tr-n${item.nivel}${grupo ? ' pj-tr-grupo' : ''}${feito ? ' pj-tr-feito' : ''}${item.nivel === 3 && profundidade > 0 ? ' pj-tr-guia' : ''}${aviso ? ' pj-tr-saindo' : ''}${sumindo ? ' pj-tr-sumindo' : ''}`}
      style={{ '--pj-recuo': profundidade }}>
      <div role="cell" className="pj-td pj-td-nome">
        {/* círculo no início da linha, nome logo depois; a seta de expandir
            (só em quem tem itens dentro) fica no fim da célula. A barrinha
            marca o nível (etapa verde, tarefa azul, subtarefa cinza); o recuo
            e o peso do texto seguem diferenciando sem depender da cor. */}
        <span className="pj-nv-marca" aria-hidden="true" />
        <CirculoConcluir item={item} editavel={pi.editarCampos} onChange={(status) => acoes.atualizar({ status })} />
        {renomeando ? (
          <TextoEmLinha
            valorInicial={item.nome}
            ariaLabel={`Novo nome da ${rotulo.toLowerCase()}`}
            onFechar={({ foco }) => { setRenomeando(false); if (foco) requestAnimationFrame(() => nomeRef.current?.focus()) }}
            onSalvar={(nome) => acoes.atualizar({ nome })}
            className="pj-nome"
          />
        ) : (
          <Link ref={nomeRef} to={href} className={`pj-cx pj-nome${contexto ? ' pj-nome-ctx' : ''}`}
            title={contexto ? `${item.nome} — ${contexto}` : item.nome}>
            <span className="pj-nome-texto">{item.nome}</span>
            {contexto && (
              <span className="pj-ctx">
                <span className="pj-ctx-texto">{contexto}</span>
                {contextoEstreito && <span className="pj-ctx-estreito"> · {contextoEstreito}</span>}
              </span>
            )}
          </Link>
        )}
        {aviso && (
          <span className="pj-saida">
            <span className="pj-saida-texto">{aviso.texto}</span>
            <span className="pj-saida-ponto" aria-hidden="true">·</span>
            <button type="button" className="pj-saida-desfazer"
              aria-label={`Desfazer: “${item.nome}” ${aviso.texto.toLowerCase()}`}
              onClick={() => {
                aviso.onDesfazer()
                // o botão some junto com o aviso: o foco vai para o círculo da linha
                requestAnimationFrame(() => linhaRef.current?.querySelector('.pj-circulo')?.focus())
              }}>
              Desfazer
            </button>
          </span>
        )}
        {expansivel && (
          <button type="button" className="pj-seta" onClick={onAlternar} aria-expanded={expandido}
            aria-label={`${expandido ? 'Recolher' : 'Expandir'} “${item.nome}”`}>
            {expandido ? <IconChevronDown /> : <IconChevronRight />}
          </button>
        )}
        {grupo && (
          <span className="pj-grupo-meta">
            <span className="pj-grupo-contagem">{contagem}</span>
            {progresso?.total > 0 && (
              <span className="pj-grupo-prog">
                <span className="pj-grupo-barra" aria-hidden="true"><span style={{ width: `${progresso.pct}%` }} /></span>
                {progresso.pct}%<span className="pj-sr"> concluído</span>
              </span>
            )}
          </span>
        )}
      </div>
      <div role="cell" className="pj-td pj-td-resp">
        <CampoResponsavel responsavelId={item.responsavel_id} pessoas={pessoas} editavel={pi.editarCampos}
          onChange={(v) => v !== item.responsavel_id && acoes.atualizar({ responsavel_id: v })} />
      </div>
      <div role="cell" className="pj-td pj-td-status">
        <CampoStatus status={item.status} editavel={pi.editarCampos} onChange={(status) => acoes.atualizar({ status })} />
      </div>
      {colunaData === 'inicio' ? (
        <div role="cell" className="pj-td pj-td-prazo pj-td-inicio">
          <CampoPrazo item={item} editavel={pi.editarCampos} hoje={hoje} campo="data_inicio" rotulo="Início"
            onChange={(data_inicio) => acoes.atualizar({ data_inicio })} />
          <span className="pj-data-sec">
            {item.prazo ? (
              <>
                <span className="pj-d-longa">Prazo {fmtData(item.prazo)}</span>
                <span className="pj-d-curta">até {item.prazo.slice(8, 10)}/{item.prazo.slice(5, 7)}</span>
              </>
            ) : <span className="pj-d-longa">Sem prazo</span>}
          </span>
        </div>
      ) : (
        <div role="cell" className="pj-td pj-td-prazo">
          <CampoPrazo item={item} editavel={pi.editarCampos} hoje={hoje} onChange={(prazo) => acoes.atualizar({ prazo })} />
        </div>
      )}
      <div role="cell" className="pj-td pj-td-horas">
        <CampoHoras valor={horas?.realizadas} vazioVira={0} editavel={editaTrab} ariaLabel="Horas trabalhadas"
          onSalvar={(v) => acoes.atualizar({ horas_realizadas: v })} />
        <span className="pj-horas-sep" aria-hidden="true">/</span>
        <CampoHoras valor={editaEst ? item.horas_estimadas : (horas?.estimadas || null)}
          editavel={editaEst} ariaLabel="Horas estimadas" onSalvar={(v) => acoes.atualizar({ horas_estimadas: v })} />
      </div>
      <div role="cell" className="pj-td pj-td-acoes">
        <MenuAcoes rotulo={`Ações da ${rotulo.toLowerCase()} “${item.nome}”`} itens={menu} />
      </div>
      {excluindo && (
        <ConfirmarExclusao item={item} itens={itens}
          onCancelar={() => setExcluindo(false)}
          onConfirmar={async () => { const ok = await acoes.excluir(); if (ok) setExcluindo(false); return ok }} />
      )}
    </div>
  )
}
