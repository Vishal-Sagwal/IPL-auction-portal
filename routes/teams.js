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

    const squadCountRes = await pool.query(
      `SELECT COUNT(*)::int AS count FROM franchise_teams WHERE franchise_id = $1`,
      [franchise_id],
    );
    if (squadCountRes.rows[0].count >= 15) {
      return res.status(400).json({
        message:
          "Team squad is already full, release one or more players to purchase this one",
      });
    }

    if (isPlayer.rows[0].is_foreign_player) {
      const foreignCountRes = await pool.query(
        `SELECT COUNT(*)::int AS count
         FROM franchise_teams as ft
         LEFT JOIN players as p ON ft.player_id = p.id
         WHERE ft.franchise_id = $1 AND p.is_foreign_player = true`,
        [franchise_id],
      );
      if (foreignCountRes.rows[0].count >= 8) {
        return res.status(400).json({
          message:
            "Team already has 8 foreign players (max allowed). At least 7 players in the squad must be non-foreign",
        });
      }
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
        base_price: row.base_price,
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
      `SELECT ft.id, ft.price, ft.is_active,  ft.price_locked, p.name as player_name, p.matches, p.team, p.runs, p.wickets, p.role, p.base_price, f.name as franchise_name, f.owner, f.coach FROM franchise_teams as ft LEFT JOIN players as p on ft.player_id = p.id LEFT JOIN franchises as f on ft.franchise_id=f.id WHERE ft.franchise_id=$1 AND ft.price_locked = true`,
      [franchise_id],
    );
    res.status(200).json({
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
    const { price, is_active, price_locked, franchise_id } = req.body;

    if (!id) {
      return res.status(400).json({ message: "must send the id" });
    }

    // Fetch existing data first
    const existingData = await pool.query(
      `SELECT ft.price, ft.is_active, ft.price_locked, ft.franchise_id,
              f.remaining_budget, f.id as franchise_id_ref,
              p.base_price, p.id as player_id, p.is_foreign_player
       FROM franchise_teams as ft
       LEFT JOIN franchises as f on ft.franchise_id = f.id
       LEFT JOIN players as p ON ft.player_id = p.id
       WHERE ft.id = $1`,
      [id],
    );

    if (existingData.rowCount === 0) {
      return res
        .status(404)
        .json({ message: "Data does not exists for this player" });
    }

    const current = existingData.rows[0];
    const currentPrice = parseInt(current.price);
    const currentFranchiseId = parseInt(current.franchise_id);
    const oldRemainingBudget = parseInt(current.remaining_budget);
    const isForeignPlayer = current.is_foreign_player === true;

    // Resolve target franchise (defaults to current)
    const targetFranchiseId =
      franchise_id !== undefined ? Number(franchise_id) : currentFranchiseId;

    if (franchise_id !== undefined) {
      if (!targetFranchiseId || isNaN(targetFranchiseId)) {
        return res.status(400).json({ message: "Invalid franchise_id" });
      }
      const fr = await pool.query(
        `SELECT id, remaining_budget FROM franchises WHERE id = $1`,
        [targetFranchiseId],
      );
      if (fr.rowCount === 0) {
        return res.status(404).json({ message: "Franchise does not exist" });
      }
    }

    const franchiseChanged = targetFranchiseId !== currentFranchiseId;

    // Effective is_active after this update
    const effectiveIsActive =
      is_active !== undefined ? is_active : current.is_active;

    // ---- Squad size check (15) on franchise change ----
    if (franchiseChanged) {
      const squadCountRes = await pool.query(
        `SELECT COUNT(*)::int AS count FROM franchise_teams WHERE franchise_id = $1`,
        [targetFranchiseId],
      );
      if (squadCountRes.rows[0].count >= 15) {
        return res.status(400).json({
          message: "Team squad is already full, release player to get this one",
        });
      }
    }

    // ---- Squad foreign cap (max 8 foreign => min 7 non-foreign in 15) ----
    // Only relevant when a foreign player moves into a different franchise.
    if (franchiseChanged && isForeignPlayer) {
      const foreignSquadCountRes = await pool.query(
        `SELECT COUNT(*)::int AS count
         FROM franchise_teams as ft
         LEFT JOIN players as p ON ft.player_id = p.id
         WHERE ft.franchise_id = $1 AND p.is_foreign_player = true`,
        [targetFranchiseId],
      );
      if (foreignSquadCountRes.rows[0].count >= 8) {
        return res.status(400).json({
          message:
            "Team already has 8 foreign players (max allowed). At least 7 players in the squad must be non-foreign",
        });
      }
    }

    // ---- Playing XI foreign cap (max 4 foreign among active players) ----
    // Relevant when:
    //   (a) a foreign player moves into a different franchise and is/will be active, or
    //   (b) is_active is being turned on for a foreign player on the same franchise.
    const movingActive = franchiseChanged && effectiveIsActive === true;
    const activating =
      !franchiseChanged && is_active === true && current.is_active === false;

    // 11-player cap applies to everyone
    if (movingActive || activating) {
      const activeCountRes = await pool.query(
        `SELECT COUNT(*)::int AS count
     FROM franchise_teams AS ft
     WHERE ft.franchise_id = $1
       AND ft.is_active = true
       AND ft.id <> $2`,
        [targetFranchiseId, id],
      );
      if (activeCountRes.rows[0].count >= 11) {
        return res.status(400).json({
          message:
            "Only 11 players can be active in the playing eleven for a franchise",
        });
      }
    }

    // 4-foreign cap applies only to foreign players
    if ((movingActive || activating) && isForeignPlayer) {
      const foreignActiveRes = await pool.query(
        `SELECT COUNT(*)::int AS count
     FROM franchise_teams AS ft
     LEFT JOIN players AS p ON ft.player_id = p.id
     WHERE ft.franchise_id = $1
       AND ft.is_active = true
       AND p.is_foreign_player = true
       AND ft.id <> $2`,
        [targetFranchiseId, id],
      );
      if (foreignActiveRes.rows[0].count >= 4) {
        return res.status(400).json({
          message:
            "Only 4 foreign players are allowed in the playing eleven for a franchise",
        });
      }
    }

    // Handle price update with validations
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
      newPrice = p;
    }

    // Budget validation (unchanged)
    if (franchiseChanged) {
      const targetBudgetRes = await pool.query(
        `SELECT remaining_budget FROM franchises WHERE id = $1`,
        [targetFranchiseId],
      );
      const targetBudget = parseInt(targetBudgetRes.rows[0].remaining_budget);
      if (newPrice > targetBudget) {
        return res
          .status(400)
          .json({ message: "Out of budget for this franchise" });
      }
    } else if (price !== undefined) {
      if (newPrice > oldRemainingBudget + currentPrice) {
        return res
          .status(400)
          .json({ message: "Out of budget for this franchise" });
      }
    }

    // Build dynamic SET clause
    const updates = [];
    const values = [];
    let paramIndex = 1;

    if (price !== undefined) {
      updates.push(`price = $${paramIndex++}`);
      values.push(newPrice);
    }
    if (is_active !== undefined) {
      updates.push(`is_active = $${paramIndex++}`);
      values.push(is_active);
    }
    if (price_locked !== undefined) {
      updates.push(`price_locked = $${paramIndex++}`);
      values.push(price_locked);
    }
    if (franchise_id !== undefined) {
      updates.push(`franchise_id = $${paramIndex++}`);
      values.push(targetFranchiseId);
    }

    if (updates.length === 0) {
      return res.status(400).json({
        message:
          "At least one field (price, is_active, price_locked, franchise_id) is required",
      });
    }

    values.push(id);
    const idParam = paramIndex;

    const result = await pool.query(
      `UPDATE franchise_teams SET ${updates.join(", ")} WHERE id = $${idParam} RETURNING *`,
      values,
    );

    // Rebalance budgets (unchanged)
    if (franchiseChanged) {
      await pool.query(
        `UPDATE franchises SET remaining_budget = remaining_budget + $1 WHERE id = $2`,
        [currentPrice, currentFranchiseId],
      );
      await pool.query(
        `UPDATE franchises SET remaining_budget = remaining_budget - $1 WHERE id = $2`,
        [newPrice, targetFranchiseId],
      );
    } else if (price !== undefined) {
      const newRemainingBudget = oldRemainingBudget + currentPrice - newPrice;
      await pool.query(
        `UPDATE franchises SET remaining_budget = $1 WHERE id = $2`,
        [newRemainingBudget, currentFranchiseId],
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

router.delete("/:id", requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Id is must here" });
    }
    const isRecord = await pool.query(
      `SELECT ft.price, ft.franchise_id, f.name as franchise_name
       FROM franchise_teams as ft
       LEFT JOIN franchises as f ON ft.franchise_id = f.id
       WHERE ft.id = $1`,
      [id],
    );
    if (isRecord.rowCount === 0) {
      return res.status(404).json({ message: "Record not found" });
    }

    const price = parseInt(isRecord.rows[0].price);
    const franchiseId = isRecord.rows[0].franchise_id;

    await pool.query(`DELETE FROM franchise_teams WHERE id=$1`, [id]);

    // Refund the paid price back to the franchise budget
    await pool.query(
      `UPDATE franchises SET remaining_budget = remaining_budget + $1 WHERE id = $2`,
      [price, franchiseId],
    );

    res.status(200).json({
      message: `Player released from ${isRecord.rows[0].franchise_name} franchise successfully`,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "server error" });
  }
});

export default router;
