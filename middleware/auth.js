import jwt from 'jsonwebtoken'
import dotenv from 'dotenv'

dotenv.config()


export function authenticate(req, res, next) {
    const token = req.cookies?.token
    if(!token){
        res.status(401).json({message : "token got expired"})
    }

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET)
        req.user = payload
        next()
    } catch (error) {
        console.error(error)
        res.status(500).json({message: "server error"})
    }

}


export function requireAdmin(req, res, next){
    try {
        const user = req.user
        if(user.role !== "admin"){
            res.status(403).json({message : "only admin can access"})
        }
        next()
    } catch (error) {
        console.error(error)
        res.status(500).json({message: "server error"})
    }
}