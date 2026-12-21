// import pg from "pg";
// import dotenv from "dotenv";

// const { Pool } = pg;

// dotenv.config();


// const pool = new Pool({
//     connectionString: process.env.DATABASE_URL,
// })

// pool.on('error', (err) => {
//   console.error('Unexpected DB error', err);
// });

// export default pool;




import pg from "pg";
import dotenv from "dotenv";

const { Pool } = pg;
dotenv.config();

const pool = new Pool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT) || 5432,
  user: process.env.DB_USER || "postgres",
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || "TeamPoolDB",
});

pool.on("error", (err) => {
  console.error("Unexpected DB error", err);
});

export default pool;