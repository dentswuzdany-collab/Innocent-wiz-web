
const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { pool } = require("../db");
const {
  requireAdmin,
  redirectIfLoggedIn
} = require("../middleware/auth");

const router = express.Router();

router.get("/login", redirectIfLoggedIn, (req, res) => {
  res.render("auth/login", { error: null });
});

router.post("/login", redirectIfLoggedIn, async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    const result = await pool.query(
      "SELECT id, email, password_hash FROM admins WHERE email = $1",
      [email]
    );

    const admin = result.rows[0];

    if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
      return res.status(401).render("auth/login", {
        error: "Incorrect email or password."
      });
    }

    await new Promise((resolve, reject) => {
      req.session.regenerate(error => {
        if (error) reject(error);
        else resolve();
      });
    });

    req.session.adminId = admin.id;
    req.session.adminEmail = admin.email;
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");

    res.redirect("/admin/dashboard");

  } catch (error) {
    console.error(error);
    res.status(500).send("Login failed.");
  }
});

router.get("/setup", redirectIfLoggedIn, async (req, res) => {
  const result = await pool.query("SELECT id FROM admins LIMIT 1");

  if (result.rows.length) {
    return res.status(404).send("Initial setup is closed.");
  }

  res.render("auth/setup", { error: null });
});

router.post("/setup", redirectIfLoggedIn, async (req, res) => {
  const client = await pool.connect();

  try {
    const submittedKey = String(req.body.setupKey || "");
    const expectedKey = process.env.ADMIN_SETUP_KEY || "";

    if (
      expectedKey.length < 32 ||
      submittedKey.length !== expectedKey.length ||
      !crypto.timingSafeEqual(
        Buffer.from(submittedKey),
        Buffer.from(expectedKey)
      )
    ) {
      return res.status(403).send("Invalid setup key.");
    }

    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a valid email.");
    }

    if (password.length < 12 || password.length > 72) {
      throw new Error("Password must contain 12 to 72 characters.");
    }

    const hash = await bcrypt.hash(password, 12);

    await client.query("BEGIN");

    await client.query("SELECT pg_advisory_xact_lock(918273645)");

    const existing = await client.query(
      "SELECT id FROM admins LIMIT 1"
    );

    if (existing.rows.length) {
      await client.query("ROLLBACK");
      return res.status(403).send("Administrator already exists.");
    }

    const created = await client.query(
      `INSERT INTO admins (email, password_hash)
       VALUES ($1, $2) RETURNING id, email`,
      [email, hash]
    );

    await client.query("COMMIT");

    await new Promise((resolve, reject) => {
      req.session.regenerate(error => {
        if (error) reject(error);
        else resolve();
      });
    });

    req.session.adminId = created.rows[0].id;
    req.session.adminEmail = created.rows[0].email;
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");

    res.redirect("/admin/dashboard");

  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {}

    console.error(error);

    res.status(400).render("auth/setup", {
      error: error.message
    });

  } finally {
    client.release();
  }
});

router.post("/logout", requireAdmin, (req, res) => {
  req.session.destroy(error => {
    if (error) {
      return res.status(500).send("Unable to log out.");
    }

    res.clearCookie("innocent.sid");
    res.redirect("/admin/login");
  });
});

module.exports = router;
