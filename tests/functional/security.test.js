// Tests fonctionnels (TF) de sécurité : chaque faille corrigée a son test (HTTP -> Express -> MySQL).
// Lancer : npm run test:functional   (MySQL doit tourner avec la base `library` importée)
// Convention : AAA (Arrange / Act / Assert).
//
// Isolation : comptes tf-sec-*@test.local et livres TFS-* créés puis supprimés par les tests ; données réelles jamais touchées.
const { test, describe, before, after } = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')
const pdb = require('../../services/database').promise()
const apiRouter = require('../../server')
const { allowedOrigins } = require('../../config/env')

const PASSWORD = 'Tf-sec-pw-1'
const EVIL = 'https://evil.example'
let httpServer
let baseUrl
const cookies = {}
const ids = {}

// ---------- outils ----------

async function api(method, path, { cookie, body, origin } = {}) {
    const response = await fetch(baseUrl + path, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(cookie ? { cookie } : {}),
            ...(origin ? { origin } : {})
        },
        body: body === undefined ? undefined : JSON.stringify(body)
    })
    const text = await response.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* corps non JSON */ }
    return { status: response.status, json, text, headers: response.headers }
}

async function cleanup() {
    await pdb.query("DELETE e FROM emprunts e JOIN livres l ON l.id = e.id_livre WHERE l.isbn LIKE 'TFS-%'")
    await pdb.query("DELETE e FROM emprunts e JOIN utilisateurs u ON u.id = e.id_utilisateur WHERE u.email LIKE 'tf-sec-%@test.local'")
    await pdb.query("DELETE FROM livres WHERE isbn LIKE 'TFS-%'")
    await pdb.query("DELETE FROM utilisateurs WHERE email LIKE 'tf-sec-%@test.local'")
}

async function createUser(name, role) {
    const hash = bcrypt.hashSync(PASSWORD, 4)
    const [result] = await pdb.query(
        'INSERT INTO utilisateurs (nom, prenom, email, mot_de_passe, role) VALUES (?, ?, ?, ?, ?)',
        [`TFS-${name}`, 'Test', `tf-sec-${name}@test.local`, hash, role]
    )
    ids[name] = result.insertId
    const login = await login_(`tf-sec-${name}@test.local`)
    assert.equal(login.status, 200, `connexion de ${name}`)
    cookies[name] = login.cookie
}

async function login_(email, password = PASSWORD, origin) {
    const response = await fetch(`${baseUrl}/api/users/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(origin ? { origin } : {}) },
        body: JSON.stringify({ email, password })
    })
    const setCookie = response.headers.getSetCookie()[0] || ''
    const text = await response.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* corps non JSON */ }
    return { status: response.status, json, setCookie, cookie: setCookie.split(';')[0] }
}

let bookSeq = 0
async function createBook() {
    const isbn = `TFS-${process.pid % 1000}-${++bookSeq}`
    const [result] = await pdb.query(
        'INSERT INTO livres (titre, auteur, date_publication, isbn, description, statut, photo_url) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [`TFS livre ${bookSeq}`, 'Auteur TFS', '2020-01-01', isbn, 'Livre créé par les tests', 'disponible', 'http://example.test/img.jpg']
    )
    return { id: result.insertId, isbn, titre: `TFS livre ${bookSeq}` }
}

const newBookBody = (isbn) => ({
    title: 'Livre test sécurité', author: 'Auteur', date_publication: '2021-01-01',
    isbn, description: 'Créé par un test', cover: 'http://example.test/c.jpg'
})
const editBookBody = (isbn, title) => ({
    title, author: 'Auteur', published_date: '2021-01-01', isbn,
    description: 'Modifié', status: 'disponible', photo_url: 'http://example.test/c.jpg'
})

const bookRow = async (id) => (await pdb.query('SELECT * FROM livres WHERE id = ?', [id]))[0][0]
const userRow = async (id) => (await pdb.query('SELECT * FROM utilisateurs WHERE id = ?', [id]))[0][0]
const loansOfBook = async (bookId) => (await pdb.query('SELECT * FROM emprunts WHERE id_livre = ?', [bookId]))[0]

// ---------- mise en place ----------

before(async () => {
    const app = express()
    app.use('/', apiRouter)
    await new Promise(resolve => { httpServer = app.listen(0, resolve) })
    baseUrl = `http://localhost:${httpServer.address().port}`
    await cleanup()
    await createUser('user', 'utilisateur')
    await createUser('other', 'utilisateur')
    await createUser('admin', 'admin')
})

after(async () => {
    await cleanup()
    await new Promise(resolve => httpServer.close(resolve))
    await pdb.end()
})

// ---------- Livres : écriture réservée aux administrateurs ----------

