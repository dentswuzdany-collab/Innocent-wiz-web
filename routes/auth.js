
const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const { pool } = require("../db");
const {
  requireAdmin,
  redirectIfLoggedIn
} = require("../middleware/auth");

const router = express.Router();

function createToken() {
  return crypto.randomBytes(32).toString("hex");
}

router.get("/login", redirectIfLoggedIn, (req, res) => {
  res.render("auth/login", {
    error: null,
    csrfToken: getToken(req)
  });
});

router.post("/login", redirectIfLoggedIn, async (req, res) => {
  try {
    if (!validToken(req)) {
      return res.status(403).send("Invalid security token.");
    }

    const email = String(req.body.email || "")
      .trim().toLowerCase();

    const password = String(req.body.password || "");

    const result = await pool.query(
      "SELECT id, email, password_hash FROM admins WHERE email = $1",
      [email]
    );

    if (!result.rows.length) {
      return res.status(401).render("auth/login", {
        error: "Incorrect email or password.",
        csrfToken: getToken(req)
      });
    }

    const admin = result.rows[0];

    const matches = await bcrypt.compare(
      password,
      admin.password_hash
    );

    if (!matches) {
      return res.status(401).render("auth/login", {
        error: "Incorrect email or password.",
        csrfToken: getToken(req)
      });
    }

    await new Promise((resolve, reject) => {
      req.session.regenerate(err => {
        if (err) reject(err);
        else resolve();
      });
    });

    req.session.adminId = admin.id;
    req.session.adminEmail = admin.email;
    getToken(req);

    res.redirect("/admin/dashboard");

  } catch (error) {
    console.error("Login error:", error);
    res.status(500).send("Unable to complete login.");
  }
});

router.get("/setup", redirectIfLoggedIn, async (req, res) => {
  const result = await pool.query(
    "SELECT COUNT(*)::int AS count FROM admins"
  );

  if (result.rows[0].count > 0) {
    return res.status(404).send("Setup is no longer available.");
  }

  res.render("auth/setup", {
    error: null,
    csrfToken: getToken(req)
  });
});

router.post("/setup", redirectIfLoggedIn, async (req, res) => {
  const client = await pool.connect();

  try {
    if (!validToken(req)) {
      return res.status(403).send("Invalid security token.");
    }

    const setupKey = String(req.body.setupKey || "");
    const expectedKey = process.env.ADMIN_SETUP_KEY || "";

    if (
      expectedKey.length < 32 ||
      setupKey.length !== expectedKey.length ||
      !crypto.timingSafeEqual(
        Buffer.from(setupKey),
        Buffer.from(expectedKey)
      )
    ) {
      return res.status(403).send("Invalid setup key.");
    }

    const email = String(req.body.email || "")
      .trim().toLowerCase();

    const password = String(req.body.password || "");

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a valid email address.");
    }

    if (password.length < 12 || password.length > 72) {
      throw new Error("Password must contain 12 to 72 characters.");
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT id FROM admins LIMIT 1"
    );

    if (existing.rows.length > 0) {
      await client.query("ROLLBACK");
      return res.status(403).send("Administrator already exists.");
    }

    const created = await client.query(
      `INSERT INTO admins (email, password_hash)
       VALUES ($1, $2)
       RETURNING id, email`,
      [email, passwordHash]
    );

    await client.query("COMMIT");

    req.session.adminId = created.rows[0].id;
    req.session.adminEmail = created.rows[0].email;

    res.redirect("/admin/dashboard");

  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {}

    console.error("Administrator setup error:", error);

    res.status(400).render("auth/setup", {
      error: error.message,
      csrfToken: getToken(req)
    });

  } finally {
    client.release();
  }
});

router.post("/logout", requireAdmin, (req, res) => {
  if (!validToken(req)) {
    return res.status(403).send("Invalid security token.");
  }

  req.session.destroy(error => {
    if (error) {
      return res.status(500).send("Unable to log out.");
    }

    res.clearCookie("innocent.sid");
    res.redirect("/admin/login");
  });
});

function getToken(req) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = createToken();
  }

  return req.session.csrfToken;
}

function validToken(req) {
  const submitted = req.body._csrf;
  const stored = req.session.csrfToken;

  if (
    typeof submitted !== "string" ||
    typeof stored !== "string"
  ) {
    return false;
  }

  return submitted.length === stored.length &&
    crypto.timingSafeEqual(
      Buffer.from(submitted),
      Buffer.from(stored)
    );
}

module.exports = router;
