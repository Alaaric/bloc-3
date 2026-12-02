// Logique de la page « Mes emprunts » : chargement, retour d'un livre, messages.
// Le composant ne fait plus que de l'affichage ; le réseau passe par services/loansApi.js.
import { useState, useEffect, useCallback } from 'react'
import { listMyLoans, returnLoan, notifyLoansChanged, isUnauthorized, ApiError } from '../services/loansApi'

export function useMyLoans() {
    const [loans, setLoans] = useState(null)      // null = chargement
    const [notLogged, setNotLogged] = useState(false)
    const [error, setError] = useState('')
    const [info, setInfo] = useState('')
    const [returningId, setReturningId] = useState(null)

    const reload = useCallback(async () => {
        try {
            setLoans(await listMyLoans())
        } catch (err) {
            if (isUnauthorized(err)) setNotLogged(true)
            else setError('Impossible de charger vos emprunts.')
        }
    }, [])

    useEffect(() => { reload() }, [reload])

    const giveBack = async (loan) => {
        setError('')
        setInfo('')
        setReturningId(loan.id_emprunt)
        try {
            try {
                await returnLoan(loan.id_emprunt)
                setInfo(`« ${loan.titre} » a bien été rendu. Merci !`)
            } catch (err) {
                if (!(err instanceof ApiError)) throw err   // panne réseau : traitée plus bas
                setError(err.message)
            }
            await reload()
            notifyLoansChanged()   // met à jour le rappel du menu latéral
        } catch {
            setError('Le retour a échoué (serveur injoignable).')
        } finally {
            setReturningId(null)
        }
    }

    return { loans, notLogged, error, info, returningId, giveBack }
}
