// Estado visual da tela /boas-vindas: destaque do próximo passo e celebração.
// Regras puras, sem React, para a tela e os testes usarem as mesmas.
import { BONUS_CHAVES } from './bonus.js'

// Cartão em destaque ("Comece por aqui"): o primeiro bônus ainda não
// ativado, na ordem fixa. Só um por vez; null quando os 3 estão ativos ou
// quando quem vê não pode ativar (só o master tem o botão).
export function cartaoEmDestaque({ ativos, podeAtivar }) {
  if (!podeAtivar || !Array.isArray(ativos)) return null
  return BONUS_CHAVES.find((k) => !ativos.includes(k)) || null
}

// Celebração: só na passagem para 3 de 3 durante a visita (anterior
// conhecido e menor que o total). Abrir a tela com tudo ativo não celebra.
export function celebrarTransicao(anterior, atual, total = BONUS_CHAVES.length) {
  return typeof anterior === 'number' && anterior < total && atual === total
}

// Partículas da celebração: posições fixas (sem aleatório, render estável),
// distribuídas em volta do contador.
export const PARTICULAS = Array.from({ length: 12 }, (_, i) => {
  const ang = (i / 12) * Math.PI * 2
  const raio = i % 2 ? 78 : 58
  return { dx: Math.round(Math.cos(ang) * raio), dy: Math.round(Math.sin(ang) * raio), atraso: (i % 3) * 40 }
})
