// Exécute `work(connection)` dans une transaction : commit si tout va bien,
// rollback puis relance de l'erreur sinon. La connexion est toujours rendue au pool.
const db = require('./../services/database').promise()

async function withTransaction(work) {
    const connection = await db.getConnection()
    try {
        await connection.beginTransaction()
        const result = await work(connection)
        await connection.commit()
        return result
    } catch (err) {
        await connection.rollback()
        throw err
    } finally {
        connection.release()
    }
}

module.exports = { withTransaction }
