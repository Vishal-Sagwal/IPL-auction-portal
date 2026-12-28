import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import dotenv from 'dotenv';


import authRoutes from "./routes/auth.js"
import playersRoutes from "./routes/players.js"
import franchisesRoutes from "./routes/franchises.js"
import teamsRoutes from "./routes/teams.js"
import { runSeed } from "./seedFunction.js";

dotenv.config();

const app = express();


app.use(cors({
    origin: process.env.CLIENT_ORIGIN ||'http://localhost:5173',
    credentials: true,
}));
app.use(cookieParser());
app.use(express.json());


app.post("/api/admin/seed", async (req, res) => {
  if (req.headers["x-seed-secret"] !== process.env.SEED_SECRET) {
    return res.status(403).json({ error: "Forbidden" });
  }
  try {
    await runSeed();
    res.json({ ok: true, message: "Seed completed" });
  } catch (error) {
    console.error("Seed error:", error);
    res.status(500).json({ ok: false, error: error.message });
  }
});


app.use("/api/auth", authRoutes)
app.use("/api/players", playersRoutes)
app.use("/api/franchises", franchisesRoutes)
app.use("/api/teams", teamsRoutes)



app.use((req, res) => {res.status(404).json({ message: 'Route not found' })});
const PORT = process.env.PORT || 80;

app.listen(PORT, ()=> {
    console.log(`Server is running on port ${PORT}`);
});