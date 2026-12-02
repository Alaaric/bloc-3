// Tests fonctionnels (TF) : API des emprunts de bout en bout (HTTP -> Express -> MySQL).
// Lancer : npm run test:functional   (MySQL doit tourner avec la base `library` importée)
//
// Isolation : les tests créent LEURS propres utilisateurs (e-mail tf-loans-*@test.local) et livres
// (ISBN TFL-*) et les suppriment avant et après. Les données réelles (John, Marc, vos livres) ne sont jamais touchées.
// Convention : chaque test suit le schéma AAA (Arrange / Act / Assert). Les tests de concurrence et le
// parcours complet enchaînent plusieurs actions : ils sont signalés par des commentaires dédiés.
const { test, describe, before, after } = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const bcrypt = require('bcrypt')
const db = require('../../services/database')
const pdb = db.promise()
const apiRouter = require('../../server')
const { formatDate, startOfDay } = require('../../services/loanRules')

const PASSWORD = 'Tf-loans-pw-1'
let httpServer
let baseUrl
const cookies = {}   // cookie de session par utilisateur de test
const ids = {}       // id en base par utilisateur de test

// ---------- outils ----------

const inDays = (n) => {
    const d = startOfDay(new Date())
    d.setDate(d.getDate() + n)
    return formatDate(d)
}

async function api(method, path, { cookie, body } = {}) {
    const response = await fetch(baseUrl + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
    })
    const text = await response.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* corps non JSON */ }
    return { status: response.status, json, text }
}

async function cleanup() {
    await pdb.query("DELETE e FROM emprunts e JOIN livres l ON l.id = e.id_livre WHERE l.isbn LIKE 'TFL-%'")
    await pdb.query("DELETE e FROM emprunts e JOIN utilisateurs u ON u.id = e.id_utilisateur WHERE u.email LIKE 'tf-loans-%@test.local'")
    await pdb.query("DELETE FROM livres WHERE isbn LIKE 'TFL-%'")
    await pdb.query("DELETE FROM utilisateurs WHERE email LIKE 'tf-loans-%@test.local'")
}

