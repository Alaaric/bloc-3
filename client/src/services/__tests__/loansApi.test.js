// Tests unitaires du client d'API des emprunts : fetch est simulé, aucun serveur.
// Convention : AAA (Arrange / Act / Assert). « Act & Assert » fusionnés quand on attend une erreur.
import { vi } from 'vitest'
import {
  ApiError, isUnauthorized, listMyLoans, borrowBook, returnLoan, notifyLoansChanged, onLoansChanged
} from '../loansApi'
import { mockFetch, reply } from '../../test/mockFetch'

describe('listMyLoans', () => {
  test('appelle GET /api/loans/me avec les cookies et renvoie la liste', async () => {
    // Arrange
    const loans = [{ id_emprunt: 1 }]
    const fetchMock = mockFetch({ 'GET /api/loans/me': reply(200, loans) })

    // Act
    const result = await listMyLoans()

    // Assert
    expect(result).toEqual(loans)
    expect(fetchMock).toHaveBeenCalledWith('/api/loans/me', { credentials: 'include' })
  })

  test('401 et 403 → ApiError « non autorisé »', async () => {
    // Arrange
    mockFetch({ 'GET /api/loans/me': [reply(401, {}), reply(403, {})] })

    // Act
    const first = await listMyLoans().catch(err => err)
    const second = await listMyLoans().catch(err => err)

    // Assert
    expect(first).toBeInstanceOf(ApiError)
    expect(first.status).toBe(401)
    expect(isUnauthorized(first)).toBe(true)
    expect(isUnauthorized(second)).toBe(true)
  })

  test('500 → ApiError « Erreur serveur », pas considérée comme non autorisé', async () => {
    // Arrange
    mockFetch({ 'GET /api/loans/me': reply(500, {}) })

    // Act
    const error = await listMyLoans().catch(err => err)

    // Assert
    expect(error).toBeInstanceOf(ApiError)
    expect(error.message).toBe('Erreur serveur')
    expect(isUnauthorized(error)).toBe(false)
  })

  test('panne réseau → l’erreur d’origine est relancée (ce n’est pas une ApiError)', async () => {
    // Arrange
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    // Act
    const error = await listMyLoans().catch(err => err)

    // Assert
    expect(error).toBeInstanceOf(TypeError)
    expect(isUnauthorized(error)).toBe(false)
  })
})

describe('borrowBook', () => {
  test('envoie POST /api/loans avec id_livre et date_retour_prevue en JSON', async () => {
    // Arrange
    const fetchMock = mockFetch({ 'POST /api/loans': reply(201, { id_emprunt: 5 }) })

    // Act
    const result = await borrowBook({ bookId: 10, returnDate: '2026-12-20' })

    // Assert
    expect(result).toEqual({ id_emprunt: 5 })
    expect(fetchMock).toHaveBeenCalledWith('/api/loans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id_livre: 10, date_retour_prevue: '2026-12-20' })
    })
  })

  test('refus de l’API → ApiError avec le message du serveur et le statut', async () => {
    // Arrange
    mockFetch({ 'POST /api/loans': reply(409, { message: "Ce livre n'est pas disponible" }) })

    // Act & Assert
    await expect(borrowBook({ bookId: 10, returnDate: '2026-12-20' })).rejects.toMatchObject({
      name: 'ApiError', status: 409, message: "Ce livre n'est pas disponible"
    })
  })

  test('refus sans message exploitable → message par défaut', async () => {
    // Arrange : réponse d'erreur dont le corps n'est pas du JSON
    const badBody = { ok: false, status: 500, json: async () => { throw new SyntaxError('pas du JSON') } }
    mockFetch({ 'POST /api/loans': badBody })

    // Act & Assert
    await expect(borrowBook({ bookId: 10, returnDate: '2026-12-20' })).rejects.toThrow("L'emprunt a échoué.")
  })
})

describe('returnLoan', () => {
  test('envoie PUT /api/loans/:id/return avec les cookies', async () => {
    // Arrange
    const fetchMock = mockFetch({ 'PUT /api/loans/7/return': reply(200, {}) })

    // Act
    await returnLoan(7)

    // Assert
    expect(fetchMock).toHaveBeenCalledWith('/api/loans/7/return', { method: 'PUT', credentials: 'include' })
  })

  test('refus de l’API → ApiError avec le message du serveur', async () => {
    // Arrange
    mockFetch({ 'PUT /api/loans/7/return': reply(403, { message: 'Cet emprunt ne vous appartient pas' }) })

    // Act & Assert
    await expect(returnLoan(7)).rejects.toMatchObject({ status: 403, message: 'Cet emprunt ne vous appartient pas' })
  })

  test('refus sans message → message par défaut', async () => {
    // Arrange
    mockFetch({ 'PUT /api/loans/7/return': reply(500, {}) })

    // Act & Assert
    await expect(returnLoan(7)).rejects.toThrow('Le retour a échoué.')
  })
})

describe('événement « loans-changed »', () => {
  test('notifyLoansChanged prévient les abonnés ; la fonction renvoyée les désabonne', () => {
    // Arrange
    const handler = vi.fn()
    const unsubscribe = onLoansChanged(handler)

    // Act
    notifyLoansChanged()
    unsubscribe()
    notifyLoansChanged()

    // Assert
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
