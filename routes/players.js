import express from "express"
import dotenv from "dotenv"
import pool from "../db.js"
import { authenticate, requireAdmin } from "../middleware/auth.js"

dotenv.config()


const router = express.Router()

router.use(authenticate)

// const SORTABLE = new Set(['id', 'name', 'role', 'team', 'matches', 'runs', 'wickets', 'created_at']);

// router.get('/', async(req, res)=>{
//     try {
//         const {search, role, team, sortBy, order, page, limit} = req.query;
//         const values = []
//         const where = []

//         if(search && search.trim()){
//             values.push(`%${search.trim()}%`)
//             where.push(`(name ILIKE $${values.length} OR team ILIKE $${values.length})`)
//         }
//         if(role && role.trim()){
//             values.push(role.trim())
//             where.push(`role=$${values.length}`)
//         }
//         if(team && team.trim()){
//             values.push(team.trim())
//             where.push(`team=$${values.length}`)
//         }

//         const whereSql = where.length? `WHERE ${where.join(' AND ')}` : ''
//         const sortColumn = SORTABLE.has(sortBy)? sortBy : 'id';
//         const sortOrder = order && order.toLowerCase() === 'desc' ? 'DESC' : 'ASC'

//         const pageNum = parseInt(page)
//         const limitNum = parseInt(limit)
//         const offset = (pageNum - 1)*limitNum

//         const countRes = await pool.query(`SELECT COUNT(*) FROM players ${whereSql}`, values)
//         const total = parseInt(countRes.rows[0].count)

//         const dataValues = [...values, limitNum, offset]
//         const limitPlaceholder = `$${dataValues.length-1}`
//         const offsetPlaceholder = `$${dataValues.length}`

//         const result = await pool.query(`SELECT * FROM players ${whereSql} 
//             ORDER BY ${sortColumn} ${sortOrder} 
//             LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`, 
//             dataValues)
//         res.status(200).json({
//             player : result.rows,
//             pagination : {
//                 total,
//                 page : pageNum,
//                 limit : limitNum,
//                 totalPages : Math.ceil(total/limitNum) || 1
//             }
//         })

//     } catch (error) {
//         console.error(error)
//         res.status(500).json({message: "server error"})
//     }
// })

const SORTABLE = new Map([
  ["id", "p.id"],
  ["name", "p.name"],
  ["role", "p.role"],
  ["team", "p.team"],
  ["matches", "p.matches"],
  ["runs", "p.runs"],
  ["wickets", "p.wickets"],
  ["base_price", "p.base_price"],
  ["price", "ft.price"],
  ["price_locked", "ft.price_locked"],
]);

router.get("/", async (req, res) => {
  try {
    const { search, role, team, sortBy, order, page, limit } = req.query;
    const values = [];
    const where = [];

    if (search && search.trim()) {
      values.push(`%${search.trim()}%`);
      where.push(`(p.name ILIKE $${values.length} OR p.team ILIKE $${values.length})`);
    }
    if (role && role.trim()) {
      values.push(role.trim());
      where.push(`p.role = $${values.length}`);
    }
    if (team && team.trim()) {
      values.push(team.trim());
      where.push(`p.team = $${values.length}`);
    }

    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const sortColumn = SORTABLE.get(sortBy) || "p.id";
    const sortOrder = order && order.toLowerCase() === "desc" ? "DESC" : "ASC";

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 10));
    const offset = (pageNum - 1) * limitNum;

    const countRes = await pool.query(
      `SELECT COUNT(*) FROM players AS p ${whereSql}`,
      values
    );
    const total = parseInt(countRes.rows[0].count, 10);

    const dataValues = [...values, limitNum, offset];
    const limitPlaceholder = `$${dataValues.length - 1}`;
    const offsetPlaceholder = `$${dataValues.length}`;

    const result = await pool.query(
      `SELECT p.id,
              p.name,
              p.role,
              p.team,
              p.matches,
              p.runs,
              p.wickets,
              p.base_price,
              p.is_foreign_player,
              ft.price,
              ft.price_locked,
              ft.id as player_franchise_team_id,
              ft.franchise_id
       FROM players AS p
       LEFT JOIN franchise_teams AS ft ON p.id = ft.player_id
       ${whereSql}
       ORDER BY ${sortColumn} ${sortOrder} NULLS LAST
       LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
      dataValues
    );

    res.status(200).json({
      player: result.rows,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum) || 1,
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "server error" });
  }
});

router.get('/meta', async(req, res)=>{
    try {
        const teams = await pool.query(`SELECT DISTINCT team from players ORDER BY team`)
        const roles = await pool.query(`SELECT DISTINCT role from players ORDER BY role`)
        res.status(200).json({
            teams: teams.rows.map((t)=> t.team),
            roles: roles.rows.map((r)=> r.role)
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
        const result = await pool.query(`SELECT * from players where id = $1`, [id])
        if(result.rowCount === 0){
            return res.status(404).json({message: "such player does not exist"})
        }
        res.status(200).json({user : result.rows[0], message: "User fetched successfully"})
    } catch (error) {
        console.error(error)
        res.status(500).json({message: "server error"})
    }
})


router.post('/', requireAdmin, async(req, res)=>{
    try {
        const {name, role, team, matches, runs, wickets, base_price} = req.body
        if(!name || !role || !team || !matches || !runs || !wickets || !base_price){
            return res.status(400).json({message: "name, role, team, matches, runs, wickets, base_price are required"})
        }
        const m = Number(matches)
        const w = Number(wickets)
        const r = Number(runs)
        const bp = Number(base_price)

        if(m<0 || w<0 || r<0 || bp<0){
            return res.status(500).json({message: "stats can not be negative"})
        }

        let is_foreign_player;
        if(team === "India"){
          is_foreign_player = false  
        }else{
          is_foreign_player = true
        }
        const result = await pool.query(`INSERT INTO players (name, role, team, matches, runs, wickets, base_price, is_foreign_player) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`, [name.trim(), role.trim(), team.trim(), m, r, w, bp, is_foreign_player])
        res.status(201).json({player: result.rows[0], message: "Player created successfully"})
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
       const {name, role, team, matches, runs, wickets, base_price} = req.body
        if(!name || !role || !team || !matches || !runs || !wickets || !base_price){
            return res.status(400).json({message: "name, role, team, matches, runs, wickets, base price are required"})
        }
        const m = Number(matches)
        const w = Number(wickets)
        const r = Number(runs)
        const bp = Number(base_price)

        if(m<0 || w<0 || r<0 || bp<0){
            return res.status(500).json({message: "stats can not be negative"})
        }
        let is_foreign_player;
        if(team === "India"){
          is_foreign_player = false  
        }else{
          is_foreign_player = true
        }
        const result = await pool.query(`UPDATE players SET name=$1, role=$2, team=$3, matches=$4, runs=$5, wickets=$6, base_price=$7, is_foreign_player=$8 WHERE id=$9 RETURNING *`,
            [name.trim(), role.trim(), team.trim(), m, r, w, bp, is_foreign_player, id]
        )
        if(result.rowCount === 0){
            return res.status(404).json({message: "Player not found"})
        }
        res.status(200).json({player: result.rows[0], message: "Player Updated successfully"})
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
        const result = await pool.query(`DELETE FROM players WHERE id=$1`, [id])
        if(result.rowCount === 0){
            return res.status(404).json({message: "Player not found"})
        }
        res.status(200).json({message: "Deleted successfully"})
    } catch (error) {
        console.error(error)
        res.status(500).json({message: "server error"})
    }
})




export default router