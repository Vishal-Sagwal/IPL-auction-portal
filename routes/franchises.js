import express from "express"
import dotenv from "dotenv"
import pool from "../db.js"
import { authenticate, requireAdmin } from "../middleware/auth.js"

dotenv.config()


const router = express.Router()

router.use(authenticate)

const SORTABLE = new Set(['id', 'name', 'owner', 'coach', 'budget', 'created_at']);

router.get('/', async(req, res)=>{
    try {
        const {search, owner, name, sortBy, order, page, limit} = req.query;
        const values = []
        const where = []

        if(search && search.trim()){
            values.push(`%${search.trim()}%`)
            where.push(`(name ILIKE $${values.length} OR team ILIKE $${values.length})`)
        }
        if(owner && owner.trim()){
            values.push(owner.trim())
            where.push(`owner=$${values.length}`)
        }
        if(name && name.trim()){
            values.push(name.trim())
            where.push(`name=$${values.length}`)
        }

        const whereSql = where.length? `WHERE ${where.join(' AND ')}` : ''
        const sortColumn = SORTABLE.has(sortBy)? sortBy : 'id';
        const sortOrder = order && order.toLowerCase() === 'desc' ? 'DESC' : 'ASC'

        const pageNum = parseInt(page)
        const limitNum = parseInt(limit)
        const offset = (pageNum - 1)*limitNum

        const countRes = await pool.query(`SELECT COUNT(*) FROM franchises ${whereSql}`, values)
        const total = parseInt(countRes.rows[0].count)

        const dataValues = [...values, limitNum, offset]
        const limitPlaceholder = `$${dataValues.length-1}`
        const offsetPlaceholder = `$${dataValues.length}`

        const result = await pool.query(`SELECT * FROM franchises ${whereSql} 
            ORDER BY ${sortColumn} ${sortOrder} 
            LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`, 
            dataValues)
        res.status(200).json({
            franchises : result.rows,
            pagination : {
                total,
                page : pageNum,
                limit : limitNum,
                totalPages : Math.ceil(total/limitNum) || 1
            }
        })

    } catch (error) {
        console.error(error)
        res.status(500).json({message: "server error"})
    }
})


router.get('/:id', async(req, res)=> {
    try {
        const id = parseInt(req.params.id)
        if(!id){
            return res.status(400).json({message: "must send the id"})
        }
        const result = await pool.query(`SELECT * from franchises where id = $1`, [id])
        if(result.rowCount === 0){
            return res.status(404).json({message: "such franchise does not exist"})
        }
        res.status(200).json({franchise : result.rows[0], message: "franchise fetched successfully"})
    } catch (error) {
        console.error(error)
        res.status(500).json({message: "server error"})
    }
})


router.post('/', requireAdmin, async(req, res)=>{
    try {
        const {name, owner, coach, budget} = req.body
        if(!name || !owner || !coach || !budget){
            return res.status(400).json({message: "name, owner, coach, budget are required"})
        }
        const b = Number(budget)

        if(b<0){
            return res.status(500).json({message: "budget can not be negative"})
        }

        const result = await pool.query(`INSERT INTO franchises (name, owner, coach, budget, remaining_budget) VALUES ($1, $2, $3, $4, $5) RETURNING *`, [name.trim(), owner.trim(), coach.trim(), b, b])
        res.status(201).json({franchise: result.rows[0], message: "franchise created successfully"})
    } catch (error) {
        console.error(error)
        res.status(500).json({message: "server error"})
    }
})



router.put('/:id', requireAdmin, async(req, res)=>{
    try {
       const id = parseInt(req.params.id)
       if(!id){
        return res.status(400).json({message: "Id is required"})
       }
       const {name, owner, coach, budget} = req.body
        if(!name || !owner || !coach || !budget){
            return res.status(400).json({message: "name, owner, coach, budget are required"})
        }
        const b = Number(budget)

        if(b<0){
            return res.status(500).json({message: "budget can not be negative"})
        }

        const result = await pool.query(`UPDATE franchises SET name=$1, owner=$2, coach=$3, budget=$4, remaining_budget=$5 WHERE id=$6 RETURNING *`,
            [name.trim(), owner.trim(), coach.trim(), b, b, id]
        )
        if(result.rowCount === 0){
            return res.status(404).json({message: "franchise not found"})
        }
        res.status(200).json({franchise: result.rows[0], message: "franchise Updated successfully"})
    } catch (error) {
       console.error(error)
       res.status(500).json({message: "server error"}) 
    }
})


router.delete('/:id', requireAdmin, async(req, res)=>{
    try {
        const id = parseInt(req.params.id)
        if(!id){
        return res.status(400).json({message: "Id is required"})
        }
        const result = await pool.query(`DELETE FROM franchises WHERE id=$1`, [id])
        if(result.rowCount === 0){
            return res.status(404).json({message: "franchise not found"})
        }
        res.status(200).json({message: "Deleted successfully"})
    } catch (error) {
        console.error(error)
        res.status(500).json({message: "server error"})
    }
})




export default router