import express from "express";
import dotenv from "dotenv";
import pool from "../db.js";
import { authenticate, requireAdmin } from "../middleware/auth.js";

dotenv.config();

const router = express.Router();

router.use(authenticate);

router.post("/", requireAdmin, async (req, res) => {
  try {
    const { franchise_id, player_id, price } = req.body;
    if (!franchise_id || !player_id || !price) {
      return res
        .status(400)
        .json({ message: "Franchise, player and price are required" });
    }
    const isFranchise = await pool.query(
      `SELECT * FROM franchises WHERE id=$1`,
      [franchise_id],
    );
    if (!isFranchise.rows[0]) {
      return res.status(404).json({ message: "Franchise does not exists" });
    }
    const isPlayer = await pool.query(`SELECT * FROM players WHERE id=$1`, [
      player_id,
    ]);
    if (!isPlayer.rows[0]) {
      return res.status(404).json({ message: "Player does not exists" });
    }
    const p = Number(price);
    if (p < 0) {
      return res.status(400).json({ message: "Price can not be negative" });
    }
    const basePrice = isPlayer.rows[0].base_price;
    if (p < basePrice) {
      return res
        .status(400)
        .json({ message: "Bid price must be greater than base price" });
    }
    const franchise = await pool.query(
      `SELECT name, remaining_budget FROM franchises WHERE id=$1`,
      [franchise_id],
    );
    const allowedbudget = franchise.rows[0].remaining_budget;
    if (p > allowedbudget) {
      return res
        .status(400)
        .json({ message: "Out of budget for this franchise" });
    }

    const isPlayerAlreadySold = await pool.query(
      `SELECT * FROM franchise_teams WHERE player_id=$1`,
      [player_id],
    );
    const soldPlayerFranchise = await pool.query(
      `SELECT f.name AS franchise_name FROM franchise_teams as ft LEFT JOIN franchises as f ON ft.franchise_id = f.id WHERE ft.player_id = $1 LIMIT 1`,
      [player_id],
    );
    if (isPlayerAlreadySold.rows[0]) {
      return res.status(400).json({
        message: `${isPlayer.rows[0].name} is already purchased by ${soldPlayerFranchise.rows[0].franchise_name}`,
      });
    }

    const result = await pool.query(
      `INSERT INTO franchise_teams (franchise_id, player_id, price) VALUES ($1, $2, $3) RETURNING *`,
      [franchise_id, player_id, p],
    );
    const newRemainingBudget = franchise.rows[0].remaining_budget - price;
    await pool.query(`UPDATE franchises SET remaining_budget=$1 WHERE id=$2`, [
      newRemainingBudget,
      franchise_id,
    ]);
    res.status(201).json({
      playerFranchiseInfo: result.rows[0],
      message: `${isPlayer.rows[0].name} is successfully purchased by ${franchise.rows[0].name}`,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "server error" });
  }
});

// get players from this table in one api group wise (franchise based grouping)
router.get("/", async (req, res) => {
  try {
    const result = await pool.query(`SELECT ft.franchise_id,
         ft.price,
         p.id   AS player_id,
         p.name AS player_name,
         p.role, p.team, p.matches, p.runs, p.wickets, p.base_price,
         f.name as franchise_name,
         f.owner AS franchise_owner,
         f.coach AS franchise_coach
         FROM franchise_teams AS ft
         INNER JOIN players AS p ON p.id = ft.player_id
         INNER JOIN franchises AS f on f.id = ft.franchise_id
         ORDER BY ft.franchise_id, p.id`);

    const byFranchise = new Map();

    for (const row of result.rows) {
      if (!byFranchise.has(row.franchise_id)) {
        byFranchise.set(row.franchise_id, {
          franchise_id: row.franchise_id,
          franchise_name: row.franchise_name,
          franchise_owner: row.franchise_owner,
          franchise_coach: row.franchise_coach,
          players: [],
        });
      }

      byFranchise.get(row.franchise_id).players.push({
        player_id: row.player_id,
        name: row.player_name,
        role: row.role,
        team: row.team,
        matches: row.matches,
        runs: row.runs,
        wickets: row.wickets,
        price: row.price,
        base_price: row.base_price
      });
    }

    const teams = Array.from(byFranchise.values());
    res.status(200).json({
      teams: teams,
      message: "Fetched franchise teams data successfully",
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "server error" });
  }
});

// get players from this table in one api group wise (team based grouping)
// get players from this table in one api based on franchise id from frontend
router.get("/:id", async (req, res) => {
  try {
    const franchise_id = parseInt(req.params.id);
    const isFranchise = await pool.query(
      `SELECT * FROM franchises WHERE id=$1`,
      [franchise_id],
    );
    if (isFranchise.rowCount === 0) {
      return res
        .status(404)
        .json({ message: "This Franchise does not exists" });
    }
    const result = await pool.query(
      `SELECT ft.id, ft.price, p.name as player_name, p.matches, p.team, p.runs, p.wickets, p.role, p.base_price, f.name as franchise_name, f.owner, f.coach FROM franchise_teams as ft LEFT JOIN players as p on ft.player_id = p.id LEFT JOIN franchises as f on ft.franchise_id=f.id WHERE ft.franchise_id=$1`,
      [franchise_id],
    );
    res
      .status(200)
      .json({
        team: result.rows,
        message: `${isFranchise.rows[0].name} team fetched successfully`,
      });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "server error" });
  }
});

