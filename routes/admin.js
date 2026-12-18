
const express = require("express");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const { v2: cloudinary } = require("cloudinary");
const { Readable } = require("stream");
const crypto = require("crypto");

const { pool } = require("../db");
const { requireAdmin } = require("../middleware/auth");

const router = express.Router();

const categories = [
  "history",
  "education",
  "achievement",
  "project",
  "update"
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter(req, file, cb) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      return cb(new Error("Only JPG, PNG and WEBP images are allowed."));
    }

    cb(null, true);
  }
});

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

function slugify(value) {
  return value.toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 180);
}

function uploadImage(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      folder: "innocent-website",
      resource_type: "image"
    }, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });

    Readable.from(buffer).pipe(stream);
  });
}

// Protect all administrator routes.
router.use(requireAdmin);

// DASHBOARD
router.get("/dashboard", async (req, res) => {
  const [posts, messages, media] = await Promise.all([
    pool.query("SELECT COUNT(*)::int AS total FROM posts"),
    pool.query("SELECT COUNT(*)::int AS total FROM messages WHERE is_read = FALSE"),
    pool.query("SELECT COUNT(*)::int AS total FROM media")
  ]);

  res.render("admin/dashboard", {
    adminEmail: req.session.adminEmail,
    postCount: posts.rows[0].total,
    unreadMessages: messages.rows[0].total,
    imageCount: media.rows[0].total
  });
});

// LIST CONTENT
router.get("/posts", async (req, res) => {
  const result = await pool.query(
    "SELECT * FROM posts ORDER BY created_at DESC"
  );

  res.render("admin/posts", {
    posts: result.rows,
    categories
  });
});

// NEW CONTENT FORM
router.get("/posts/new", (req, res) => {
  res.render("admin/post-form", {
    post: null,
    categories
  });
});

// CREATE CONTENT
router.post("/posts", upload.single("image"), async (req, res) => {
  try {
    const title = String(req.body.title || "").trim();
    const content = String(req.body.content || "").trim();
    const category = String(req.body.category || "");
    const status = req.body.status === "published" ? "published" : "draft";

    if (!title || !content || !categories.includes(category)) {
      return res.status(400).send("Please complete all required fields.");
    }

    let imageUrl = null;

    if (req.file) {
      const uploaded = await uploadImage(req.file.buffer);
      imageUrl = uploaded.secure_url;

      await pool.query(
        `INSERT INTO media (url, public_id, description)
         VALUES ($1, $2, $3)`,
        [uploaded.secure_url, uploaded.public_id, title]
      );
    }

    const slug = slugify(title) + "-" +
      crypto.randomBytes(3).toString("hex");

    await pool.query(
      `INSERT INTO posts
       (title, slug, category, content, image_url, status, published_at)
       VALUES ($1,$2,$3,$4,$5,$6,
       CASE WHEN $6 = 'published' THEN NOW() ELSE NULL END)`,
      [title, slug, category, content, imageUrl, status]
    );

    res.redirect("/admin/posts");
  } catch (error) {
    console.error(error);
    res.status(500).send("Unable to save content. Check image configuration.");
  }
});

// EDIT CONTENT FORM
router.get("/posts/:id/edit", async (req, res) => {
  const result = await pool.query(
    "SELECT * FROM posts WHERE id = $1",
    [req.params.id]
  );

  if (!result.rows.length) {
    return res.status(404).send("Content not found.");
  }

  res.render("admin/post-form", {
    post: result.rows[0],
    categories
  });
});

// UPDATE CONTENT
router.post("/posts/:id/edit", upload.single("image"), async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM posts WHERE id = $1",
      [req.params.id]
    );

    if (!result.rows.length) {
      return res.status(404).send("Content not found.");
    }

    const oldPost = result.rows[0];
    const title = String(req.body.title || "").trim();
    const content = String(req.body.content || "").trim();
    const category = String(req.body.category || "");
    const status = req.body.status === "published" ? "published" : "draft";

    if (!title || !content || !categories.includes(category)) {
      return res.status(400).send("Invalid content information.");
    }

    let imageUrl = oldPost.image_url;

    if (req.file) {
      const uploaded = await uploadImage(req.file.buffer);
      imageUrl = uploaded.secure_url;

      await pool.query(
        `INSERT INTO media (url, public_id, description)
         VALUES ($1,$2,$3)`,
        [uploaded.secure_url, uploaded.public_id, title]
      );
    }

    await pool.query(
      `UPDATE posts SET
       title=$1, content=$2, category=$3,
       image_url=$4, status=$5,
       published_at=CASE
         WHEN $5='published' THEN COALESCE(published_at,NOW())
         ELSE NULL END,
       updated_at=NOW()
       WHERE id=$6`,
      [title, content, category, imageUrl, status, req.params.id]
    );

    res.redirect("/admin/posts");
  } catch (error) {
    console.error(error);
    res.status(500).send("Unable to update content.");
  }
});

// DELETE CONTENT
router.post("/posts/:id/delete", async (req, res) => {
  await pool.query(
    "DELETE FROM posts WHERE id = $1",
    [req.params.id]
  );

  res.redirect("/admin/posts");
});

