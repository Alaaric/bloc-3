const express = require('express')
const bodyParser = require('body-parser')
const booksrouter = require('./router/books')
const usersRouter = require('./router/users')
const loansRouter = require('./router/loans')
const cors = require('cors')
const path = require('path')
const cookieParser = require('cookie-parser')
const db = require('./services/database')
const { allowedOrigins } = require('./config/env')
const { authenticateToken, authCookieOptions } = require('./middleware/auth')
const { securityHeaders, requireSameOrigin } = require('./middleware/security')

const corsOptions = {
    origin: allowedOrigins,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
    optionsSuccessStatus: 204
}

const router = express.Router()
router.use(securityHeaders);                      // en-têtes de sécurité (helmet) sur toutes les réponses
router.use(bodyParser.json({ limit: '100kb' }));  // corps JSON limité (anti-abus)
router.use(cors(corsOptions));
router.use(cookieParser());
router.use(requireSameOrigin);                    // anti-CSRF : refuse les écritures venant d'un site étranger
router.use('/api/books', booksrouter);
router.use('/api/users', usersRouter);
router.use('/api/loans', authenticateToken, loansRouter);

router.post('/api/logout', (req, res) => {
    res.clearCookie('token', authCookieOptions);
    res.json({ message: 'Déconnexion réussie' });
});

router.get('/api/session', authenticateToken, (req, res) => {
    if (req?.user) {
        res.json({ user: req.user });
    } else {
        res.status(401).json({ message: 'Non authentifié' });
    }
});

router.get('/api/statistics', (req, res, next) => {
    const totalBooksQuery = 'SELECT COUNT(*) AS total_books FROM livres';
    const totalUsersQuery = 'SELECT COUNT(*) AS total_users FROM utilisateurs';

    db.query(totalBooksQuery, (err, booksResult) => {
        if (err) return next(err);
        db.query(totalUsersQuery, (err, usersResult) => {
            if (err) return next(err);
            res.json({
                total_books: booksResult[0].total_books,
                total_users: usersResult[0].total_users
            });
        });
    });
});

router.use('/', express.static(path.join(__dirname, "./webpub")))
router.use(express.static(path.join(__dirname, "./webpub")))
router.use('/*', (_, res) => {
    res.sendFile(
        path.join(__dirname, "./webpub/index.html")
    );
})
router.get("*", (_, res) => {
    res.sendFile(
        path.join(__dirname, "./webpub/index.html")
    );
});

// Gestionnaire d'erreurs central : toute erreur transmise par next(err) arrive ici.
// Le serveur ne plante plus et le détail technique (SQL, pile) n'est jamais renvoyé au client.
router.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    // JSON invalide envoyé par le client (body-parser) : erreur 4xx, pas une panne serveur
    const status = err.status >= 400 && err.status < 500 ? err.status : 500
    if (status === 500) console.error('Erreur serveur :', err)
    const message = status === 500 ? 'Erreur serveur' : 'Requête invalide'
    res.status(status).json({ message, errors: [message] })
})

module.exports = router;