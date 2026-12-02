// Logique du formulaire d'emprunt : appel de l'API, état « en cours », message d'erreur.
import { useState } from 'react'
import { borrowBook, ApiError } from '../services/loansApi'

export function useBorrowBook() {
    const [borrowing, setBorrowing] = useState(false)
    const [error, setError] = useState('')

    // Renvoie true si l'emprunt a réussi (le composant décide alors de rediriger)
    const borrow = async (bookId, returnDate) => {
        setError('')
        setBorrowing(true)
        try {
            await borrowBook({ bookId, returnDate })
            return true
        } catch (err) {
            setError(err instanceof ApiError ? err.message : "L'emprunt a échoué (serveur injoignable).")
            return false
        } finally {
            setBorrowing(false)
        }
    }

    return { borrow, borrowing, error }
}
