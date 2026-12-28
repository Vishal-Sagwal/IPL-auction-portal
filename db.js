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




// import pg from "pg";
// import dotenv from "dotenv";

// const { Pool } = pg;
// dotenv.config();

// const pool = new Pool({
//   host: process.env.DB_HOST || "localhost",
//   port: Number(process.env.DB_PORT) || 5432,
//   user: process.env.DB_USER || "postgres",
//   password: process.env.DB_PASSWORD,
//   database: process.env.DB_NAME || "TeamPoolDB",
//   // Key configurations
//   min: 0,                    // Do not maintain idle connections
//   idleTimeoutMillis: 30000,  // Close connections after 30 seconds idle
//   connectionTimeoutMillis: 10000,
//   keepAlive: true,
// });

// pool.on("error", (err) => {
//   console.error("Unexpected DB error", err);
// });

// export default pool;






import pg from "pg";
import dotenv from "dotenv";

const { Pool } = pg;
dotenv.config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production"
    ? { rejectUnauthorized: false }
    : false,
  min: 0,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  keepAlive: true,
});

pool.on("error", (err) => {
  console.error("Unexpected DB error", err);
});

export default pool;