// PROFILE MANAGEMENT
router.get("/profile", async (req, res) => {
  const result = await pool.query("SELECT * FROM settings");
  const profile = {};

  result.rows.forEach(row => {
    profile[row.setting_key] = row.setting_value;
  });

  res.render("admin/profile", { profile });
});

router.post("/profile", async (req, res) => {
  const fields = [
    "site_name",
    "full_name",
    "tagline",
    "biography",
    "email",
    "phone",
    "location",
    "facebook",
    "instagram",
    "linkedin",
    "profile_image"
  ];

  for (const field of fields) {
    const value = String(req.body[field] || "").trim();

    await pool.query(
      `INSERT INTO settings (setting_key, setting_value)
       VALUES ($1,$2)
       ON CONFLICT (setting_key)
       DO UPDATE SET setting_value=EXCLUDED.setting_value`,
      [field, value]
    );
  }

  res.redirect("/admin/profile");
});

// VISITOR MESSAGES
router.get("/messages", async (req, res) => {
  const result = await pool.query(
    "SELECT * FROM messages ORDER BY created_at DESC"
  );

  res.render("admin/messages", {
    messages: result.rows
  });
});

router.post("/messages/:id/read", async (req, res) => {
  await pool.query(
    "UPDATE messages SET is_read=TRUE WHERE id=$1",
    [req.params.id]
  );

  res.redirect("/admin/messages");
});

router.post("/messages/:id/delete", async (req, res) => {
  await pool.query(
    "DELETE FROM messages WHERE id=$1",
    [req.params.id]
  );

  res.redirect("/admin/messages");
});

// GALLERY MANAGEMENT

// Display uploaded photographs.
router.get("/gallery", async (req, res) => {
  const result = await pool.query(
    "SELECT * FROM media ORDER BY created_at DESC"
  );

  res.render("admin/gallery", {
    media: result.rows
  });
});

// Upload a photograph to Cloudinary and save its details in Neon.
router.post("/gallery", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).send("Select an image.");
    }

    const uploaded = await uploadImage(req.file.buffer);

    await pool.query(
      `INSERT INTO media (url, public_id, description)
       VALUES ($1,$2,$3)`,
      [
        uploaded.secure_url,
        uploaded.public_id,
        String(req.body.description || "").slice(0, 255)
      ]
    );

    res.redirect("/admin/gallery");
  } catch (error) {
    console.error(error);
    res.status(500).send("Image upload failed.");
  }
});

// DELETE A PHOTOGRAPH FROM THE GALLERY.
router.post("/gallery/:id/delete", async (req, res) => {
  try {
    const imageId = req.params.id;

    if (!/^\d+$/.test(imageId)) {
      return res.status(400).send("Invalid photograph ID.");
    }

    // Find the photograph in Neon.
    const result = await pool.query(
      "SELECT id, url, public_id FROM media WHERE id=$1",
      [imageId]
    );

    if (!result.rows.length) {
      return res.status(404).send("Photograph not found.");
    }

    const image = result.rows[0];

    // Prevent deletion if a post is still using this photograph.
    const postCheck = await pool.query(
      "SELECT id FROM posts WHERE image_url=$1 LIMIT 1",
      [image.url]
    );

    if (postCheck.rows.length) {
      return res.status(409).send(
        "This photograph is being used by a post. Change or remove the post image before deleting this photograph."
      );
    }

    // Remove the image from Cloudinary.
    if (image.public_id) {
      const cloudResult = await cloudinary.uploader.destroy(
        image.public_id,
        { resource_type: "image" }
      );

      if (
        cloudResult.result !== "ok" &&
        cloudResult.result !== "not found"
      ) {
        return res.status(500).send(
          "Cloudinary could not delete the photograph. The gallery record has been kept."
        );
      }
    }

    // Remove the photograph record from Neon.
    await pool.query(
      "DELETE FROM media WHERE id=$1",
      [imageId]
    );

    res.redirect("/admin/gallery");
  } catch (error) {
    console.error("Gallery deletion error:", error);
    res.status(500).send("Unable to delete photograph.");
  }
});

// ADMINISTRATOR PASSWORD

router.get("/password", (req, res) => {
  res.render("admin/password");
});

router.post("/change-password", async (req, res) => {
  const current = String(req.body.currentPassword || "");
  const next = String(req.body.newPassword || "");

  if (next.length < 12 || next.length > 72) {
    return res.status(400).send(
      "New password must be 12 to 72 characters."
    );
  }

  const result = await pool.query(
    "SELECT password_hash FROM admins WHERE id=$1",
    [req.session.adminId]
  );

  if (
    !result.rows.length ||
    !(await bcrypt.compare(current, result.rows[0].password_hash))
  ) {
    return res.status(403).send("Current password is incorrect.");
  }

  const hash = await bcrypt.hash(next, 12);

  await pool.query(
    "UPDATE admins SET password_hash=$1 WHERE id=$2",
    [hash, req.session.adminId]
  );

  req.session.destroy(() => res.redirect("/admin/login"));
});

module.exports = router;
