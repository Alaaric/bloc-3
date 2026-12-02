const mysql = require('mysql2')
const { db: dbConfig } = require('./../config/env')

// Pool de connexions : permet à chaque requête d'avoir sa propre connexion
// (indispensable pour les transactions). db.query(...) fonctionne comme avant.
// Les identifiants viennent du fichier .env (plus de mot de passe dans le code).
const db = mysql.createPool({
    host: dbConfig.host,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database,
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
