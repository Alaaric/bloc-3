import React, { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import './../styles/sidebar.css'
import './../styles/loans.css'
import { useLateLoansCount } from './../hooks/useLateLoansCount'
const base = import.meta.env.VITE_BASE_URL || '/'

const Sidebar = ({userT}) => {
    const [user, setUser] = useState(null);
    const location = useLocation();

    // Rappel des livres en retard, affiché sur toutes les pages (rechargé à chaque changement de page)
    const lateCount = useLateLoansCount(Boolean(user?.role), location.pathname)

    useEffect(() => {
        fetch(base+'api/session', {
            credentials: 'include'
        })
        .then(response => {
            if(response.status === 200) return response.json()
            else throw new Error("Account not found")
        })
        .then(data => {
            console.log(data)
            setUser(data.user)
        })
            .catch(error => setUser(null))
    }, [])
    useEffect(() => {
        console.log(userT)
        fetch(base+'api/session', {
            credentials: 'include'
        })
            .then(response => {
                if(response.status === 200) return response.json()
                else throw new Error("Account not found")
            })
            .then(data => setUser(data.user))
            .catch(error => setUser(null))
    }, [userT])

    const handleLogout = () => {
        fetch(base+'api/logout', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include'
        })
            .then(() => {
                setUser(null);
                window.location.href = '/';
            })
    }

    return (
        <nav id="sidebar">
            <ul>
                {user?.role ? (
                    <>
                        <li>Bonjour {user.email}</li>
                        <li style={{textAlign: 'right'}}><i>{user.role}</i></li>
                        <li><Link to="/books">Voir la liste des livres</Link></li>
                        <li><Link to="/loans">Mes emprunts</Link></li>
                        {lateCount > 0 && (
                            <li role="alert">
                                <Link to="/loans" className="sidebar-late">
                                    ⚠ {lateCount} livre{lateCount > 1 ? 's' : ''} en retard
                                </Link>
                            </li>
                        )}
                        <li><Link to="/profile">Mon profil</Link></li>
                        <li><button onClick={handleLogout}>Déconnexion</button></li>
                    </>
                ) : (
                    <>
                        <li><Link to="/login">Connexion</Link></li>
                        <li><Link to="/register">Inscription</Link></li>
                    </>
                )}
            </ul>
        </nav>
    )
}

export default Sidebar