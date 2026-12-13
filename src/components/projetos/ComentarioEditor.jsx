import { useCallback, useEffect, useRef, useState } from 'react'
import { useEditor, useEditorState, EditorContent, Extension } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Select from '../Select.jsx'
import { sanitizarAnotacao, urlDigitada, urlSegura } from '../../utils/anotacoes.js'
import { comentarioParaGravar } from '../../utils/atividades.js'
import './Anotacoes.css'

// Editor de comentário da Atividade (carregado sob demanda: o TipTap só baixa
// quando alguém abre a caixa de comentário). Era o editor das anotações; agora
// envia quando a pessoa pede ("Comentar"/"Salvar" ou Ctrl+Enter), sem salvar
// sozinho.
//
// TipTap 3: esquema fechado — o que não está nas extensões some ao colar
// (imagem, tabela, script, estilo). Grava JSON (getJSON), nunca HTML; limpa
// com comentarioParaGravar (mesma limpeza e limite das anotações) antes.
// Envio que falha NÃO apaga nada: o texto fica, com o aviso.

// "Pequeno" = parágrafo com tamanho 'pequeno' (classe, nunca style inline)
const TamanhoParagrafo = Extension.create({
  name: 'tamanhoParagrafo',
  addGlobalAttributes() {
    return [{
      types: ['paragraph'],
      attributes: {
        tamanho: {
          default: null,
          parseHTML: (el) => (el.classList?.contains('pj-nt-pequeno') ? 'pequeno' : null),
          renderHTML: (a) => (a.tamanho === 'pequeno' ? { class: 'pj-nt-pequeno' } : {}),
        },
      },
    }]
  },
})

const TAMANHOS = [
  { value: 'normal', label: 'Texto normal' },
  { value: 'grande', label: 'Título' },
  { value: 'pequeno', label: 'Texto pequeno' },
]

// onEnviar(valor) → Promise<boolean>; valor = JSON limpo (nunca vazio)
// limparAoEnviar: caixa de novo comentário (esvazia depois de enviar)
export default function ComentarioEditor({
  inicial = null, onEnviar, onCancelar, rotuloEnviar = 'Comentar', rotulo = 'Comentário',
  focar = false, limparAoEnviar = false,
}) {
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [linkAberto, setLinkAberto] = useState(false)
  const enviandoRef = useRef(false)
  const editorRef = useRef(null)
  const onEnviarRef = useRef(onEnviar)
  onEnviarRef.current = onEnviar
  const onCancelarRef = useRef(onCancelar)
  onCancelarRef.current = onCancelar

  const enviar = useCallback(async () => {
    const editor = editorRef.current
    if (!editor || editor.isDestroyed || enviandoRef.current) return
    const { valor, erro: e } = comentarioParaGravar(editor.getJSON())
    if (e) { setErro(e); editor.commands.focus(); return }
    enviandoRef.current = true
    setEnviando(true)
    setErro('')
    let ok = false
    try { ok = await onEnviarRef.current(valor) } catch { ok = false }
    enviandoRef.current = false
    if (editor.isDestroyed) return            // a caixa fechou depois do envio
    setEnviando(false)
    if (!ok) {
      setErro('Não foi possível enviar. O texto continua aqui; confira a conexão e tente de novo.')
      return
    }
    if (limparAoEnviar) editor.commands.clearContent(true)
  }, [limparAoEnviar])
  const enviarRef = useRef(enviar)
  enviarRef.current = enviar

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false,
        heading: { levels: [2] },
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          defaultProtocol: 'https',
          isAllowedUri: (url) => !!urlSegura(url),
          shouldAutoLink: (url) => !!urlDigitada(url),
          HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' },
        },
      }),
      TamanhoParagrafo,
    ],
    content: sanitizarAnotacao(inicial) || '',
    autofocus: focar ? 'end' : false,
    editorProps: {
      attributes: { class: 'pj-nt pj-nt-editor', 'aria-label': rotulo, 'aria-multiline': 'true', role: 'textbox' },
      handleKeyDown: (_v, ev) => {
        if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); enviarRef.current(); return true }
        if (ev.key === 'Escape' && onCancelarRef.current) { ev.preventDefault(); onCancelarRef.current(); return true }
        return false
      },
      // sem arquivos/imagens nesta versão: soltar ou colar arquivo não faz nada
      handleDrop: (_v, ev) => !!ev.dataTransfer?.files?.length,
      handlePaste: (_v, ev) => !!ev.clipboardData?.files?.length,
    },
    onUpdate: () => setErro(e => (e ? '' : e)),
  })
  editorRef.current = editor

  // fechar a aba com texto não enviado pergunta antes
  const [temTexto, setTemTexto] = useState(false)
  useEffect(() => {
    if (!editor) return
    const ver = () => setTemTexto(!editor.isEmpty)
    editor.on('update', ver)
    return () => editor.off('update', ver)
  }, [editor])
  useEffect(() => {
    if (!temTexto) return
    const aviso = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', aviso)
    return () => window.removeEventListener('beforeunload', aviso)
  }, [temTexto])

  const ativo = useEditorState({
    editor,
    selector: ({ editor: ed }) => (ed ? {
      bold: ed.isActive('bold'),
      italic: ed.isActive('italic'),
      underline: ed.isActive('underline'),
      bullet: ed.isActive('bulletList'),
      ordered: ed.isActive('orderedList'),
      link: ed.isActive('link'),
      tamanho: ed.isActive('heading') ? 'grande' : ed.isActive('paragraph', { tamanho: 'pequeno' }) ? 'pequeno' : 'normal',
    } : null),
  })

  if (!editor || !ativo) return <p className="pj-nt-carregando">Carregando editor…</p>

  function mudarTamanho(t) {
    const c = editor.chain().focus()
    if (t === 'grande') c.setHeading({ level: 2 }).run()
    else c.setParagraph().updateAttributes('paragraph', { tamanho: t === 'pequeno' ? 'pequeno' : null }).run()
  }

  const botoes = [
    { chave: 'bold', rotulo: 'Negrito', atalho: 'Ctrl+B', conteudo: <strong>B</strong>, acao: () => editor.chain().focus().toggleBold().run() },
    { chave: 'italic', rotulo: 'Itálico', atalho: 'Ctrl+I', conteudo: <em>I</em>, acao: () => editor.chain().focus().toggleItalic().run() },
    { chave: 'underline', rotulo: 'Sublinhado', atalho: 'Ctrl+U', conteudo: <u>S</u>, acao: () => editor.chain().focus().toggleUnderline().run() },
    { chave: 'bullet', rotulo: 'Lista com marcadores', conteudo: <IconeLista />, acao: () => editor.chain().focus().toggleBulletList().run() },
    { chave: 'ordered', rotulo: 'Lista numerada', conteudo: <IconeNumerada />, acao: () => editor.chain().focus().toggleOrderedList().run() },
    { chave: 'link', rotulo: 'Link', conteudo: <IconeLink />, acao: () => setLinkAberto(a => !a) },
  ]

  return (
    <div className="pj-nt-quadro">
      {/* barra + link + texto: um bloco só, arredondado, com anel suave no foco */}
      <div className="pj-nt-caixa">
        <div className="pj-nt-barra" role="toolbar" aria-label="Formatação do comentário">
          <Select value={ativo.tamanho} onChange={mudarTamanho} options={TAMANHOS} ariaLabel="Tamanho do texto"
            variante="pj-barra" className="pj-nt-tamanho" />
          {botoes.map(b => (
            <button key={b.chave} type="button" className={`pj-nt-btn${ativo[b.chave] ? ' pj-nt-btn-on' : ''}`}
              aria-pressed={ativo[b.chave]} aria-label={b.rotulo} title={b.atalho ? `${b.rotulo} (${b.atalho})` : b.rotulo}
              aria-expanded={b.chave === 'link' ? linkAberto : undefined}
              onMouseDown={(e) => e.preventDefault()} onClick={b.acao}>
              {b.conteudo}
            </button>
          ))}
          <button type="button" className="pj-nt-btn pj-nt-btn-texto" title="Limpar formatação"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().updateAttributes('paragraph', { tamanho: null }).run()}>
            Limpar
          </button>
        </div>

        {linkAberto && <CampoLink editor={editor} onFechar={() => { setLinkAberto(false); editor.commands.focus() }} />}

        <EditorContent editor={editor} />
      </div>

      {erro && <p className="pj-nt-erro" role="alert">{erro}</p>}
      <div className="pj-nt-rodape">
        <span className="pj-nt-dica">Ctrl+Enter envia</span>
        {onCancelar && (
          <button type="button" className="pj-nt-concluir" onClick={onCancelar} disabled={enviando}>Cancelar</button>
        )}
        <button type="button" className="btn-confirm pj-nt-enviar" onClick={enviar} disabled={enviando}>
          {enviando ? 'Enviando…' : rotuloEnviar}
        </button>
      </div>
    </div>
  )
}

