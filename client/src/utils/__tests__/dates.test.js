// Tests unitaires des utilitaires de dates. Convention : AAA (Arrange / Act / Assert).
import { vi } from 'vitest'
import { dateInDays, formatDate } from '../dates'

describe('dateInDays', () => {
  afterEach(() => { vi.useRealTimers() })

  test('renvoie la date locale du jour à +0 et à +30 jours, au format AAAA-MM-JJ', () => {
    // Arrange : horloge figée au 2 décembre 2026
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 2, 10, 0))

    // Act
    const today = dateInDays(0)
    const inThirtyDays = dateInDays(30)

    // Assert
    expect(today).toBe('2026-12-02')
    expect(inThirtyDays).toBe('2027-01-01')
  })

  test('utilise le jour LOCAL, même tard le soir (pas de décalage de fuseau)', () => {
    // Arrange : 23h59 le 2 décembre
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 2, 23, 59))

    // Act
    const today = dateInDays(0)

    // Assert
    expect(today).toBe('2026-12-02')
  })

  test('gère le 29 février d’une année bissextile', () => {
    // Arrange
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2028, 1, 1, 12, 0))   // 1er février 2028

    // Act
    const result = dateInDays(28)

    // Assert
    expect(result).toBe('2028-02-29')
  })
})

describe('formatDate', () => {
  test('convertit AAAA-MM-JJ en JJ/MM/AAAA', () => {
    // Arrange
    const input = '2026-12-10'

    // Act
    const result = formatDate(input)

    // Assert
    expect(result).toBe('10/12/2026')
  })

  test('renvoie une chaîne vide quand il n’y a pas de date', () => {
    // Arrange
    const empty = [null, undefined, '']

    // Act
    const results = empty.map(formatDate)

    // Assert
    expect(results).toEqual(['', '', ''])
  })
})
