import React from 'react'
import { Link } from 'react-router-dom'

const NotFound = () => (
    <div className="container">
        <h2>Page introuvable (404)</h2>
        <p>La page que vous cherchez n'existe pas ou n'est pas encore disponible.</p>
        <p><Link to="/books">Voir la liste des livres</Link></p>
    </div>
)

export default NotFound
