// Authentification et autorisation : un seul endroit pour toute l'API (avant : copié dans server.js et users.js).
const jwt = require('jsonwebtoken')
const { JWT_SECRET, cookieSecure } = require('./../config/env')

const forbidden = (res) => res.status(403).json({ message: 'Accès interdit' })

// Vérifie le JWT du cookie et place l'utilisateur dans req.user : 401 sans token, 403 si token invalide ou expiré
function authenticateToken(req, res, next) {
    const token = req.cookies && req.cookies.token
    if (!token) return res.sendStatus(401)

    // Algorithme imposé : refuse les tokens « alg: none » ou signés autrement
    jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }, (err, user) => {
        if (err) return res.sendStatus(403)
        req.user = user
        next()
    })
}

// À placer APRÈS authenticateToken : n'autorise que les rôles listés (ex. requireRole('admin'))
const requireRole = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return forbidden(res)
    next()
}

// À placer APRÈS authenticateToken : un utilisateur n'accède qu'à SON compte (identifiant de la route), un admin à tous
const requireSelfOrAdmin = (param = 'id') => (req, res, next) => {
    if (req.user && (req.user.role === 'admin' || String(req.user.id) === String(req.params[param]))) return next()
    forbidden(res)
}

function signToken(user) {
    return jwt.sign({ id: user.id, email: user.email, role: user.role }, JWT_SECRET, { expiresIn: '2h' })
}

// httpOnly : illisible par JavaScript (XSS) ; sameSite strict : jamais envoyé depuis un autre site (CSRF)
const authCookieOptions = { httpOnly: true, secure: cookieSecure, sameSite: 'strict' }

module.exports = { authenticateToken, requireRole, requireSelfOrAdmin, signToken, authCookieOptions }