describe('Livres — POST / PUT / DELETE réservés aux administrateurs', () => {
    test('visiteur non connecté : 401 et rien n’est modifié', async () => {
        // Arrange
        const book = await createBook()
        const newIsbn = `${book.isbn}-NEW`

        // Act
        const created = await api('POST', '/api/books', { body: newBookBody(newIsbn) })
        const updated = await api('PUT', `/api/books/${book.id}`, { body: editBookBody(book.isbn, 'PIRATÉ') })
        const deleted = await api('DELETE', `/api/books/${book.id}`)

        // Assert
        assert.deepEqual([created.status, updated.status, deleted.status], [401, 401, 401])
        assert.equal((await bookRow(book.id)).titre, book.titre, 'le livre est intact')
        const [created2] = await pdb.query('SELECT id FROM livres WHERE isbn = ?', [newIsbn])
        assert.equal(created2.length, 0, 'aucun livre créé')
    })

    test('utilisateur simple : 403 et rien n’est modifié', async () => {
        // Arrange
        const book = await createBook()
        const newIsbn = `${book.isbn}-NEW`

        // Act
        const created = await api('POST', '/api/books', { cookie: cookies.user, body: newBookBody(newIsbn) })
        const updated = await api('PUT', `/api/books/${book.id}`, { cookie: cookies.user, body: editBookBody(book.isbn, 'PIRATÉ') })
        const deleted = await api('DELETE', `/api/books/${book.id}`, { cookie: cookies.user })

        // Assert
        assert.deepEqual([created.status, updated.status, deleted.status], [403, 403, 403])
        assert.equal((await bookRow(book.id)).titre, book.titre, 'le livre est intact')
        const [created2] = await pdb.query('SELECT id FROM livres WHERE isbn = ?', [newIsbn])
        assert.equal(created2.length, 0, 'aucun livre créé')
    })

    test('administrateur : peut ajouter, modifier et supprimer', async () => {
        // Arrange
        const book = await createBook()
        const newIsbn = `${book.isbn}-NEW`

        // Act
        const created = await api('POST', '/api/books', { cookie: cookies.admin, body: newBookBody(newIsbn) })
        const updated = await api('PUT', `/api/books/${book.id}`, { cookie: cookies.admin, body: editBookBody(book.isbn, 'Titre modifié') })
        const deleted = await api('DELETE', `/api/books/${book.id}`, { cookie: cookies.admin })

        // Assert
        assert.deepEqual([created.status, updated.status, deleted.status], [200, 200, 200])
        const [rows] = await pdb.query('SELECT id FROM livres WHERE isbn = ?', [newIsbn])
        assert.equal(rows.length, 1, 'le livre a été créé')
        assert.equal(await bookRow(book.id), undefined, 'le livre a été supprimé')
    })

    test('la liste et la fiche d’un livre restent publiques (lecture seule)', async () => {
        // Arrange
        const book = await createBook()

        // Act
        const list = await api('GET', '/api/books')
        const detail = await api('GET', `/api/books/${book.id}`)

        // Assert
        assert.equal(list.status, 200)
        assert.equal(detail.status, 200)
        assert.equal(detail.json[0].titre, book.titre)
    })
})

// ---------- Inscription : pas d'auto-promotion ----------

describe('Inscription — le rôle ne vient jamais du client', () => {
    test('un champ « role: admin » dans le corps est ignoré : le compte est « utilisateur »', async () => {
        // Arrange
        const email = 'tf-sec-reg@test.local'

        // Act
        const res = await api('POST', '/api/users/register', {
            body: { name: 'TFS-reg', prenom: 'Test', email, password: PASSWORD, role: 'admin' }
        })

        // Assert
        assert.equal(res.status, 200)
        const [rows] = await pdb.query('SELECT role FROM utilisateurs WHERE email = ?', [email])
        assert.equal(rows[0].role, 'utilisateur')
    })
})

// ---------- Comptes : lecture et modification ----------

