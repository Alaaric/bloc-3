const mysql = require('mysql2')

// Pool de connexions : permet à chaque requête d'avoir sa propre connexion
// (indispensable pour les transactions). db.query(...) fonctionne comme avant.
const db = mysql.createPool({
    host: 'localhost',
    user: 'libr',
    password: 'NIEN97BF21OZEFJOZEO',
    database: 'library',
    connectionLimit: 10
})

db.getConnection((err, connection) => {
    if (err) {
        throw err
    }
    console.log('Database Connected !')
    connection.release()
})

module.exports = db
