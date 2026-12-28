import express from "express"
import bcrypt from "bcrypt"
import jwt from "jsonwebtoken"
import dotenv from "dotenv"
import pool from "../db.js"
import { authenticate } from "../middleware/auth.js"

dotenv.config()


const router = express.Router()


const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COOKIE_NAME = "token"

const cookieOptions = {
    'httpOnly' : true,
    'sameSite': process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    'secure' : process.env.NODE_ENV === 'production',
    'maxAge' : 1*24*60*60*1000,
    'path' : '/'
}

const signToken = (user) => {
    return jwt.sign(
        {id: user.id, email: user.email, role: user.role, name: user.name},
        process.env.JWT_SECRET,
        {expiresIn: process.env.JWT_EXPIRES_IN || '1d'}
    )
}



router.post('/signup', async(req, res)=>{
    try {
        const {name, email, password, role} = req.body

        if(!name || !email || !password || !role){
            return res.status(400).json({message : "Name, email and password are required"})
        }

        if(!EMAIL_REGEX.test(email)){
            return res.status(400).json({message : "Email address is not proper"})
        }

        if(password.length < 6){
            return res.status(400).json({message: "password should be atleast 6 character long"})
        }

        // if(!role.includes("member") || !role.includes("admin")){
        //     return res.status(400).json({message: "invalid role"})
        // }

        const existing = await pool.query(`select id from users where email = $1`, [email])
        if(existing.rowCount > 0){
            return res.status(409).json({message: "Email already exists"})
        }

        const hashpassword = await bcrypt.hash(password, 10)

        const result = await pool.query(`INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role`, [name, email, hashpassword, role])
        const user = result.rows[0]

        const token = signToken(user)

        res.cookie(COOKIE_NAME, token, cookieOptions)
        res.status(201).json({user, message: "user signed up successfully"})


    } catch (error) {
        console.error(error)
        res.status(500).json({message : "Server error"})
    }
})



router.post('/login', async(req, res)=>{
    try {
       const {email, password} = req.body
       
       if(!email || !password){
        return res.status(400).json({message: "email and password required"})
       }

       const existing = await pool.query(`select * from users where email = $1`, [email])
       if(existing.rowCount === 0){
        return res.status(401).json({message: "wrong email or password"})
       }

       const user = existing.rows[0]
       const ok = await bcrypt.compare(password, user.password)
       if(!ok){
        return res.status(401).json({message: "wrong email or password"})
       }

       const token = signToken(user)

       res.cookie(COOKIE_NAME, token, cookieOptions)
       res.status(200).json({user : {id : user.id, email : user.email, name : user.name, role : user.role}, message: "logged in successfully"})


    } catch (error) {
        console.error(error)
        res.status(500).json({message: "server error"})
    }
})

router.post('/logout', async(req, res)=>{
    res.clearCookie(COOKIE_NAME, {...cookieOptions, maxAge: undefined})
    res.json({message: "logged out successfully"})
})

router.get('/me', authenticate, async(req,res)=>{
    try {
        const result = await pool.query(`select id, name, role, email from users where id = $1`, [req.user.id])
        if(result.rowCount == 0){
            res.clearCookie(COOKIE_NAME, {...cookieOptions, maxAge: undefined})
            return res.status(500).json({message: "user does not exists"})
        }
        res.status(200).json({user : result.rows[0]})
    } catch (error) {
        console.error(error)
        res.status(500).json({message : "server error"})
    }
})


export default router