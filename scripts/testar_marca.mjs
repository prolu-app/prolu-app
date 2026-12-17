// Testes da marca (logos oficiais em public/brand/), sem navegador e sem
// dependência nova:
//
//   node scripts/testar_marca.mjs
//
// Confere: os arquivos oficiais existem, são PNG e têm as dimensões
// esperadas; src/components/Logo.jsx aponta para eles com a proporção certa;
// nenhuma tela usa os logos antigos (PNG da raiz de public/, favicon.svg,
// marca "prolu" em texto); cada ponto usa a variante certa para o fundo; o
// index.html aponta para o favicon novo.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

let falhas = 0
let total = 0
function confere(nome, ok, detalhe) {
  total++
  if (ok) return
  falhas++
  console.log(`FALHOU  ${nome}${detalhe !== undefined ? `\n        ${JSON.stringify(detalhe).slice(0, 400)}` : ''}`)
}
const ler = (arq) => fs.readFileSync(path.join(raiz, arq), 'utf8')
const semComentarios = (arq) => ler(arq)
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')

// PNG: assinatura e largura x altura do IHDR
function png(arq) {
  const p = path.join(raiz, arq)
  if (!fs.existsSync(p)) return null
  const b = fs.readFileSync(p)
  const ehPng = b.length > 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  return { bytes: b.length, ehPng, largura: ehPng ? b.readUInt32BE(16) : 0, altura: ehPng ? b.readUInt32BE(20) : 0 }
}

// ── arquivos oficiais ──
const OFICIAIS = {
  'public/brand/prolu-app-logo.png': [570, 401],
  'public/brand/prolu-app-logo-neg.png': [570, 401],
  'public/brand/prolu-app-icon.png': [200, 200],
  'public/brand/favicon-32.png': [32, 32],
  'public/brand/apple-touch-icon.png': [180, 180],
}
for (const [arq, [l, a]] of Object.entries(OFICIAIS)) {
  const i = png(arq)
  confere(`${arq}: existe e não está vazio`, !!i && i.bytes > 100, i)
  confere(`${arq}: é PNG ${l}x${a}`, !!i && i.ehPng && i.largura === l && i.altura === a, i)
}

// ── componente ──
const logo = ler('src/components/Logo.jsx')
for (const [variante, arq, l, a] of [
  ['positivo', '/brand/prolu-app-logo.png', 570, 401],
  ['negativo', '/brand/prolu-app-logo-neg.png', 570, 401],
  ['icone', '/brand/prolu-app-icon.png', 200, 200],
]) {
  confere(`Logo: ${variante} → ${arq} (${l} x ${a})`, logo.includes(`${variante}: { src: '${arq}', largura: ${l}, altura: ${a} }`))
}
confere('Logo: alt "Prolu App" (vazio só se decorativo)', logo.includes(`alt={decorativo ? '' : 'Prolu App'}`))
confere('Logo: largura e altura no <img>', logo.includes('width={largura}') && logo.includes('height={altura}'))
confere('index.css: prolu-logo sem especificidade', ler('src/index.css').includes(':where(img.prolu-logo) { display: block; }'))