// update player (price, active status)
// router.put("/:id", requireAdmin, async (req, res) => {
//   try {
//     const id = parseInt(req.params.id);
//     const { price, is_active } = req.body;
//     if (!id) {
//       return res.status(400).json({ message: "must send the id" });
//     }
//     const p = Number(price);
//     if (p < 0) {
//       return res.status(400).json({ message: "price can not be negative" });
//     }
//     const isFranchiseTeamData = await pool.query(
//       `SELECT ft.price, ft.is_active, f.remaining_budget, f.id as franchise_id, p.base_price, p.id as player_id FROM franchise_teams as ft LEFT JOIN franchises as f on ft.franchise_id = f.id LEFT JOIN players as p ON ft.player_id=p.id WHERE ft.id=$1`,
//       [id],
//     );
//     if (isFranchiseTeamData.rowCount === 0) {
//       return res
//         .status(404)
//         .json({ message: "Data does not exists for this player" });
//     }
//     const basePrice = isFranchiseTeamData.rows[0].base_price
//     if (p < basePrice) {
//       return res
//         .status(400)
//         .json({ message: "Bid price must be greater than base price" });
//     }
//     if (
//       p >
//       parseInt(isFranchiseTeamData.rows[0].remaining_budget) +
//         parseInt(isFranchiseTeamData.rows[0].price)
//     ) {
//       return res
//         .status(400)
//         .json({ message: "Out of budget for this franchise" });
//     }
//     const newRemainingBudget = parseInt(isFranchiseTeamData.rows[0].remaining_budget) +
//         parseInt(isFranchiseTeamData.rows[0].price) - p;
//     const result = await pool.query(
//       `UPDATE franchise_teams SET price=$1, is_active=$2 WHERE id=$3 RETURNING *`,
//       [p, is_active, id],
//     );
//     await pool.query(`UPDATE franchises SET remaining_budget=$1 WHERE id=$2`, [
//       newRemainingBudget,
//       isFranchiseTeamData.rows[0].franchise_id,
//     ]);
//     res
//       .status(200)
//       .json({
//         franchisePlayer: result.rows[0],
//         message: `Data updated successfully`,
//       });
//   } catch (error) {
//     console.log(error);
//     res.status(500).json({ message: "server error" });
//   }
// });


// delete/release player from franchise

router.patch("/:id", requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { price, is_active, price_locked } = req.body;

    if (!id) {
      return res.status(400).json({ message: "must send the id" });
    }

    // Build dynamic SET clause based on provided fields
    const updates = [];
    const values = [];
    let paramIndex = 1;

    // Fetch existing data first
    const existingData = await pool.query(
      `SELECT ft.price, ft.is_active, ft.price_locked, f.remaining_budget, 
              f.id as franchise_id, p.base_price, p.id as player_id 
       FROM franchise_teams as ft 
       LEFT JOIN franchises as f on ft.franchise_id = f.id 
       LEFT JOIN players as p ON ft.player_id = p.id 
       WHERE ft.id = $1`,
      [id]
    );

    if (existingData.rowCount === 0) {
      return res
        .status(404)
        .json({ message: "Data does not exists for this player" });
    }

    const current = existingData.rows[0];
    const currentPrice = parseInt(current.price);
    const remainingBudget = parseInt(current.remaining_budget);

    // Handle price update with all validations
    let newPrice = currentPrice;
    if (price !== undefined) {
      const p = Number(price);
      if (isNaN(p)) {
        return res.status(400).json({ message: "Invalid price" });
      }
      if (p < 0) {
        return res.status(400).json({ message: "price can not be negative" });
      }
      const basePrice = parseInt(current.base_price);
      if (p < basePrice) {
        return res
          .status(400)
          .json({ message: "Bid price must be greater than base price" });
      }
      if (p > remainingBudget + currentPrice) {
        return res
          .status(400)
          .json({ message: "Out of budget for this franchise" });
      }
      newPrice = p;
      updates.push(`price = $${paramIndex++}`);
      values.push(p);
    }

    // Handle is_active update
    if (is_active !== undefined) {
      updates.push(`is_active = $${paramIndex++}`);
      values.push(is_active);
    }

    // Handle price_locked update
    if (price_locked !== undefined) {
      updates.push(`price_locked = $${paramIndex++}`);
      values.push(price_locked);
    }

    // If no fields provided, return error
    if (updates.length === 0) {
      return res
        .status(400)
        .json({ message: "At least one field (price, is_active, price_locked) is required" });
    }

    // Add id as the last parameter
    values.push(id);
    const idParam = paramIndex;

    const result = await pool.query(
      `UPDATE franchise_teams SET ${updates.join(", ")} WHERE id = $${idParam} RETURNING *`,
      values
    );

    // Update remaining budget only if price changed
    if (price !== undefined) {
      const newRemainingBudget = remainingBudget + currentPrice - newPrice;
      await pool.query(
        `UPDATE franchises SET remaining_budget = $1 WHERE id = $2`,
        [newRemainingBudget, current.franchise_id]
      );
    }

    res.status(200).json({
      franchisePlayer: result.rows[0],
      message: "Data updated successfully",
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "server error" });
  }
});

router.delete("/:id", requireAdmin, async(req, res)=>{
    try {
       const id = parseInt(req.params.id)
       if(!id){
        return res.status(400).json({message: "Id is must here"})
       } 
       const isRecord = await pool.query(`SELECT ft.price, f.name as franchise_name FROM franchise_teams as ft LEFT JOIN franchises as f ON ft.franchise_id=f.id WHERE ft.id=$1`, [id])
       if(isRecord.rowCount === 0){
        return res.status(404).json({message: "Record not found"})
       }
       await pool.query(`DELETE FROM franchise_teams WHERE id=$1`, [id])
       res.status(200).json({message: `Player released from ${isRecord.rows[0].franchise_name} franchise successfully` })
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "server error" });
    }
})

export default router;
