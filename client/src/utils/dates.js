// Dates sans new Date("AAAA-MM-JJ") (interprété en UTC) ni toISOString : pas de décalage de fuseau.

// Date locale au format AAAA-MM-JJ, à +n jours d'aujourd'hui
export const dateInDays = (n) => {
    const d = new Date()
    d.setDate(d.getDate() + n)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// "2026-12-10" -> "10/12/2026" (chaîne vide si pas de date)
export const formatDate = (value) => {
    if (!value) return ''
    const [y, m, d] = value.split('-')
    return `${d}/${m}/${y}`
}