// ── nenhum uso dos logos antigos ──
function arquivosDe(dir) {
  const saida = []
  for (const e of fs.readdirSync(path.join(raiz, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) saida.push(...arquivosDe(rel))
    else if (/\.(jsx?|css|html)$/.test(e.name)) saida.push(rel)
  }
  return saida
}
const fontes = [...arquivosDe('src'), 'index.html']
const ANTIGOS = [/prolu_app_logo_pos\.png/, /prolu_app_logo_neg\.png/, /prolu_app_icon_logo\.png/, /favicon\.svg/, /className="logo-mark"/, /className="logo-sub"/]
const usos = []
for (const f of fontes) {
  const texto = f.endsWith('.css') ? '' : semComentarios(f)
  for (const re of ANTIGOS) if (re.test(texto)) usos.push(`${f}: ${re.source}`)
}
confere('nenhuma tela usa logo antigo', usos.length === 0, usos)
const imgsMarca = fontes.filter(f => !f.endsWith('.css') && f !== 'src/components/Logo.jsx')
  .filter(f => /src=["'{`]*\/brand\//.test(semComentarios(f)))
confere('só o Logo.jsx aponta para public/brand (fora o index.html)', imgsMarca.every(f => f === 'index.html'), imgsMarca)

// ── variante certa para o fundo ──
const usa = (arq, trecho) => semComentarios(arq).includes(trecho)
confere('carregamento (fundo creme) → positivo', usa('src/App.jsx', '<Logo variante="positivo" altura={72}'))
confere('menu aberto (topo escuro) → negativo, nos dois menus', (semComentarios('src/components/AppLayout.jsx').match(/<Logo variante="negativo" altura=\{44\} className="sidebar-logo" \/>/g) || []).length === 2)
confere('menu recolhido → ícone', usa('src/components/AppLayout.jsx', '<Logo variante="icone" altura={32} className="sidebar-icon-logo" />'))
confere('cabeçalho do celular (creme) → positivo', usa('src/components/AppLayout.jsx', '<Logo variante="positivo" altura={28} className="mobile-logo" />'))
for (const f of ['src/screens/Login.jsx', 'src/screens/RecuperarSenha.jsx', 'src/screens/RedefinirSenha.jsx', 'src/screens/AceitarConvite.jsx', 'src/screens/ContaSuspensa.jsx']) {
  confere(`${f} (cartão branco) → positivo`, usa(f, '<Logo variante="positivo" altura={64} />'))
}
confere('/termos e /privacidade (creme) → positivo', usa('src/screens/Legal.jsx', '<Logo variante="positivo" altura={48} />'))
const onb = semComentarios('src/screens/Onboarding.jsx')
confere('/cadastro painel escuro → negativo', /<section className="cad-painel"[^>]*>\s*<MarcaCadastro variante="negativo" \/>/.test(onb))
confere('"Quase lá" e perfil (cartão branco) → positivo', (onb.match(/<MarcaCadastro \/>/g) || []).length === 2 && onb.includes("function MarcaCadastro({ variante = 'positivo' })"))
for (const f of ['src/components/minhapagina/PaginaView.jsx', 'src/components/minhapagina/render/PaginaRender.jsx']) {
  confere(`selo "Feito com Prolu" (${path.basename(f)}) → ícone 20 px, decorativo`, usa(f, '<Logo variante="icone" altura={20} decorativo />') && usa(f, 'Feito com Prolu'))
}
confere('selo: mesmo CSS (20 x 20, área de toque de 44 px)',
  /\.mp-selo img \{ width: 20px; height: 20px;/.test(ler('src/components/minhapagina/PaginaView.css')) && /\.pg-selo img \{ width: 20px; height: 20px;/.test(ler('src/components/minhapagina/render/PaginaRender.css'))
  && /min-height: 44px/.test(ler('src/components/minhapagina/PaginaView.css')) && /min-height: 44px/.test(ler('src/components/minhapagina/render/PaginaRender.css')))

// ── index.html ──
const html = ler('index.html')
confere('index.html: favicon 32x32 novo', html.includes('<link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png" />'))
confere('index.html: apple-touch-icon 180x180', html.includes('<link rel="apple-touch-icon" sizes="180x180" href="/brand/apple-touch-icon.png" />'))
confere('index.html: nenhum ícone antigo', !/prolu_app_icon_logo|favicon\.svg/.test(html))

// ── endereço reservado (pasta public/brand) ──
const slug = await import(new URL('../src/utils/slug.js', import.meta.url).href)
confere('slug: "brand" reservado', slug.slugReservado('brand'))

if (falhas) {
  console.log(`\n${falhas} de ${total} testes FALHARAM`)
  process.exit(1)
}
console.log(`OK — ${total} testes passaram`)
