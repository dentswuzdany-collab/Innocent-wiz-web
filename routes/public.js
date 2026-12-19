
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

// Make profile information available to public pages.
router.use(async (req, res, next) => {
  try {
    res.locals.profile = await getProfile();
    next();
  } catch (error) {
    next(error);
  }
});

// Homepage
router.get("/", async (req, res, next) => {
  try {
    const result = await pool.query(`
      SELECT * FROM posts
      WHERE status = 'published'
      ORDER BY published_at DESC
      LIMIT 6
    `);

    res.render("public/home", {
      posts: result.rows
    });
  } catch (error) {
    next(error);
  }
});

// About page
router.get("/about", (req, res) => {
  res.render("public/about");
});

// Contact page
router.get("/contact", (req, res) => {
  res.render("public/contact", {
    success: false,
    error: null
  });
});

// Submit contact message
router.post("/contact", contactLimit, async (req, res, next) => {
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
      `INSERT INTO messages (name, email, subject, message)
       VALUES ($1, $2, $3, $4)`,
      [name, email, subject, message]
    );

    res.render("public/contact", {
      success: true,
      error: null
    });
  } catch (error) {
    next(error);
  }
});

// Reusable public listing helper.
async function renderListing(res, title, category) {
  const result = await pool.query(
    `SELECT * FROM posts
     WHERE status = 'published' AND category = $1
     ORDER BY published_at DESC`,
    [category]
  );

  return res.render("public/listing", {
    title,
    posts: result.rows,
    gallery: []
  });
}

// History
router.get("/history", async (req, res, next) => {
  try {
    await renderListing(res, "My Personal History", "history");
  } catch (error) {
    next(error);
  }
});

// Education
router.get("/education", async (req, res, next) => {
  try {
    await renderListing(res, "Education", "education");
  } catch (error) {
    next(error);
  }
});

// Achievements
router.get("/achievements", async (req, res, next) => {
  try {
    await renderListing(res, "Achievements", "achievement");
  } catch (error) {
    next(error);
  }
});

// Projects
router.get("/projects", async (req, res, next) => {
  try {
    await renderListing(res, "My Projects", "project");
  } catch (error) {
    next(error);
  }
});

// Latest updates
router.get("/updates", async (req, res, next) => {
  try {
    await renderListing(res, "Latest Updates", "update");
  } catch (error) {
    next(error);
  }
});

// Individual published post
router.get("/posts/:slug", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT * FROM posts
       WHERE slug = $1 AND status = 'published'`,
      [req.params.slug]
    );

    if (!result.rows.length) {
      return res.status(404).send("Article not found.");
    }

    res.render("public/detail", {
      post: result.rows[0]
    });
  } catch (error) {
    next(error);
  }
});

// Photo gallery
router.get("/gallery", async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT * FROM media ORDER BY created_at DESC"
    );

    res.render("public/listing", {
      title: "Photo Gallery",
      posts: [],
      gallery: result.rows
    });
  } catch (error) {
    next(error);
  }
});

// Search engine instructions
router.get("/robots.txt", (req, res) => {
  const siteUrl = (
    process.env.SITE_URL || "https://innocent-wiz-web-3.onrender.com"
  ).replace(/\/$/, "");

  res.type("text/plain").send(
    "User-agent: *\n" +
    "Allow: /\n" +
    "Disallow: /admin\n" +
    "Disallow: /admin/\n" +
    "Sitemap: " + siteUrl + "/sitemap.xml"
  );
});

// Sitemap
router.get("/sitemap.xml", async (req, res, next) => {
  try {
    const base = (process.env.SITE_URL || "").replace(/\/$/, "");

    if (!base.startsWith("https://")) {
      return res.status(503).send("Website domain not configured.");
    }

    const posts = await pool.query(
      `SELECT slug, updated_at FROM posts
       WHERE status = 'published'`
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
  } catch (error) {
    next(error);
  }
});

module.exports = router;
