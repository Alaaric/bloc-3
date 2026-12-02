// Tests des hooks des emprunts : le service réseau (loansApi) est simulé, on teste uniquement la logique.
// Convention : AAA (Arrange / Act / Assert).
import { renderHook, waitFor, act } from '@testing-library/react'
import { vi } from 'vitest'
import { ApiError, listMyLoans, borrowBook, returnLoan, notifyLoansChanged } from '../../services/loansApi'
import { useMyLoans } from '../useMyLoans'
import { useBorrowBook } from '../useBorrowBook'
import { useLateLoansCount } from '../useLateLoansCount'

// On remplace uniquement les appels réseau ; ApiError, isUnauthorized et onLoansChanged restent les vrais
vi.mock('../../services/loansApi', async (importOriginal) => ({
  ...(await importOriginal()),
  listMyLoans: vi.fn(),
  borrowBook: vi.fn(),
  returnLoan: vi.fn(),
  notifyLoansChanged: vi.fn()
}))

const loan = { id_emprunt: 1, titre: 'Dune', en_retard: false }

describe('useMyLoans', () => {
  test('charge la liste des emprunts au montage', async () => {
    // Arrange
    listMyLoans.mockResolvedValue([loan])

    // Act
    const { result } = renderHook(() => useMyLoans())

    // Assert
    expect(result.current.loans).toBeNull()   // chargement
    await waitFor(() => expect(result.current.loans).toEqual([loan]))
  })

  test('401 → notLogged', async () => {
    // Arrange
    listMyLoans.mockRejectedValue(new ApiError('Non connecté', 401))

    // Act
    const { result } = renderHook(() => useMyLoans())

    // Assert
    await waitFor(() => expect(result.current.notLogged).toBe(true))
  })

  test('autre erreur → message d’erreur, pas de notLogged', async () => {
    // Arrange
    listMyLoans.mockRejectedValue(new ApiError('Erreur serveur', 500))

    // Act
    const { result } = renderHook(() => useMyLoans())

    // Assert
    await waitFor(() => expect(result.current.error).toBe('Impossible de charger vos emprunts.'))
    expect(result.current.notLogged).toBe(false)
  })

  test('giveBack : confirme, recharge la liste et prévient le menu', async () => {
    // Arrange
    listMyLoans.mockResolvedValueOnce([loan]).mockResolvedValueOnce([])
    returnLoan.mockResolvedValue(undefined)
    const { result } = renderHook(() => useMyLoans())
    await waitFor(() => expect(result.current.loans).toEqual([loan]))

    // Act
    await act(() => result.current.giveBack(loan))

    // Assert
    expect(returnLoan).toHaveBeenCalledWith(1)
    expect(result.current.info).toBe('« Dune » a bien été rendu. Merci !')
    expect(result.current.loans).toEqual([])
    expect(result.current.returningId).toBeNull()
    expect(notifyLoansChanged).toHaveBeenCalledTimes(1)
  })

  test('giveBack refusé par l’API : affiche son message, recharge quand même la liste', async () => {
    // Arrange
    listMyLoans.mockResolvedValue([loan])
    returnLoan.mockRejectedValue(new ApiError('Ce livre a déjà été rendu', 409))
    const { result } = renderHook(() => useMyLoans())
    await waitFor(() => expect(result.current.loans).toEqual([loan]))

    // Act
    await act(() => result.current.giveBack(loan))

    // Assert
    expect(result.current.error).toBe('Ce livre a déjà été rendu')
    expect(result.current.info).toBe('')
    expect(listMyLoans).toHaveBeenCalledTimes(2)
    expect(notifyLoansChanged).toHaveBeenCalledTimes(1)
  })

  test('giveBack avec serveur injoignable : message dédié, pas de rechargement ni de notification', async () => {
    // Arrange
    listMyLoans.mockResolvedValue([loan])
    returnLoan.mockRejectedValue(new TypeError('Failed to fetch'))
    const { result } = renderHook(() => useMyLoans())
    await waitFor(() => expect(result.current.loans).toEqual([loan]))

    // Act
    await act(() => result.current.giveBack(loan))

    // Assert
    expect(result.current.error).toBe('Le retour a échoué (serveur injoignable).')
    expect(result.current.returningId).toBeNull()
    expect(listMyLoans).toHaveBeenCalledTimes(1)
    expect(notifyLoansChanged).not.toHaveBeenCalled()
  })
})