describe('Comptes — GET /users, GET /users/:id, PUT /users/:id', () => {
    test('GET /users/:id : refuse le visiteur (401) et l’accès au compte d’un autre (403)', async () => {
        // Arrange : l'utilisateur « user » vise le compte « other »

        // Act
        const anonymous = await api('GET', `/api/users/${ids.other}`)
        const crossAccess = await api('GET', `/api/users/${ids.other}`, { cookie: cookies.user })

        // Assert
        assert.equal(anonymous.status, 401)
        assert.equal(crossAccess.status, 403)
    })

    test('GET /users/:id : on lit son propre compte, sans le hash du mot de passe', async () => {
        // Arrange : rien de plus

        // Act
        const res = await api('GET', `/api/users/${ids.user}`, { cookie: cookies.user })

        // Assert
        assert.equal(res.status, 200)
        assert.equal(res.json[0].email, 'tf-sec-user@test.local')
        assert.equal('mot_de_passe' in res.json[0], false, 'pas de hash dans la réponse')
        assert.doesNotMatch(res.text, /\$2[aby]\$/, 'aucun hash bcrypt dans le corps')
    })

    test('GET /users/:id : un administrateur peut lire le compte d’un autre, toujours sans hash', async () => {
        // Arrange : rien de plus

        // Act
        const res = await api('GET', `/api/users/${ids.other}`, { cookie: cookies.admin })

        // Assert
        assert.equal(res.status, 200)
        assert.equal(res.json[0].email, 'tf-sec-other@test.local')
        assert.equal('mot_de_passe' in res.json[0], false)
    })

    test('GET /users : réservé aux administrateurs et sans aucun hash', async () => {
        // Arrange : rien de plus

        // Act
        const anonymous = await api('GET', '/api/users')
        const asUser = await api('GET', '/api/users', { cookie: cookies.user })
        const asAdmin = await api('GET', '/api/users', { cookie: cookies.admin })

        // Assert
        assert.equal(anonymous.status, 401)
        assert.equal(asUser.status, 403)
        assert.equal(asAdmin.status, 200)
        assert.ok(asAdmin.json.length >= 3)
        assert.equal(asAdmin.json.some(u => 'mot_de_passe' in u), false)
        assert.doesNotMatch(asAdmin.text, /\$2[aby]\$/)
    })

    test('PUT /users/:id : refuse la modification du compte d’un autre (403), rien ne change', async () => {
        // Arrange
        const before = await userRow(ids.other)

        // Act
        const res = await api('PUT', `/api/users/${ids.other}`, {
            cookie: cookies.user, body: { nom: 'PIRATÉ', prenom: 'X', email: 'tf-sec-other@test.local', role: 'admin' }
        })

        // Assert
        assert.equal(res.status, 403)
        const after = await userRow(ids.other)
        assert.equal(after.nom, before.nom)
        assert.equal(after.role, 'utilisateur')
    })

    test('PUT /users/:id : on peut modifier son compte mais PAS son rôle (pas d’auto-promotion)', async () => {
        // Arrange : « user » tente de se faire admin en modifiant son propre compte

        // Act
        const res = await api('PUT', `/api/users/${ids.user}`, {
            cookie: cookies.user, body: { nom: 'TFS-user-modifié', prenom: 'Test', email: 'tf-sec-user@test.local', role: 'admin' }
        })

        // Assert
        assert.equal(res.status, 200)
        const row = await userRow(ids.user)
        assert.equal(row.nom, 'TFS-user-modifié', 'le nom a bien été modifié')
        assert.equal(row.role, 'utilisateur', 'le rôle est inchangé')
    })

    test('PUT /users/:id : un administrateur peut changer un rôle valide, mais pas inventer un rôle', async () => {
        // Arrange : rien de plus

        // Act
        const valid = await api('PUT', `/api/users/${ids.other}`, {
            cookie: cookies.admin, body: { nom: 'TFS-other', prenom: 'Test', email: 'tf-sec-other@test.local', role: 'admin' }
        })
        const rolePromoted = (await userRow(ids.other)).role
        const invalid = await api('PUT', `/api/users/${ids.other}`, {
            cookie: cookies.admin, body: { nom: 'TFS-other', prenom: 'Test', email: 'tf-sec-other@test.local', role: 'superboss' }
        })

        // Assert
        assert.equal(valid.status, 200)
        assert.equal(rolePromoted, 'admin')
        assert.equal(invalid.status, 400)
        assert.equal((await userRow(ids.other)).role, 'admin', 'le rôle invalide n’a rien changé')
        await pdb.query("UPDATE utilisateurs SET role = 'utilisateur' WHERE id = ?", [ids.other])   // remet l'état d'origine
    })

    test('la route de test /users/pass/:pass n’existe plus (ne fabrique plus de hash)', async () => {
        // Arrange : rien à préparer

        // Act
        const res = await api('GET', '/api/users/pass/MonMotDePasse')

        // Assert
        assert.doesNotMatch(res.text, /^\$2[aby]\$/, 'la réponse n’est pas un hash bcrypt')
    })
})

// ---------- Connexion et session ----------

