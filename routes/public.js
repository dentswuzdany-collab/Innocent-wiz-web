
const express = require("express");
const { pool } = require("../db");
const { rateLimit } = require("express-rate-limit");

const router = express.Router();

const contactLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false
});

async function getProfile() {
  const result = await pool.query("SELECT * FROM settings");

  const profile = {};
  result.rows.forEach(row => {
    profile[row.setting_key] = row.setting_value;
  });

  return profile;
}

router.use(async (req, res, next) => {
  try {
    res.locals.profile = await getProfile();
    next();
  } catch (error) {
    next(error);
  }
});

router.get("/", async (req, res) => {
  const result = await pool.query(
    `SELECT * FROM posts
     WHERE status='published'
     ORDER BY published_at DESC
     LIMIT 6`
  );

  res.render("public/home", { posts: result.rows });
});

router.get("/about", (req, res) => {
  res.render("public/about");
});

router.get("/contact", (req, res) => {
  res.render("public/contact", { success: false });
});

router.post("/contact", contactLimit, async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim();
    const subject = String(req.body.subject || "").trim();
    const message = String(req.body.message || "").trim();

    // Honeypot spam field.
    if (req.body.website) {
      return res.redirect("/contact?sent=1");
    }

    if (
      name.length < 2 ||
      name.length > 150 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 255 ||
      message.length < 10 ||
      message.length > 5000 ||
      subject.length > 255
    ) {
      return res.status(400).render("public/contact", {
        success: false,
        error: "Please enter valid contact information."
      });
    }

    await pool.query(
      `INSERT INTO messages (name,email,subject,message)
       VALUES ($1,$2,$3,$4)`,
      [name, email, subject, message]
    );

    res.render("public/contact", {
      success: true,
      error: null
    });

  } catch (error) {
    console.error(error);
    res.status(500).send("Unable to send your message.");
  }
});

router.get("/history", async (req, res) => {
  const result = await pool.query(
    `SELECT * FROM posts
     WHERE status='published' AND category='history'
     ORDER BY published_at DESC`
  );

  res.render("public/listing", {
    title: "My Personal History",
    posts: result.rows
  });
});

router.get("/education", async (req, res) => {
  const result = await pool.query(
    `SELECT * FROM posts
     WHERE status='published' AND category='education'
     ORDER BY published_at DESC`
  );

  res.render("public/listing", {
    title: "Education",
    posts: result.rows
  });
});

router.get("/achievements", async (req, res) => {
  const result = await pool.query(
    `SELECT * FROM posts
     WHERE status='published' AND category='achievement'
     ORDER BY published_at DESC`
  );

  res.render("public/listing", {
    title: "Achievements",
    posts: result.rows
  });
});

router.get("/projects", async (req, res) => {
  const result = await pool.query(
    `SELECT * FROM posts
     WHERE status='published' AND category='project'
     ORDER BY published_at DESC`
  );

  res.render("public/listing", {
    title: "My Projects",
    posts: result.rows
  });
});

router.get("/updates", async (req, res) => {
  const result = await pool.query(
    `SELECT * FROM posts
     WHERE status='published' AND category='update'
     ORDER BY published_at DESC`
  );

  res.render("public/listing", {
    title: "Latest Updates",
    posts: result.rows
  });
});

router.get("/posts/:slug", async (req, res) => {
  const result = await pool.query(
    `SELECT * FROM posts
     WHERE slug=$1 AND status='published'`,
    [req.params.slug]
  );

  if (!result.rows.length) {
    return res.status(404).send("Article not found.");
  }

  res.render("public/detail", {
    post: result.rows[0]
  });
});

// Gallery
router.get("/gallery", async (req, res) => {
  const result = await pool.query(
    "SELECT * FROM media ORDER BY created_at DESC"
  );

  res.render("public/listing", {
    title: "Photo Gallery",
    posts: [],
    gallery: result.rows
  });
});

// Search engine files
router.get("/robots.txt", (req, res) => {
  res.type("text/plain").send(
    "User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /admin/\nSitemap: " +
    (process.env.SITE_URL || "https://example.com") +
    "/sitemap.xml"
  );
});

router.get("/sitemap.xml", async (req, res) => {
  const base = (process.env.SITE_URL || "").replace(/\/$/, "");

  if (!base.startsWith("https://")) {
    return res.status(503).send("Website domain not configured.");
  }

  const posts = await pool.query(
    `SELECT slug, updated_at FROM posts
     WHERE status='published'`
  );

  const pages = [
    "",
    "/about",
    "/history",
    "/education",
    "/achievements",
    "/projects",
    "/updates",
    "/gallery",
    "/contact"
  ];

  const urls = pages.map(page =>
    `<url><loc>${base}${page}</loc></url>`
  );

  for (const post of posts.rows) {
    urls.push(
      `<url><loc>${base}/posts/${encodeURIComponent(post.slug)}</loc></url>`
    );
  }

  res.type("application/xml").send(
    `<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      ${urls.join("")}
    </urlset>`
  );
});

module.exports = router;
