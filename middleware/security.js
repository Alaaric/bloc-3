// Durcissement HTTP : en-têtes de sécurité (helmet) et protection CSRF par contrôle de l'origine.
const helmet = require('helmet')
const { allowedOrigins } = require('./../config/env')

// En-têtes de sécurité : CSP (limite l'impact d'un XSS), nosniff, anti-clickjacking, pas de X-Powered-By…
const securityHeaders = helmet({
    contentSecurityPolicy: {
        useDefaults: true,
        directives: {
            // Les couvertures de livres viennent d'URL saisies par l'administrateur (http ou https)
            'img-src': ["'self'", 'data:', 'https:', 'http:'],
            // Le site peut tourner en http (développement, soutenance) : ne pas forcer https sur les ressources
            'upgrade-insecure-requests': null
        }
    }
})

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS']

// Anti-CSRF : une requête qui MODIFIE des données (POST, PUT, DELETE…) venant d'un navigateur porte l'en-tête
// Origin ; s'il ne correspond ni à notre propre site ni à une origine autorisée, on refuse.
// Sans Origin (curl, tests, serveur à serveur) : pas un navigateur, donc pas de risque CSRF.
function createOriginGuard(allowed) {
    return function requireSameOrigin(req, res, next) {
        if (SAFE_METHODS.includes(req.method)) return next()
        const origin = req.get('origin')
        if (!origin) return next()
        const ownOrigin = `${req.protocol}://${req.get('host')}`
        if (origin === ownOrigin || allowed.includes(origin)) return next()
        res.status(403).json({ message: 'Origine non autorisée' })
    }
}

module.exports = { securityHeaders, createOriginGuard, requireSameOrigin: createOriginGuard(allowedOrigins) }
