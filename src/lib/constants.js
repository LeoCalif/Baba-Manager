export const PLAYER_POSITIONS = [
  { code: 'GOL', label: 'Goleiro', short: 'GOL' },
  { code: 'LD', label: 'Lateral Direito', short: 'LD' },
  { code: 'LE', label: 'Lateral Esquerdo', short: 'LE' },
  { code: 'ZG', label: 'Zagueiro', short: 'ZG' },
  { code: '1VOL', label: '1º Volante', short: '1º VOL' },
  { code: '2VOL', label: '2º Volante', short: '2º VOL' },
  { code: 'MC', label: 'Meia Central', short: 'MC' },
  { code: 'PE', label: 'Ponta Esquerda', short: 'PE' },
  { code: 'PD', label: 'Ponta Direita', short: 'PD' },
  { code: 'AC', label: 'Atacante / Centroavante', short: 'AC' },
]

const POSITION_MAP = Object.fromEntries(PLAYER_POSITIONS.map((item) => [item.code, item]))

export function getPositionLabel(code) {
  return POSITION_MAP[code]?.label ?? ''
}

export function getPositionShort(code) {
  return POSITION_MAP[code]?.short ?? code ?? ''
}

export function calculateAgeFromBirthDate(birthDate) {
  if (!birthDate) return null
  const [year, month, day] = String(birthDate).split('-').map(Number)
  if (!year || !month || !day) return null
  const today = new Date()
  let age = today.getFullYear() - year
  const monthDiff = today.getMonth() + 1 - month
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age -= 1
  }
  return age >= 0 ? age : null
}

export function shuffleArray(array) {
  const items = [...array]
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}
