# Plano Prático (desativado)

Desativado para todos os escritórios desde a migration_075, que criou o
Prolu 30. Esta pasta guarda a tela e o modelo do admin como cópia de
segurança. Nada aqui é importado pelo app: não há rota, item de menu nem
build destes arquivos.

- `PlanoPratico.jsx` / `.css`: era a tela `/plano-pratico` (hoje a rota
  redireciona para `/prolu-30`).
- `AdminPlanoPraticoPadrao.jsx` / `.css`: era Admin → "Plano Prático padrão"
  (`/admin/plano-pratico-padrao`, hoje redireciona para Admin → "Tarefas do
  Prolu 30").
- `src/utils/planoPratico.js` (cores das tags e status) continua em uso pelo
  Prolu 30.

No banco, nada foi apagado ou alterado: `plano_tags`, `plano_acoes`,
`plano_modelo_*`, as policies (021, 045), `copiar_plano_modelo` e o gatilho
`empresas_copia_plano_modelo` continuam como estavam. O gatilho segue
copiando o modelo antigo para escritórios novos, só que ninguém vê.
