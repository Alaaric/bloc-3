// Client de l'API des emprunts : seule couche du front qui connaît HTTP (fetch, URL, cookies, statuts).
// Les hooks et composants l'appellent sans rien savoir du réseau.
const base = import.meta.env.VITE_BASE_URL || '/'

// Erreur renvoyée par l'API (statut HTTP + message lisible). Une panne réseau reste une TypeError normale.
export class ApiError extends Error {
    constructor(message, status) {
        super(message)
        this.name = 'ApiError'
        this.status = status
    }
}

export const isUnauthorized = (err) => err instanceof ApiError && (err.status === 401 || err.status === 403)

const messageOf = async (response, fallback) => {
    const data = await response.json().catch(() => ({}))
    return data.message || fallback
}

// GET /api/loans/me — emprunts de l'utilisateur connecté
export async function listMyLoans() {
    const response = await fetch(base + 'api/loans/me', { credentials: 'include' })
    if (response.status === 401 || response.status === 403) throw new ApiError('Non connecté', response.status)
    if (!response.ok) throw new ApiError('Erreur serveur', response.status)
    return response.json()
}

// POST /api/loans — emprunter un livre
export async function borrowBook({ bookId, returnDate }) {
    const response = await fetch(base + 'api/loans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ id_livre: bookId, date_retour_prevue: returnDate })
    })
    if (!response.ok) throw new ApiError(await messageOf(response, "L'emprunt a échoué."), response.status)
    return response.json().catch(() => null)
}

// PUT /api/loans/:id/return — rendre un livre
export async function returnLoan(loanId) {
    const response = await fetch(`${base}api/loans/${loanId}/return`, { method: 'PUT', credentials: 'include' })
    if (!response.ok) throw new ApiError(await messageOf(response, 'Le retour a échoué.'), response.status)
}

// Événement qui relie les écrans : après un emprunt ou un retour, le rappel du menu se met à jour
const LOANS_CHANGED = 'loans-changed'
export const notifyLoansChanged = () => window.dispatchEvent(new Event(LOANS_CHANGED))
export function onLoansChanged(handler) {
    window.addEventListener(LOANS_CHANGED, handler)
    return () => window.removeEventListener(LOANS_CHANGED, handler)
}
