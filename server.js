import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import dotenv from 'dotenv';


import authRoutes from "./routes/auth.js"
import playersRoutes from "./routes/players.js"
import franchisesRoutes from "./routes/franchises.js"
import teamsRoutes from "./routes/teams.js"


dotenv.config();

const app = express();


app.use(cors({
    origin: process.env.CLIENT_ORIGIN ||'http://localhost:5173',
    credentials: true,
}));
app.use(cookieParser());
app.use(express.json());



app.use("/api/auth", authRoutes)
app.use("/api/players", playersRoutes)
app.use("/api/franchises", franchisesRoutes)
app.use("/api/teams", teamsRoutes)



app.use((req, res) => {res.status(404).json({ message: 'Route not found' })});
const PORT = process.env.PORT || 5000;

app.listen(PORT, ()=> {
    console.log(`Server is running on port ${PORT}`);
});