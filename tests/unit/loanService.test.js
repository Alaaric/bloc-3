// Tests unitaires (TU) du service d'emprunts : faux repository en mémoire, horloge fixe,
// aucune base de données. Lancer : npm run test:unit
// Convention : chaque test suit le schéma AAA (Arrange / Act / Assert).
// Pour les cas d'erreur, « Act & Assert » est fusionné car assert.rejects exécute et vérifie à la fois.
const { test, describe } = require('node:test')
const assert = require('node:assert/strict')
const { createLoanService } = require('../../services/loanService')
const { ValidationError, ForbiddenError, NotFoundError, ConflictError } = require('../../errors/AppError')

const NOW = new Date(2026, 11, 2, 15, 30)   // 2 décembre 2026, 15h30 (heure locale)

// Faux repository : enregistre les appels et sert des données préparées
function setup({ book = { id: 1, statut: 'disponible' }, loan = null, rows = [] } = {}) {
    const calls = []
    const loans = {
        findBookForUpdate: async (_c, id) => { calls.push(['findBookForUpdate', id]); return book },
        insertLoan: async (_c, data) => { calls.push(['insertLoan', data]); return 42 },
        setBookStatus: async (_c, id, status) => { calls.push(['setBookStatus', id, status]) },
        findLoanForUpdate: async (_c, id) => { calls.push(['findLoanForUpdate', id]); return loan },
        markReturned: async (_c, id, date) => { calls.push(['markReturned', id, date]) },
        findByUser: async (id) => { calls.push(['findByUser', id]); return rows }
    }
    // Transaction factice : exécute le travail tel quel, sans connexion
    const transaction = async (work) => work({})
    const service = createLoanService({ loans, transaction, now: () => NOW })
    return { service, calls }
}

const names = (calls) => calls.map(c => c[0])

describe('borrowBook', () => {
    test('emprunte un livre disponible : enregistre l’emprunt puis passe le livre à « emprunté »', async () => {
        // Arrange
        const { service, calls } = setup()

        // Act
        const result = await service.borrowBook({ userId: 7, bookId: '1', returnDate: '2026-12-20' })

        // Assert
        assert.deepEqual(result, {
            id_emprunt: 42, id_utilisateur: 7, id_livre: 1,
            date_emprunt: '2026-12-02', date_retour_prevue: '2026-12-20', date_retour_effective: null
        })
        assert.deepEqual(names(calls), ['findBookForUpdate', 'insertLoan', 'setBookStatus'])
        assert.deepEqual(calls[2], ['setBookStatus', 1, 'emprunté'])
    })

    test('la date d’emprunt vient de l’horloge injectée (pas de la date réelle)', async () => {
        // Arrange
        const { service } = setup()

        // Act
        const result = await service.borrowBook({ userId: 1, bookId: 1, returnDate: '2026-12-02' })

        // Assert
        assert.equal(result.date_emprunt, '2026-12-02')
    })

    test('accepte la limite de 30 jours et refuse 31 jours', async () => {
        // Arrange
        const { service } = setup()

        // Act
        const atLimit = await service.borrowBook({ userId: 1, bookId: 1, returnDate: '2027-01-01' })   // +30

        // Assert
        assert.equal(atLimit.date_retour_prevue, '2027-01-01')
        // Act & Assert : +31 jours est refusé
        await assert.rejects(
            service.borrowBook({ userId: 1, bookId: 1, returnDate: '2027-01-02' }),
            (err) => err instanceof ValidationError && /30 jours/.test(err.message)
        )
    })

    test('refuse une date dans le passé sans toucher au repository', async () => {
        // Arrange
        const { service, calls } = setup()

        // Act & Assert
        await assert.rejects(
            service.borrowBook({ userId: 1, bookId: 1, returnDate: '2026-12-01' }),
            ValidationError
        )
        assert.equal(calls.length, 0)
    })

    test('refuse une date mal formée ou inexistante', async () => {
        // Arrange
        const { service } = setup()
        const badDates = [undefined, '', '02/12/2026', '2026-02-31']

        // Act & Assert
        for (const bad of badDates) {
            await assert.rejects(service.borrowBook({ userId: 1, bookId: 1, returnDate: bad }), ValidationError)
        }
    })

    test('refuse un identifiant de livre invalide', async () => {
        // Arrange
        const { service, calls } = setup()
        const badIds = [undefined, 'abc', 0, -3, 1.5]

        // Act & Assert
        for (const bad of badIds) {
            await assert.rejects(service.borrowBook({ userId: 1, bookId: bad, returnDate: '2026-12-10' }), ValidationError)
        }
        assert.equal(calls.length, 0)
    })

    test('livre introuvable → NotFoundError, rien n’est écrit', async () => {
        // Arrange
        const { service, calls } = setup({ book: null })

        // Act & Assert
        await assert.rejects(service.borrowBook({ userId: 1, bookId: 99, returnDate: '2026-12-10' }), NotFoundError)
        assert.deepEqual(names(calls), ['findBookForUpdate'])
    })

    test('livre déjà emprunté → ConflictError, rien n’est écrit', async () => {
        // Arrange
        const { service, calls } = setup({ book: { id: 1, statut: 'emprunté' } })

        // Act & Assert
        await assert.rejects(service.borrowBook({ userId: 1, bookId: 1, returnDate: '2026-12-10' }), ConflictError)
        assert.deepEqual(names(calls), ['findBookForUpdate'])
    })
})

