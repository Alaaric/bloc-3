// Règles métier des emprunts : orchestre le repository dans des transactions.
// Ne connaît ni HTTP (req/res) ni SQL, et n'importe aucun repository : les dépendances sont
// injectées (le router branche les vraies, les tests un faux repository, sans base de données).
const { formatDate, parseDate, startOfDay, validateReturnDate } = require('./loanRules')
const { ValidationError, ForbiddenError, NotFoundError, ConflictError } = require('./../errors/AppError')

function createLoanService({ loans, transaction, now = () => new Date() }) {
    async function borrowBook({ userId, bookId, returnDate }) {
        const idLivre = Number(bookId)
        const retourPrevue = parseDate(returnDate)

        if (!Number.isInteger(idLivre) || idLivre <= 0) {
            throw new ValidationError("Identifiant de livre invalide")
        }
        if (!retourPrevue) {
            throw new ValidationError("Date de retour prévue invalide (format attendu : AAAA-MM-JJ)")
        }

        // Règle métier : retour prévu entre aujourd'hui et +30 jours (cf. loanRules.js)
        const today = startOfDay(now())
        const dateError = validateReturnDate(retourPrevue, today)
        if (dateError) throw new ValidationError(dateError)

        const dateEmprunt = formatDate(today)
        const dateRetourPrevue = formatDate(retourPrevue)

        return transaction(async (connection) => {
            const book = await loans.findBookForUpdate(connection, idLivre)
            if (!book) throw new NotFoundError("Livre introuvable")
            if (book.statut !== 'disponible') throw new ConflictError("Ce livre n'est pas disponible")

            const id = await loans.insertLoan(connection, {
                userId, bookId: idLivre, loanDate: dateEmprunt, returnDate: dateRetourPrevue
            })
            await loans.setBookStatus(connection, idLivre, 'emprunté')

            return {
                id_emprunt: id,
                id_utilisateur: userId,
                id_livre: idLivre,
                date_emprunt: dateEmprunt,
                date_retour_prevue: dateRetourPrevue,
                date_retour_effective: null
            }
        })
    }

    async function returnBook({ userId, loanId }) {
        const idEmprunt = Number(loanId)
        if (!Number.isInteger(idEmprunt) || idEmprunt <= 0) {
            throw new ValidationError("Identifiant d'emprunt invalide")
        }

        return transaction(async (connection) => {
            const loan = await loans.findLoanForUpdate(connection, idEmprunt)
            if (!loan) throw new NotFoundError("Emprunt introuvable")
            // On ne peut rendre que ses propres emprunts
            if (loan.id_utilisateur !== userId) throw new ForbiddenError("Cet emprunt ne vous appartient pas")
            if (loan.date_retour_effective !== null) throw new ConflictError("Ce livre a déjà été rendu")

            const dateRetour = formatDate(startOfDay(now()))
            await loans.markReturned(connection, idEmprunt, dateRetour)
            await loans.setBookStatus(connection, loan.id_livre, 'disponible')

            return { ...loan, date_retour_effective: dateRetour }
        })
    }

    // en_retard = livre non rendu dont la date de retour prévue est dépassée
    async function listUserLoans(userId) {
        const rows = await loans.findByUser(userId)
        return rows.map(row => ({ ...row, en_retard: row.jours_retard > 0 }))
    }

    return { borrowBook, returnBook, listUserLoans }
}

module.exports = { createLoanService }
