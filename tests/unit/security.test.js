// Tests unitaires (TU) du contrôle d'origine anti-CSRF : fausses req/res, sans serveur.
// Lancer : npm run test:unit
// Convention : AAA (Arrange / Act / Assert).
const { test, describe } = require('node:test')
const assert = require('node:assert/strict')
const { createOriginGuard } = require('../../middleware/security')

const guard = createOriginGuard(['https://exam.test'])

// Exécute le garde avec une fausse requête : { status, body, nextCalled }
function run(method, origin) {
    const headers = { host: 'monsite.test', ...(origin !== undefined ? { origin } : {}) }
    const req = { method, protocol: 'http', get: (name) => headers[name.toLowerCase()] }
    const result = { status: null, body: null, nextCalled: false }
    const res = {
        status(code) { result.status = code; return this },
        json(body) { result.body = body }
    }
    guard(req, res, () => { result.nextCalled = true })
    return result
}

describe('createOriginGuard (anti-CSRF)', () => {
    test('laisse passer les requêtes de lecture, même depuis un site étranger', () => {
        // Arrange
        const methods = ['GET', 'HEAD', 'OPTIONS']

        // Act
        const results = methods.map(method => run(method, 'https://evil.example'))

        // Assert
        results.forEach(result => assert.equal(result.nextCalled, true))
    })

    test('laisse passer une écriture sans en-tête Origin (curl, tests, serveur à serveur)', () => {
        // Arrange : pas d'Origin

        // Act
        const result = run('POST', undefined)

        // Assert
        assert.equal(result.nextCalled, true)
    })

    test('laisse passer une écriture venant de notre propre origine', () => {
        // Arrange : le site tourne sur http://monsite.test

        // Act
        const result = run('POST', 'http://monsite.test')

        // Assert
        assert.equal(result.nextCalled, true)
    })

    test('laisse passer une écriture venant d’une origine autorisée par la configuration', () => {
        // Arrange : https://exam.test est dans la liste

        // Act
        const result = run('PUT', 'https://exam.test')

        // Assert
        assert.equal(result.nextCalled, true)
    })

    test('refuse POST, PUT, PATCH et DELETE depuis un site étranger : 403', () => {
        // Arrange
        const methods = ['POST', 'PUT', 'PATCH', 'DELETE']

        // Act
        const results = methods.map(method => run(method, 'https://evil.example'))

        // Assert
        results.forEach(result => {
            assert.equal(result.status, 403)
            assert.deepEqual(result.body, { message: 'Origine non autorisée' })
            assert.equal(result.nextCalled, false)
        })
    })

    test('refuse une origine « null » (page sandboxée ou fichier local)', () => {
        // Arrange : certaines attaques passent par un iframe sandboxé dont l'origine est la chaîne "null"

        // Act
        const result = run('POST', 'null')

        // Assert
        assert.equal(result.status, 403)
    })

    test('refuse une origine qui ressemble à la nôtre mais n’est pas identique', () => {
        // Arrange
        const lookalikes = ['http://monsite.test.evil.example', 'https://monsite.test', 'http://monsite.test:8080']

        // Act
        const results = lookalikes.map(origin => run('POST', origin))

        // Assert
        results.forEach((result, i) => assert.equal(result.status, 403, lookalikes[i]))
    })
})
