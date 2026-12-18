// Cores de tag e status das listas de ações: usados pelo Prolu 30
// (components/listaAcoes/ListaAcoes.jsx e admin/AdminProlu30Tarefas.jsx) e pelo
// backup do Plano Prático (src/desativado/plano-pratico/), desativado na migration_075.
// O CONTEÚDO padrão (tags e ações) não fica aqui: vive no banco
// (prolu30_modelo_* na migration_075; plano_modelo_* na 049, do Plano Prático).

export const TAG_COLORS = ['#CBE921', '#FF6B2B', '#3a6ea5', '#8050a0', '#e05454', '#4CAF82', '#e5a020', '#5f5f58']

export const STATUS_ACAO = {
  pend: { label: 'Pendente', cls: 'pill-gray' },
  prog: { label: 'Em andamento', cls: 'pill-blue' },
  done: { label: 'Concluído', cls: 'pill-green' },
}
