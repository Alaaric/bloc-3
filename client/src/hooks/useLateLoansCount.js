// Nombre d'emprunts en retard de l'utilisateur connecté (rappel du menu latéral).
// `enabled` : utilisateur connecté ; `refreshKey` : change à chaque page visitée pour recharger.
import { useState, useEffect, useCallback } from 'react'
import { listMyLoans, onLoansChanged } from '../services/loansApi'

export function useLateLoansCount(enabled, refreshKey) {
    const [count, setCount] = useState(0)

    const load = useCallback(() => {
        return listMyLoans()
            .then(loans => setCount(loans.filter(loan => loan.en_retard).length))
            .catch(() => setCount(0))
    }, [])

    useEffect(() => {
        if (enabled) load()
        else setCount(0)
    }, [enabled, refreshKey, load])

    // Après un emprunt ou un retour fait sans changer de page
    useEffect(() => onLoansChanged(load), [load])

    return count
}