describe('Connexion — cookie et token', () => {
    test('la réponse ne contient pas le token, et le cookie est httpOnly + sameSite strict', async () => {
        // Arrange : rien de plus

        // Act
        const res = await login_('tf-sec-user@test.local')

        // Assert
        assert.equal(res.status, 200)
        assert.equal(res.json && 'token' in res.json, false, 'le token n’est pas lisible par JavaScript')
        assert.match(res.setCookie, /HttpOnly/i)
        assert.match(res.setCookie, /SameSite=Strict/i)
    })

    test('un token signé avec un autre secret est refusé (403)', async () => {
        // Arrange
        const forged = jwt.sign({ id: ids.user, email: 'x', role: 'admin' }, 'un-autre-secret', { expiresIn: '1h' })

        // Act
        const res = await api('GET', '/api/session', { cookie: `token=${forged}` })

        // Assert
        assert.equal(res.status, 403)
    })

    test('un token sans signature (alg: none) est refusé (403)', async () => {
        // Arrange : jeton fabriqué à la main, sans signature
        const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
        const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id: ids.user, email: 'x', role: 'admin' })}.`

        // Act
        const res = await api('GET', '/api/session', { cookie: `token=${unsigned}` })

        // Assert
        assert.equal(res.status, 403)
    })

    test('un token expiré est refusé (403)', async () => {
        // Arrange
        const { JWT_SECRET } = require('../../config/env')
        const expired = jwt.sign({ id: ids.user, email: 'x', role: 'utilisateur' }, JWT_SECRET, { expiresIn: -10 })

        // Act
        const res = await api('GET', '/api/session', { cookie: `token=${expired}` })

        // Assert
        assert.equal(res.status, 403)
    })
})

// ---------- CSRF : contrôle de l'origine ----------

describe('Anti-CSRF — requêtes qui modifient des données', () => {
    test('POST /api/loans depuis un site étranger : 403 et aucun emprunt créé', async () => {
        // Arrange : l'utilisateur est connecté (cookie valide) mais la requête vient d'un autre site
        const book = await createBook()

        // Act
        const res = await api('POST', '/api/loans', {
            cookie: cookies.user, origin: EVIL, body: { id_livre: book.id, date_retour_prevue: '2099-01-01' }
        })

        // Assert
        assert.equal(res.status, 403)
        assert.equal((await loansOfBook(book.id)).length, 0)
        assert.equal((await bookRow(book.id)).statut, 'disponible')
    })

    test('PUT /api/loans/:id/return depuis un site étranger : 403 et l’emprunt reste en cours', async () => {
        // Arrange : un emprunt en cours créé normalement
        const book = await createBook()
        const today = new Date()
        const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
        const created = await api('POST', '/api/loans', { cookie: cookies.user, body: { id_livre: book.id, date_retour_prevue: date } })
        assert.equal(created.status, 201, 'préparation : emprunt créé')

        // Act
        const res = await api('PUT', `/api/loans/${created.json.id_emprunt}/return`, { cookie: cookies.user, origin: EVIL })

        // Assert
        assert.equal(res.status, 403)
        assert.equal((await loansOfBook(book.id))[0].date_retour_effective, null)
    })

    test('la connexion depuis un site étranger est aussi refusée (login CSRF)', async () => {
        // Arrange : rien de plus

        // Act
        const res = await login_('tf-sec-user@test.local', PASSWORD, EVIL)

        // Assert
        assert.equal(res.status, 403)
        assert.equal(res.setCookie, '', 'aucun cookie posé')
    })

    test('la même requête depuis notre propre origine, ou une origine autorisée, passe', async () => {
        // Arrange
        const [b1, b2] = [await createBook(), await createBook()]
        const body = (book) => ({ id_livre: book.id, date_retour_prevue: '2099-01-01' })
        const soon = new Date(); soon.setDate(soon.getDate() + 5)
        const day = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`

        // Act
        const own = await api('POST', '/api/loans', { cookie: cookies.user, origin: baseUrl, body: { ...body(b1), date_retour_prevue: day } })
        const allowed = await api('POST', '/api/loans', { cookie: cookies.user, origin: allowedOrigins[0], body: { ...body(b2), date_retour_prevue: day } })

        // Assert
        assert.equal(own.status, 201)
        assert.equal(allowed.status, 201)
    })

    test('une requête de lecture (GET) n’est pas bloquée par le contrôle d’origine', async () => {
        // Arrange : rien de plus

        // Act
        const res = await api('GET', '/api/books', { origin: EVIL })

        // Assert
        assert.equal(res.status, 200)
    })
})

// ---------- En-têtes de sécurité (helmet) ----------

describe('En-têtes de sécurité (helmet)', () => {
    test('les réponses portent CSP, nosniff, anti-clickjacking et ne révèlent pas Express', async () => {
        // Arrange : rien à préparer

        // Act
        const res = await api('GET', '/api/books')

        // Assert
        assert.match(res.headers.get('content-security-policy'), /default-src 'self'/)
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
        assert.ok(res.headers.get('x-frame-options') || /frame-ancestors/.test(res.headers.get('content-security-policy')))
        assert.equal(res.headers.get('x-powered-by'), null)
    })
})