// Campo do link logo abaixo da barra (sem window.prompt): Enter aplica, Esc
// fecha. Só http/https; sem protocolo, vira https://.
function CampoLink({ editor, onFechar }) {
  const atual = editor.getAttributes('link').href || ''
  const [texto, setTexto] = useState(atual)
  const [invalido, setInvalido] = useState(false)
  const ref = useRef(null)
  useEffect(() => { ref.current?.focus(); ref.current?.select() }, [])

  function aplicar() {
    if (!texto.trim()) { remover(); return }
    const href = urlDigitada(texto)
    if (!href) { setInvalido(true); ref.current?.focus(); return }
    const { empty } = editor.state.selection
    if (empty && !editor.isActive('link')) {
      editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    }
    onFechar()
  }
  function remover() { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onFechar() }

  return (
    <div className="pj-nt-link">
      <label className="pj-sr" htmlFor="pj-nt-link-input">Endereço do link</label>
      <input
        id="pj-nt-link-input"
        ref={ref}
        className={`modal-input pj-nt-link-input${invalido ? ' pj-nt-link-invalido' : ''}`}
        value={texto}
        inputMode="url"
        placeholder="https://exemplo.com"
        aria-invalid={invalido || undefined}
        aria-describedby={invalido ? 'pj-nt-link-erro' : undefined}
        onChange={(e) => { setTexto(e.target.value); setInvalido(false) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); aplicar() }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onFechar() }
        }}
      />
      <button type="button" className="btn-confirm pj-nt-link-btn" onClick={aplicar}>Aplicar</button>
      {atual && <button type="button" className="btn-cancel pj-nt-link-btn" onClick={remover}>Remover</button>}
      <button type="button" className="btn-cancel pj-nt-link-btn" onClick={onFechar}>Cancelar</button>
      {invalido && <p id="pj-nt-link-erro" className="pj-nt-link-msg">Use um endereço de site (http:// ou https://).</p>}
    </div>
  )
}

const IconeLista = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1.2" /><circle cx="4.5" cy="12" r="1.2" /><circle cx="4.5" cy="18" r="1.2" /></svg>
)
const IconeNumerada = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1V9M3.5 14.5c.4-.9 2.5-1 2.5.4 0 1-2.5 2.1-2.5 3.1H6" /></svg>
)
const IconeLink = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1" /><path d="M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" /></svg>
)
