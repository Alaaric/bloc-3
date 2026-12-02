// Erreurs métier : lancées par les services, converties en réponse HTTP par le router.
// Un service ne connaît ni req ni res : il signale un problème avec un statut explicite.

class AppError extends Error {
    constructor(message, status) {
        super(message)
        this.name = this.constructor.name
        this.status = status
    }
}

class ValidationError extends AppError {
    constructor(message) { super(message, 400) }
}

class ForbiddenError extends AppError {
    constructor(message) { super(message, 403) }
}

class NotFoundError extends AppError {
    constructor(message) { super(message, 404) }
}

class ConflictError extends AppError {
    constructor(message) { super(message, 409) }
}

module.exports = { AppError, ValidationError, ForbiddenError, NotFoundError, ConflictError }
