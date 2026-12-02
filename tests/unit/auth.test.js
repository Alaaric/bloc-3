// Tests unitaires (TU) des middlewares d'authentification et d'autorisation : fausses req/res, sans serveur ni base.
// Lancer : npm run test:unit
// Convention : AAA (Arrange / Act / Assert).
const { test, describe } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const { JWT_SECRET } = require('../../config/env')
const {
    authenticateToken, requireRole, requireSelfOrAdmin, signToken, authCookieOptions
} = require('../../middleware/auth')

// Exécute un middleware avec de fausses req/res et renvoie ce qu'il a fait : { status, body, nextCalled, req }
function run(middleware, req) {
    return new Promise((resolve) => {
        const result = { status: null, body: null, nextCalled: false, req }
        const done = () => resolve(result)
        const res = {
            sendStatus(code) { result.status = code; done() },
            status(code) { result.status = code; return this },
            json(body) { result.body = body; done() }
        }
        middleware(req, res, () => { result.nextCalled = true; done() })
    })
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const user = { id: 7, email: 'marc@test.local', role: 'utilisateur' }

describe('authenticateToken', () => {
    test('sans cookie : 401, la requête n’avance pas', async () => {
        // Arrange
        const req = { cookies: {} }

        // Act
        const result = await run(authenticateToken, req)

        // Assert
        assert.equal(result.status, 401)
        assert.equal(result.nextCalled, false)
    })

    test('sans cookie-parser (req.cookies absent) : 401, pas de plantage', async () => {
        // Arrange
        const req = {}

        // Act
        const result = await run(authenticateToken, req)

        // Assert
        assert.equal(result.status, 401)
    })

    test('token valide : place l’utilisateur dans req.user et laisse passer', async () => {
        // Arrange
        const req = { cookies: { token: signToken(user) } }

        // Act
        const result = await run(authenticateToken, req)

        // Assert
        assert.equal(result.nextCalled, true)
        assert.equal(req.user.id, 7)
        assert.equal(req.user.email, 'marc@test.local')
        assert.equal(req.user.role, 'utilisateur')
    })

    test('token signé avec un autre secret : 403', async () => {
        // Arrange
        const req = { cookies: { token: jwt.sign(user, 'un-autre-secret') } }

        // Act
        const result = await run(authenticateToken, req)

        // Assert
        assert.equal(result.status, 403)
        assert.equal(result.nextCalled, false)
    })

    test('token expiré : 403', async () => {
        // Arrange
        const req = { cookies: { token: jwt.sign(user, JWT_SECRET, { expiresIn: -10 }) } }

        // Act
        const result = await run(authenticateToken, req)

        // Assert
        assert.equal(result.status, 403)
    })

    test('token sans signature (alg: none) : 403', async () => {
        // Arrange
        const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...user, role: 'admin' })}.`
        const req = { cookies: { token: unsigned } }

        // Act
        const result = await run(authenticateToken, req)

        // Assert
        assert.equal(result.status, 403)
        assert.equal(result.nextCalled, false)
    })

    test('token signé avec le BON secret mais un autre algorithme (HS512) : 403 (algorithme imposé : HS256)', async () => {
        // Arrange
        const req = { cookies: { token: jwt.sign(user, JWT_SECRET, { algorithm: 'HS512' }) } }

        // Act
        const result = await run(authenticateToken, req)

        // Assert
        assert.equal(result.status, 403)
        assert.equal(result.nextCalled, false)
    })

    test('texte quelconque à la place d’un token : 403', async () => {
        // Arrange
        const req = { cookies: { token: 'pas-un-jwt' } }

        // Act
        const result = await run(authenticateToken, req)

        // Assert
        assert.equal(result.status, 403)
    })
})

describe('requireRole', () => {
    test('laisse passer un rôle autorisé', async () => {
        // Arrange
        const req = { user: { id: 1, role: 'admin' } }

        // Act
        const result = await run(requireRole('admin'), req)

        // Assert
        assert.equal(result.nextCalled, true)
    })

    test('refuse un autre rôle : 403 et message JSON', async () => {
        // Arrange
        const req = { user: { id: 1, role: 'utilisateur' } }

        // Act
        const result = await run(requireRole('admin'), req)

        // Assert
        assert.equal(result.status, 403)
        assert.deepEqual(result.body, { message: 'Accès interdit' })
        assert.equal(result.nextCalled, false)
    })

    test('refuse quand aucun utilisateur n’est authentifié (middleware placé trop tôt)', async () => {
        // Arrange
        const req = {}

        // Act
        const result = await run(requireRole('admin'), req)

        // Assert
        assert.equal(result.status, 403)
    })

    test('accepte plusieurs rôles', async () => {
        // Arrange
        const middleware = requireRole('admin', 'bibliothecaire')

        // Act
        const librarian = await run(middleware, { user: { role: 'bibliothecaire' } })
        const member = await run(middleware, { user: { role: 'utilisateur' } })

        // Assert
        assert.equal(librarian.nextCalled, true)
        assert.equal(member.status, 403)
    })
})

describe('requireSelfOrAdmin', () => {
    test('un utilisateur accède à son propre compte (id numérique du token, texte dans l’URL)', async () => {
        // Arrange
        const req = { user: { id: 7, role: 'utilisateur' }, params: { id: '7' } }

        // Act
        const result = await run(requireSelfOrAdmin(), req)

        // Assert
        assert.equal(result.nextCalled, true)
    })

    test('un utilisateur n’accède pas au compte d’un autre : 403', async () => {
        // Arrange
        const req = { user: { id: 7, role: 'utilisateur' }, params: { id: '8' } }

        // Act
        const result = await run(requireSelfOrAdmin(), req)

        // Assert
        assert.equal(result.status, 403)
        assert.equal(result.nextCalled, false)
    })

    test('un administrateur accède à tous les comptes', async () => {
        // Arrange
        const req = { user: { id: 1, role: 'admin' }, params: { id: '8' } }

        // Act
        const result = await run(requireSelfOrAdmin(), req)

        // Assert
        assert.equal(result.nextCalled, true)
    })

    test('« 7abc » n’est pas confondu avec 7', async () => {
        // Arrange
        const req = { user: { id: 7, role: 'utilisateur' }, params: { id: '7abc' } }

        // Act
        const result = await run(requireSelfOrAdmin(), req)

        // Assert
        assert.equal(result.status, 403)
    })

    test('le nom du paramètre de route est configurable', async () => {
        // Arrange
        const req = { user: { id: 7, role: 'utilisateur' }, params: { userId: '7' } }

        // Act
        const result = await run(requireSelfOrAdmin('userId'), req)

        // Assert
        assert.equal(result.nextCalled, true)
    })

    test('sans utilisateur authentifié : 403', async () => {
        // Arrange
        const req = { params: { id: '7' } }

        // Act
        const result = await run(requireSelfOrAdmin(), req)

        // Assert
        assert.equal(result.status, 403)
    })
})

describe('signToken et cookie', () => {
    test('le token contient id, e-mail et rôle, jamais le mot de passe, et expire dans 2 h', () => {
        // Arrange
        const account = { id: 7, email: 'marc@test.local', role: 'utilisateur', mot_de_passe: '$2b$10$hash', nom: 'Marc' }

        // Act
        const payload = jwt.verify(signToken(account), JWT_SECRET)

        // Assert
        assert.equal(payload.id, 7)
        assert.equal(payload.email, 'marc@test.local')
        assert.equal(payload.role, 'utilisateur')
        assert.equal('mot_de_passe' in payload, false)
        assert.equal('nom' in payload, false)
        assert.equal(payload.exp - payload.iat, 2 * 60 * 60)
    })

    test('le cookie de session est httpOnly et sameSite strict', () => {
        // Arrange : options exportées

        // Act
        const options = authCookieOptions

        // Assert
        assert.equal(options.httpOnly, true)
        assert.equal(options.sameSite, 'strict')
    })
})