describe('useBorrowBook', () => {
  test('succès : renvoie true, pas d’erreur', async () => {
    // Arrange
    borrowBook.mockResolvedValue({ id_emprunt: 1 })
    const { result } = renderHook(() => useBorrowBook())

    // Act
    let ok
    await act(async () => { ok = await result.current.borrow(10, '2026-12-20') })

    // Assert
    expect(ok).toBe(true)
    expect(borrowBook).toHaveBeenCalledWith({ bookId: 10, returnDate: '2026-12-20' })
    expect(result.current.error).toBe('')
    expect(result.current.borrowing).toBe(false)
  })

  test('refus de l’API : renvoie false et expose le message du serveur', async () => {
    // Arrange
    borrowBook.mockRejectedValue(new ApiError("Ce livre n'est pas disponible", 409))
    const { result } = renderHook(() => useBorrowBook())

    // Act
    let ok
    await act(async () => { ok = await result.current.borrow(10, '2026-12-20') })

    // Assert
    expect(ok).toBe(false)
    expect(result.current.error).toBe("Ce livre n'est pas disponible")
  })

  test('serveur injoignable : message générique', async () => {
    // Arrange
    borrowBook.mockRejectedValue(new TypeError('Failed to fetch'))
    const { result } = renderHook(() => useBorrowBook())

    // Act
    await act(async () => { await result.current.borrow(10, '2026-12-20') })

    // Assert
    expect(result.current.error).toBe("L'emprunt a échoué (serveur injoignable).")
  })

  test('borrowing vaut true pendant l’appel puis revient à false', async () => {
    // Arrange
    let release
    borrowBook.mockReturnValue(new Promise(resolve => { release = resolve }))
    const { result } = renderHook(() => useBorrowBook())

    // Act
    let pending
    act(() => { pending = result.current.borrow(10, '2026-12-20') })

    // Assert
    await waitFor(() => expect(result.current.borrowing).toBe(true))
    await act(async () => { release({}); await pending })
    expect(result.current.borrowing).toBe(false)
  })
})

describe('useLateLoansCount', () => {
  test('compte uniquement les emprunts en retard', async () => {
    // Arrange
    listMyLoans.mockResolvedValue([{ en_retard: true }, { en_retard: false }, { en_retard: true }])

    // Act
    const { result } = renderHook(() => useLateLoansCount(true, '/'))

    // Assert
    await waitFor(() => expect(result.current).toBe(2))
  })

  test('utilisateur non connecté : 0 et aucun appel réseau', () => {
    // Arrange
    listMyLoans.mockResolvedValue([{ en_retard: true }])

    // Act
    const { result } = renderHook(() => useLateLoansCount(false, '/'))

    // Assert
    expect(result.current).toBe(0)
    expect(listMyLoans).not.toHaveBeenCalled()
  })

  test('erreur de l’API : 0, sans planter', async () => {
    // Arrange
    listMyLoans.mockRejectedValue(new ApiError('Erreur serveur', 500))

    // Act
    const { result } = renderHook(() => useLateLoansCount(true, '/'))

    // Assert
    await waitFor(() => expect(listMyLoans).toHaveBeenCalled())
    expect(result.current).toBe(0)
  })

  test('recharge quand la page change', async () => {
    // Arrange
    listMyLoans.mockResolvedValue([])
    const { rerender } = renderHook(({ path }) => useLateLoansCount(true, path), { initialProps: { path: '/books' } })
    await waitFor(() => expect(listMyLoans).toHaveBeenCalledTimes(1))

    // Act
    rerender({ path: '/loans' })

    // Assert
    await waitFor(() => expect(listMyLoans).toHaveBeenCalledTimes(2))
  })

  test('recharge quand l’événement « loans-changed » est émis', async () => {
    // Arrange : un livre en retard, puis plus aucun
    listMyLoans.mockResolvedValueOnce([{ en_retard: true }]).mockResolvedValueOnce([])
    const { result } = renderHook(() => useLateLoansCount(true, '/'))
    await waitFor(() => expect(result.current).toBe(1))

    // Act
    act(() => { window.dispatchEvent(new Event('loans-changed')) })

    // Assert
    await waitFor(() => expect(result.current).toBe(0))
  })
})
