// Règles métier des emprunts : fonctions pures (aucun accès à la base ni au réseau),
// donc testables unitairement. Utilisées par router/loans.js.

const MAX_LOAN_DAYS = 30
const MS_PER_DAY = 24 * 60 * 60 * 1000

// Date locale au format AAAA-MM-JJ (évite le décalage de fuseau de toISOString)
function formatDate(date) {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
}

// Vérifie "AAAA-MM-JJ" et que la date existe vraiment (refuse 2026-02-31) ; renvoie une Date locale ou null
function parseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
    const [y, m, d] = value.split('-').map(Number)
    const date = new Date(y, m - 1, d)
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null
    return date
}

// Minuit (heure locale) du jour de `date`
function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

// Règle des 30 jours : le retour prévu doit tomber entre aujourd'hui et aujourd'hui + 30 jours.
// Renvoie null si la date est valide, sinon le message d'erreur à renvoyer au client.
function validateReturnDate(returnDate, today) {
    // Math.round : un changement d'heure (jours de 23 h ou 25 h) ne doit pas fausser le compte de jours
    const days = Math.round((startOfDay(returnDate) - startOfDay(today)) / MS_PER_DAY)
    if (days < 0) return "La date de retour prévue ne peut pas être dans le passé"
    if (days > MAX_LOAN_DAYS) return `Un emprunt est limité à ${MAX_LOAN_DAYS} jours`
    return null
}

module.exports = { MAX_LOAN_DAYS, formatDate, parseDate, startOfDay, validateReturnDate }
