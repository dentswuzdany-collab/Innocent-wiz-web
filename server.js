
require("dotenv").config();

const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");

const {
  pool,
  initializeDatabase
} = require("./db");

const app = express();

app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use(express.json({ limit: "20kb" }));

app.use(helmet());

app.use(express.static("public"));

if (!process.env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET is missing.");
}

app.use(session({
  store: new PgSession({
    pool,
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  name: "innocent.sid",
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 1000 * 60 * 60 * 8
  }
}));

app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  standardHeaders: "draft-8",
  legacyHeaders: false
}));

app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({
      status: "healthy",
      database: "connected"
    });
  } catch (error) {
    res.status(503).json({
      status: "unavailable"
    });
  }
});

const authRoutes = require("./routes/auth");
const adminRoutes = require("./routes/admin");
const publicRoutes = require("./routes/public");

app.use("/admin", authRoutes);
app.use("/admin", adminRoutes);
app.use("/", publicRoutes);

const PORT = process.env.PORT || 10000;

async function startServer() {
  try {
    await initializeDatabase();

    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Website running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Website startup failed:", error);
    process.exit(1);
  }
}

startServer();