describe('returnBook', () => {
    const openLoan = {
        id_emprunt: 5, id_utilisateur: 7, id_livre: 3,
        date_emprunt: '2026-11-20', date_retour_prevue: '2026-12-10', date_retour_effective: null
    }

    test('rend un emprunt en cours : date du jour et livre à nouveau « disponible »', async () => {
        // Arrange
        const { service, calls } = setup({ loan: openLoan })

        // Act
        const result = await service.returnBook({ userId: 7, loanId: '5' })

        // Assert
        assert.deepEqual(result, { ...openLoan, date_retour_effective: '2026-12-02' })
        assert.deepEqual(names(calls), ['findLoanForUpdate', 'markReturned', 'setBookStatus'])
        assert.deepEqual(calls[1], ['markReturned', 5, '2026-12-02'])
        assert.deepEqual(calls[2], ['setBookStatus', 3, 'disponible'])
    })

    test('un retour en retard est accepté (on peut rendre à tout moment)', async () => {
        // Arrange : la date prévue (25 novembre) est dépassée
        const lateLoan = { ...openLoan, date_retour_prevue: '2026-11-25' }
        const { service } = setup({ loan: lateLoan })

        // Act
        const result = await service.returnBook({ userId: 7, loanId: 5 })

        // Assert
        assert.equal(result.date_retour_effective, '2026-12-02')
    })

    test('refuse un identifiant invalide', async () => {
        // Arrange
        const { service, calls } = setup({ loan: openLoan })
        const badIds = [undefined, 'x', 0, -1, 2.5]

        // Act & Assert
        for (const bad of badIds) {
            await assert.rejects(service.returnBook({ userId: 7, loanId: bad }), ValidationError)
        }
        assert.equal(calls.length, 0)
    })

    test('emprunt introuvable → NotFoundError', async () => {
        // Arrange
        const { service } = setup({ loan: null })

        // Act & Assert
        await assert.rejects(service.returnBook({ userId: 7, loanId: 5 }), NotFoundError)
    })

    test('emprunt d’un autre utilisateur → ForbiddenError, rien n’est écrit', async () => {
        // Arrange : l'emprunt appartient à l'utilisateur 7, c'est l'utilisateur 8 qui tente de le rendre
        const { service, calls } = setup({ loan: openLoan })

        // Act & Assert
        await assert.rejects(service.returnBook({ userId: 8, loanId: 5 }), ForbiddenError)
        assert.deepEqual(names(calls), ['findLoanForUpdate'])
    })

    test('emprunt déjà rendu → ConflictError, rien n’est écrit', async () => {
        // Arrange
        const returnedLoan = { ...openLoan, date_retour_effective: new Date(2026, 10, 30) }
        const { service, calls } = setup({ loan: returnedLoan })

        // Act & Assert
        await assert.rejects(service.returnBook({ userId: 7, loanId: 5 }), ConflictError)
        assert.deepEqual(names(calls), ['findLoanForUpdate'])
    })
})

describe('listUserLoans', () => {
    test('marque en retard les emprunts dont jours_retard > 0, et seulement eux', async () => {
        // Arrange
        const rows = [
            { id_emprunt: 1, jours_retard: 3 },
            { id_emprunt: 2, jours_retard: 0 },
            { id_emprunt: 3, jours_retard: 0 }
        ]
        const { service, calls } = setup({ rows })

        // Act
        const result = await service.listUserLoans(7)

        // Assert
        assert.deepEqual(result.map(r => r.en_retard), [true, false, false])
        assert.deepEqual(calls[0], ['findByUser', 7])
    })

    test('renvoie une liste vide si l’utilisateur n’a aucun emprunt', async () => {
        // Arrange
        const { service } = setup({ rows: [] })

        // Act
        const result = await service.listUserLoans(7)

        // Assert
        assert.deepEqual(result, [])
    })
})

describe('propagation des erreurs techniques', () => {
    test('une erreur du repository est relancée telle quelle (le router en fera un 500)', async () => {
        // Arrange
        const boom = new Error('connexion perdue')
        const service = createLoanService({
            loans: { findBookForUpdate: async () => { throw boom } },
            transaction: async (work) => work({}),
            now: () => NOW
        })

        // Act & Assert
        await assert.rejects(service.borrowBook({ userId: 1, bookId: 1, returnDate: '2026-12-10' }), (err) => err === boom)
    })
})