async function createUser(name) {
    const hash = bcrypt.hashSync(PASSWORD, 4)
    const [result] = await pdb.query(
        'INSERT INTO utilisateurs (nom, prenom, email, mot_de_passe, role) VALUES (?, ?, ?, ?, ?)',
        [`TF-${name}`, 'Test', `tf-loans-${name}@test.local`, hash, 'utilisateur']
    )
    ids[name] = result.insertId
    const login = await fetch(`${baseUrl}/api/users/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `tf-loans-${name}@test.local`, password: PASSWORD })
    })
    assert.equal(login.status, 200, `connexion de l'utilisateur de test ${name}`)
    cookies[name] = login.headers.getSetCookie()[0].split(';')[0]
}

let bookSeq = 0
async function createBook(statut = 'disponible') {
    const isbn = `TFL-${process.pid % 1000}-${++bookSeq}`
    const [result] = await pdb.query(
        'INSERT INTO livres (titre, auteur, date_publication, isbn, description, statut, photo_url) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [`TF livre ${bookSeq}`, 'Auteur TF', '2020-01-01', isbn, 'Livre créé par les tests', statut, 'http://example.test/img.jpg']
    )
    return result.insertId
}

// Insère un emprunt directement en base (décalages en jours par rapport à aujourd'hui)
async function insertLoan({ user, book, emprunt, prevue, effective = null }) {
    const [result] = await pdb.query(
        'INSERT INTO emprunts (id_utilisateur, id_livre, date_emprunt, date_retour_prevue, date_retour_effective) VALUES (?, ?, ?, ?, ?)',
        [ids[user], book, inDays(emprunt), inDays(prevue), effective === null ? null : inDays(effective)]
    )
    await pdb.query('UPDATE livres SET statut = ? WHERE id = ?', [effective === null ? 'emprunté' : 'disponible', book])
    return result.insertId
}

const borrow = (user, bookId, dateRetourPrevue, extra = {}) =>
    api('POST', '/api/loans', { cookie: cookies[user], body: { id_livre: bookId, date_retour_prevue: dateRetourPrevue, ...extra } })

const giveBack = (user, loanId) => api('PUT', `/api/loans/${loanId}/return`, { cookie: cookies[user] })

const bookStatus = async (bookId) => (await pdb.query('SELECT statut FROM livres WHERE id = ?', [bookId]))[0][0].statut
const loansOfBook = async (bookId) => (await pdb.query('SELECT * FROM emprunts WHERE id_livre = ?', [bookId]))[0]
const count = (results, status) => results.filter(r => r.status === status).length

// ---------- mise en place ----------

before(async () => {
    const app = express()
    app.use('/', apiRouter)
    await new Promise(resolve => { httpServer = app.listen(0, resolve) })
    baseUrl = `http://localhost:${httpServer.address().port}`
    await cleanup()   // au cas où un lancement précédent aurait été interrompu
    for (const name of ['a', 'b', 'c', 'd']) await createUser(name)
})

after(async () => {
    await cleanup()
    await new Promise(resolve => httpServer.close(resolve))
    await pdb.end()
})


// ---------- POST /api/loans : emprunter ----------

describe('POST /api/loans — emprunter un livre', () => {
    test('refuse un utilisateur non connecté (401)', async () => {
        // Arrange
        const book = await createBook()

        // Act
        const res = await api('POST', '/api/loans', { body: { id_livre: book, date_retour_prevue: inDays(10) } })

        // Assert
        assert.equal(res.status, 401)
        assert.equal(await bookStatus(book), 'disponible')
    })

    test('refuse les données invalides (400) et n’écrit rien en base', async () => {
        // Arrange
        const book = await createBook()
        const cases = [
            ['id_livre absent', { date_retour_prevue: inDays(10) }, /livre invalide/i],
            ['id_livre non numérique', { id_livre: 'abc', date_retour_prevue: inDays(10) }, /livre invalide/i],
            ['date absente', { id_livre: book }, /date de retour/i],
            ['date inexistante (31 février)', { id_livre: book, date_retour_prevue: '2027-02-31' }, /date de retour/i],
            ['mauvais format de date', { id_livre: book, date_retour_prevue: '02/12/2026' }, /date de retour/i],
            ['date dans le passé', { id_livre: book, date_retour_prevue: inDays(-1) }, /passé/i],
            ['retour à +31 jours', { id_livre: book, date_retour_prevue: inDays(31) }, /limité à 30 jours/i]
        ]

        // Act : une requête par cas invalide
        const responses = []
        for (const [, body] of cases) {
            responses.push(await api('POST', '/api/loans', { cookie: cookies.a, body }))
        }

        // Assert
        cases.forEach(([label, , message], i) => {
            assert.equal(responses[i].status, 400, label)
            assert.match(responses[i].json.message, message, label)
        })
        assert.equal(await bookStatus(book), 'disponible')
        assert.equal((await loansOfBook(book)).length, 0)
    })

    test('répond 404 pour un livre inexistant', async () => {
        // Arrange
        const unknownBook = 2147480000

        // Act
        const res = await borrow('a', unknownBook, inDays(10))

        // Assert
        assert.equal(res.status, 404)
    })

    test('crée l’emprunt (201) : ligne en base, livre passé à « emprunté », retour non renseigné', async () => {
        // Arrange
        const book = await createBook()

        // Act
        const res = await borrow('a', book, inDays(14))

        // Assert : réponse
        assert.equal(res.status, 201)
        assert.equal(res.json.id_livre, book)
        assert.equal(res.json.date_emprunt, inDays(0))
        assert.equal(res.json.date_retour_prevue, inDays(14))
        assert.equal(res.json.date_retour_effective, null)
        // Assert : base de données
        const rows = await loansOfBook(book)
        assert.equal(rows.length, 1)
        assert.equal(rows[0].id_utilisateur, ids.a)
        assert.equal(rows[0].date_retour_effective, null)
        assert.equal(await bookStatus(book), 'emprunté')
    })

    test('accepte la limite : retour aujourd’hui et retour à exactement +30 jours', async () => {
        // Arrange
        const [b1, b2] = [await createBook(), await createBook()]

        // Act
        const today = await borrow('a', b1, inDays(0))
        const thirtyDays = await borrow('a', b2, inDays(30))

        // Assert
        assert.equal(today.status, 201)
        assert.equal(thirtyDays.status, 201)
    })

    test('l’emprunteur est celui du token, jamais celui envoyé dans le corps', async () => {
        // Arrange : l'utilisateur a se connecte mais prétend être b dans le corps
        const book = await createBook()

        // Act
        const res = await borrow('a', book, inDays(10), { id_utilisateur: ids.b })

        // Assert
        assert.equal(res.status, 201)
        assert.equal((await loansOfBook(book))[0].id_utilisateur, ids.a)
    })

    test('refuse un livre déjà emprunté (409) sans modifier l’emprunt existant', async () => {
        // Arrange : a emprunte le livre
        const book = await createBook()
        await borrow('a', book, inDays(10))

        // Act : b tente d'emprunter le même livre
        const res = await borrow('b', book, inDays(5))

        // Assert
        assert.equal(res.status, 409)
        const rows = await loansOfBook(book)
        assert.equal(rows.length, 1)
        assert.equal(rows[0].id_utilisateur, ids.a)
    })

    test('concurrence : 5 emprunts simultanés du même livre → un seul réussit', async () => {
        // Arrange
        const book = await createBook()

        // Act : 5 requêtes lancées en même temps (plusieurs utilisateurs)
        const results = await Promise.all([
            borrow('a', book, inDays(10)), borrow('b', book, inDays(10)), borrow('c', book, inDays(10)),
            borrow('d', book, inDays(10)), borrow('a', book, inDays(10))
        ])

        // Assert
        assert.equal(count(results, 201), 1, 'un seul 201')
        assert.equal(count(results, 409), 4, 'quatre 409')
        assert.equal((await loansOfBook(book)).length, 1, 'une seule ligne en base')
        assert.equal(await bookStatus(book), 'emprunté')
    })
})

// ---------- PUT /api/loans/:id/return : rendre ----------

describe('PUT /api/loans/:id/return — rendre un livre', () => {
    test('refuse un utilisateur non connecté (401)', async () => {
        // Arrange : aucun cookie de session

        // Act
        const res = await api('PUT', '/api/loans/1/return')

        // Assert
        assert.equal(res.status, 401)
    })

    test('refuse un identifiant invalide (400) et un emprunt inexistant (404)', async () => {
        // Arrange
        const invalidIds = ['abc', 0]
        const unknownId = 2147480000

        // Act
        const invalidResponses = [await giveBack('a', invalidIds[0]), await giveBack('a', invalidIds[1])]
        const unknownResponse = await giveBack('a', unknownId)

        // Assert
        assert.equal(invalidResponses[0].status, 400)
        assert.equal(invalidResponses[1].status, 400)
        assert.equal(unknownResponse.status, 404)
    })

    test('refuse de rendre l’emprunt d’un autre utilisateur (403) sans rien modifier', async () => {
        // Arrange : a emprunte le livre
        const book = await createBook()
        const loan = (await borrow('a', book, inDays(10))).json

        // Act : b tente de le rendre
        const res = await giveBack('b', loan.id_emprunt)

        // Assert
        assert.equal(res.status, 403)
        assert.equal(await bookStatus(book), 'emprunté')
        assert.equal((await loansOfBook(book))[0].date_retour_effective, null)
    })

    test('enregistre le retour (200) : date du jour, livre de nouveau disponible', async () => {
        // Arrange
        const book = await createBook()
        const loan = (await borrow('a', book, inDays(10))).json

        // Act
        const res = await giveBack('a', loan.id_emprunt)

        // Assert
        assert.equal(res.status, 200)
        assert.equal(res.json.date_retour_effective, inDays(0))
        assert.equal(await bookStatus(book), 'disponible')
        const [row] = await loansOfBook(book)
        assert.notEqual(row.date_retour_effective, null)
    })

    test('refuse un second retour du même emprunt (409)', async () => {
        // Arrange : le livre est déjà rendu une première fois
        const book = await createBook()
        const loan = (await borrow('a', book, inDays(10))).json
        const first = await giveBack('a', loan.id_emprunt)
        assert.equal(first.status, 200, 'préparation : premier retour accepté')

        // Act
        const second = await giveBack('a', loan.id_emprunt)

        // Assert
        assert.equal(second.status, 409)
    })

    test('un livre rendu peut être emprunté de nouveau, par un autre utilisateur', async () => {
        // Arrange : a emprunte puis rend le livre
        const book = await createBook()
        const loan = (await borrow('a', book, inDays(10))).json
        const returned = await giveBack('a', loan.id_emprunt)
        assert.equal(returned.status, 200, 'préparation : retour accepté')

        // Act
        const res = await borrow('b', book, inDays(10))

        // Assert
        assert.equal(res.status, 201)
        assert.equal((await loansOfBook(book)).length, 2, 'l’historique du premier emprunt est conservé')
    })

    test('concurrence : 5 retours simultanés du même emprunt → un seul réussit', async () => {
        // Arrange
        const book = await createBook()
        const loan = (await borrow('a', book, inDays(10))).json

        // Act : 5 retours lancés en même temps
        const results = await Promise.all(Array.from({ length: 5 }, () => giveBack('a', loan.id_emprunt)))

        // Assert
        assert.equal(count(results, 200), 1, 'un seul 200')
        assert.equal(count(results, 409), 4, 'quatre 409')
        assert.equal(await bookStatus(book), 'disponible')
    })
})

// ---------- GET /api/loans/me : historique et retards ----------

describe('GET /api/loans/me — historique des emprunts', () => {
    test('refuse un utilisateur non connecté (401)', async () => {
        // Arrange : aucun cookie de session

        // Act
        const res = await api('GET', '/api/loans/me')

        // Assert
        assert.equal(res.status, 401)
    })

    test('renvoie une liste vide pour un utilisateur sans emprunt', async () => {
        // Arrange : l'utilisateur c n'a emprunté aucun livre

        // Act
        const res = await api('GET', '/api/loans/me', { cookie: cookies.c })

        // Assert
        assert.equal(res.status, 200)
        assert.deepEqual(res.json, [])
    })

    test('ne renvoie que les emprunts de l’utilisateur connecté, avec les infos du livre', async () => {
        // Arrange : a emprunte un livre
        const book = await createBook()
        const loan = (await borrow('a', book, inDays(12))).json

        // Act
        const mine = (await api('GET', '/api/loans/me', { cookie: cookies.a })).json
        const others = (await api('GET', '/api/loans/me', { cookie: cookies.c })).json

        // Assert
        const found = mine.find(l => l.id_emprunt === loan.id_emprunt)
        assert.ok(found, 'l’emprunt apparaît dans mon historique')
        assert.equal(found.titre.startsWith('TF livre'), true)
        assert.equal(found.auteur, 'Auteur TF')
        assert.equal(found.date_retour_prevue, inDays(12))
        assert.equal(found.date_retour_effective, null)
        assert.equal(others.some(l => l.id_emprunt === loan.id_emprunt), false, 'invisible pour un autre utilisateur')
    })

    test('retard : livre non rendu dont la date prévue est dépassée', async () => {
        // Arrange : emprunt dont le retour prévu date d'il y a 10 jours
        const book = await createBook()
        await insertLoan({ user: 'd', book, emprunt: -40, prevue: -10 })

        // Act
        const [loan] = (await api('GET', '/api/loans/me', { cookie: cookies.d })).json.filter(l => l.id_livre === book)

        // Assert
        assert.equal(loan.en_retard, true)
        assert.equal(loan.jours_retard, 10)
    })

    test('pas de retard : échéance aujourd’hui, dans le futur, ou livre rendu (même en retard)', async () => {
        // Arrange
        const [b1, b2, b3] = [await createBook(), await createBook(), await createBook()]
        await insertLoan({ user: 'c', book: b1, emprunt: -10, prevue: 0 })                 // échéance aujourd'hui
        await insertLoan({ user: 'c', book: b2, emprunt: -5, prevue: 20 })                 // dans le futur
        await insertLoan({ user: 'c', book: b3, emprunt: -40, prevue: -10, effective: -2 }) // rendu après l'échéance

        // Act
        const list = (await api('GET', '/api/loans/me', { cookie: cookies.c })).json

        // Assert
        for (const book of [b1, b2, b3]) {
            const loan = list.find(l => l.id_livre === book)
            assert.equal(loan.en_retard, false, `livre ${book}`)
            assert.equal(loan.jours_retard, 0, `livre ${book}`)
        }
    })

    test('tri : emprunts en cours d’abord (le plus urgent en premier), puis les emprunts rendus', async () => {
        // Arrange : un emprunt rendu, un en cours à échéance lointaine, un en retard
        const [late, soon, returned] = [await createBook(), await createBook(), await createBook()]
        const idReturned = await insertLoan({ user: 'b', book: returned, emprunt: -50, prevue: -20, effective: -25 })
        const idSoon = await insertLoan({ user: 'b', book: soon, emprunt: -3, prevue: 27 })
        const idLate = await insertLoan({ user: 'b', book: late, emprunt: -35, prevue: -5 })

        // Act
        const order = (await api('GET', '/api/loans/me', { cookie: cookies.b })).json
            .map(l => l.id_emprunt)
            .filter(id => [idReturned, idSoon, idLate].includes(id))

        // Assert
        assert.deepEqual(order, [idLate, idSoon, idReturned])
    })
})

// ---------- parcours complet ----------

describe('Parcours complet : emprunter → consulter → rendre', () => {
    // Test de scénario : il enchaîne volontairement plusieurs actions (AAA répété à chaque étape).
    test('un utilisateur emprunte, voit son emprunt, puis le rend', async () => {
        // Arrange
        const book = await createBook()

        // Act 1 : emprunter
        const created = await borrow('d', book, inDays(20))
        // Assert 1
        assert.equal(created.status, 201)

        // Act 2 : consulter
        let list = (await api('GET', '/api/loans/me', { cookie: cookies.d })).json
        let loan = list.find(l => l.id_emprunt === created.json.id_emprunt)
        // Assert 2
        assert.equal(loan.date_retour_effective, null)
        assert.equal(loan.en_retard, false)
        assert.equal(await bookStatus(book), 'emprunté')

        // Act 3 : rendre
        const returned = await giveBack('d', loan.id_emprunt)
        // Assert 3
        assert.equal(returned.status, 200)
        list = (await api('GET', '/api/loans/me', { cookie: cookies.d })).json
        loan = list.find(l => l.id_emprunt === created.json.id_emprunt)
        assert.equal(loan.date_retour_effective, inDays(0))
        assert.equal(await bookStatus(book), 'disponible')
    })
})
