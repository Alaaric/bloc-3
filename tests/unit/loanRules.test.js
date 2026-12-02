// Tests unitaires (TU) : règles métier des emprunts, sans base de données ni serveur.
// Lancer : npm run test:unit
// Convention : chaque test suit le schéma AAA (Arrange / Act / Assert).
const { test, describe } = require('node:test')
const assert = require('node:assert/strict')
const { MAX_LOAN_DAYS, formatDate, parseDate, startOfDay, validateReturnDate } = require('../../services/loanRules')

// Date locale : new Date(année, mois - 1, jour) pour rester indépendant du fuseau de la machine
const date = (y, m, d) => new Date(y, m - 1, d)
const today = date(2026, 12, 2)
const inDays = (n) => date(2026, 12, 2 + n)

describe('MAX_LOAN_DAYS', () => {
    test('la durée maximale d’un emprunt est de 30 jours (cahier des charges §2.3)', () => {
        // Arrange : rien à préparer, la constante est importée

        // Act
        const max = MAX_LOAN_DAYS

        // Assert
        assert.equal(max, 30)
    })
})

describe('formatDate', () => {
    test('formate en AAAA-MM-JJ avec des zéros devant', () => {
        // Arrange
        const earlyJanuary = date(2026, 1, 5)
        const endOfYear = date(2026, 12, 31)

        // Act
        const formattedJanuary = formatDate(earlyJanuary)
        const formattedEndOfYear = formatDate(endOfYear)

        // Assert
        assert.equal(formattedJanuary, '2026-01-05')
        assert.equal(formattedEndOfYear, '2026-12-31')
    })

    test('utilise le jour LOCAL (pas de décalage de fuseau comme toISOString)', () => {
        // Arrange : 00:30 le 2 décembre, toISOString() pourrait renvoyer le 1er selon le fuseau
        const justAfterMidnight = new Date(2026, 11, 2, 0, 30)

        // Act
        const formatted = formatDate(justAfterMidnight)

        // Assert
        assert.equal(formatted, '2026-12-02')
    })
})

describe('parseDate', () => {
    test('accepte une date valide et renvoie le bon jour', () => {
        // Arrange
        const input = '2026-12-25'

        // Act
        const parsed = parseDate(input)

        // Assert
        assert.equal(parsed.getFullYear(), 2026)
        assert.equal(parsed.getMonth(), 11)
        assert.equal(parsed.getDate(), 25)
    })

    test('accepte le 29 février d’une année bissextile', () => {
        // Arrange
        const leapDay = '2028-02-29'

        // Act
        const parsed = parseDate(leapDay)

        // Assert
        assert.ok(parsed)
    })

    test('refuse une date qui n’existe pas', () => {
        // Arrange
        const impossibleDates = [
            '2026-02-31',
            '2027-02-29',   // 2027 n'est pas bissextile
            '2026-13-01',
            '2026-00-10'
        ]

        // Act
        const results = impossibleDates.map(parseDate)

        // Assert
        results.forEach((result, i) => assert.equal(result, null, `"${impossibleDates[i]}" devrait être refusé`))
    })

    test('refuse un format incorrect', () => {
        // Arrange
        const badFormats = ['', '02/12/2026', '2026-1-5', '2026-12-02T10:00:00Z', ' 2026-12-02', 'demain']

        // Act
        const results = badFormats.map(parseDate)

        // Assert
        results.forEach((result, i) => assert.equal(result, null, `"${badFormats[i]}" devrait être refusé`))
    })

    test('refuse ce qui n’est pas une chaîne', () => {
        // Arrange
        const notStrings = [undefined, null, 20261202, {}, [], true]

        // Act
        const results = notStrings.map(parseDate)

        // Assert
        results.forEach(result => assert.equal(result, null))
    })

    test('est cohérente avec formatDate (aller-retour)', () => {
        // Arrange
        const input = '2026-07-14'

        // Act
        const roundTrip = formatDate(parseDate(input))

        // Assert
        assert.equal(roundTrip, input)
    })
})

describe('startOfDay', () => {
    test('ramène une date à minuit, le même jour', () => {
        // Arrange
        const afternoon = new Date(2026, 11, 2, 17, 45, 30)

        // Act
        const result = startOfDay(afternoon)

        // Assert
        assert.equal(formatDate(result), '2026-12-02')
        assert.equal(result.getHours(), 0)
        assert.equal(result.getMinutes(), 0)
    })
})

describe('validateReturnDate (règle des 30 jours)', () => {
    test('accepte le retour le jour même (limite basse)', () => {
        // Arrange
        const returnDate = inDays(0)

        // Act
        const error = validateReturnDate(returnDate, today)

        // Assert
        assert.equal(error, null)
    })

    test('accepte un retour dans 1, 15 et 30 jours (limite haute incluse)', () => {
        // Arrange
        const offsets = [1, 15, 30]

        // Act
        const errors = offsets.map(n => validateReturnDate(inDays(n), today))

        // Assert
        errors.forEach((error, i) => assert.equal(error, null, `+${offsets[i]} jours`))
    })

    test('refuse un retour à 31 jours (juste au-dessus de la limite)', () => {
        // Arrange
        const returnDate = inDays(31)

        // Act
        const error = validateReturnDate(returnDate, today)

        // Assert
        assert.equal(error, 'Un emprunt est limité à 30 jours')
    })

    test('refuse un retour très lointain', () => {
        // Arrange
        const returnDate = inDays(365)

        // Act
        const error = validateReturnDate(returnDate, today)

        // Assert
        assert.match(error, /limité à 30 jours/)
    })

    test('refuse un retour dans le passé (hier)', () => {
        // Arrange
        const yesterday = inDays(-1)

        // Act
        const error = validateReturnDate(yesterday, today)

        // Assert
        assert.equal(error, 'La date de retour prévue ne peut pas être dans le passé')
    })

    test('ignore l’heure : « maintenant » à 23h59 accepte encore la date du jour', () => {
        // Arrange
        const lateEvening = new Date(2026, 11, 2, 23, 59)
        const returnDate = inDays(0)

        // Act
        const error = validateReturnDate(returnDate, lateEvening)

        // Assert
        assert.equal(error, null)
    })

    test('le calcul reste juste à travers un changement d’heure (jours de 23 h / 25 h)', () => {
        // Arrange : 2026, passage à l'heure d'hiver le 25 octobre (Europe) ; le test vaut dans tout fuseau
        const start = date(2026, 10, 10)
        const exactlyThirtyDays = date(2026, 11, 9)
        const thirtyOneDays = date(2026, 11, 10)

        // Act
        const errorAtLimit = validateReturnDate(exactlyThirtyDays, start)
        const errorAboveLimit = validateReturnDate(thirtyOneDays, start)

        // Assert
        assert.equal(errorAtLimit, null)
        assert.equal(errorAboveLimit, 'Un emprunt est limité à 30 jours')
    })

    test('le calcul reste juste à travers la fin d’année et un 29 février', () => {
        // Arrange
        const endOfYearStart = date(2026, 12, 2)
        const leapYearStart = date(2028, 1, 31)

        // Act
        const overNewYear = validateReturnDate(date(2027, 1, 1), endOfYearStart)         // +30
        const throughLeapDay = validateReturnDate(date(2028, 3, 1), leapYearStart)       // +30, 29 février compris
        const pastLeapDay = validateReturnDate(date(2028, 3, 2), leapYearStart)          // +31

        // Assert
        assert.equal(overNewYear, null)
        assert.equal(throughLeapDay, null)
        assert.ok(pastLeapDay)
    })
})
