import bcrypt from "bcrypt";
import pool from "./db.js";
import dotenv from "dotenv";

dotenv.config();

const seed = async () => {
  await pool.query(`
        CREATE TABLE IF NOT EXISTS users(
            id SERIAL PRIMARY KEY,
            name VARCHAR(250) NOT NULL,
            email VARCHAR(250) UNIQUE NOT NULL,
            password VARCHAR(250) NOT NULL,
            role VARCHAR(50) NOT NULL CHECK (role IN ('member', 'admin')) DEFAULT 'member',
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW()
        );
        `);

  await pool.query(`
        CREATE TABLE IF NOT EXISTS players(
            id SERIAL PRIMARY KEY,
            name VARCHAR(250) NOT NULL,
            role VARCHAR(50) NOT NULL,
            team VARCHAR(100) NOT NULL,
            matches INT DEFAULT 0,
            runs INT DEFAULT 0,
            wickets INT DEFAULT 0,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW(),
            base_price NUMERIC(14,2) NOT NULL DEFAULT 0
        );
        `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS franchises (
            id SERIAL PRIMARY KEY,
            name VARCHAR(250) UNIQUE NOT NULL,
            owner VARCHAR(250) NOT NULL,
            coach VARCHAR(250) NOT NULL,
            budget NUMERIC(14,2) DEFAULT 0,
            remaining_budget NUMERIC(14,2) DEFAULT 0,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW()
        );
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS franchise_teams (
            id SERIAL PRIMARY KEY,
            franchise_id INT NOT NULL REFERENCES franchises(id) ON DELETE CASCADE,
            player_id INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
            price NUMERIC(14,2) DEFAULT 0,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT NOW(),
            updated_at TIMESTAMP DEFAULT NOW(),
            price_locked BOOLEAN NOT NULL DEFAULT FALSE,
            UNIQUE (franchise_id, player_id)
        );
    `);

  const adminEmail = process.env.ADMIN_EMAIL;

  const existingAdmin = await pool.query(
    "SELECT * FROM users WHERE email = $1",
    [adminEmail],
  );
  if (existingAdmin.rows.length === 0) {
    const adminPassword = process.env.ADMIN_PASSWORD;
    const hashedPassword = await bcrypt.hash(adminPassword, 10);
    await pool.query(
      "INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, $4)",
      ["Admin", adminEmail, hashedPassword, "admin"],
    );
    console.log("Admin user created");
  } else {
    console.log("Admin already exists");
  }

  const playersCount = await pool.query("SELECT COUNT(*) FROM players");

  if (parseInt(playersCount.rows[0].count) === 0) {
    const players = [
      ["Virat Kohli", "Batsman", "India", 500, 25000, 4, 10000],
      ["Jasprit Bumrah", "Bowler", "India", 300, 200, 400, 8000],
      ["Ben Stokes", "All-Rounder", "England", 250, 5000, 200, 2000],
      ["Joe Root", "Batsman", "England", 350, 18000, 30, 3000],
      ["Steve Smith", "Batsman", "Australia", 400, 19000, 5, 3000],
      ["Pat Cummins", "Bowler", "Australia", 300, 1000, 350, 5000],
      ["Kane Williamson", "Batsman", "New Zealand", 350, 17000, 10, 4000],
      ["Shakib Al Hasan", "All-Rounder", "Bangladesh", 400, 7000, 300, 2000],
      ["Rashid Khan", "Bowler", "Afghanistan", 220, 1200, 350, 4000],
    ];

    for (const p of players) {
      await pool.query(
        "INSERT INTO players (name, role, team, matches, runs, wickets, base_price) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        p,
      );
    }
    console.log("seeded players");
  }

  console.log("seeding done");
  process.exit(0);
};

seed().catch((e) => {
  console.log("error in seeding");
  console.error(e);
  process.exit(1);
});
