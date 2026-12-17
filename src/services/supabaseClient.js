import { createClient } from '@supabase/supabase-js'

// Hash e query do endereço ANTES de o cliente do Supabase processá-los: com
// detectSessionInUrl ele lê o token do e-mail (confirmação, convite,
// recuperação de senha) e apaga o hash. O App precisa saber o que veio
// (type=recovery, error=otp_expired…) mesmo depois disso: utils/rotasAuth.js
// lerRetornoAuth. Fica só em memória; nada é gravado nem enviado.
export const URL_INICIAL = typeof window !== 'undefined'
  ? { pathname: window.location.pathname, search: window.location.search, hash: window.location.hash }
  : { pathname: '/', search: '', hash: '' }

// As variáveis vêm do .env (ver .env.example).
// IMPORTANTE: usar a Legacy anon key (começa com "eyJ"), não a Publishable key nova.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  // Aviso claro em desenvolvimento se faltar configuração.
  console.warn(
    '[Prolu App] Supabase não configurado. Preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no .env'
  )
}

export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})

// Flag útil para telas decidirem entre dados reais e dados de demonstração.
export const supabaseReady = Boolean(supabaseUrl && supabaseAnonKey)

// O Supabase devolve no máximo 1000 linhas por requisição (max_rows do
// PostgREST) e corta o resto em silêncio. Pagina até trazer tudo.
// `buildQuery` precisa ter ordenação estável (ex: .order('id')).
export async function fetchAllRows(buildQuery, pageSize = 1000) {
  const all = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1)
    if (error) return { data: null, error }
    all.push(...(data || []))
    if (!data || data.length < pageSize) return { data: all, error: null }
  }
}
