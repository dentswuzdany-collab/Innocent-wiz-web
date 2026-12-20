
const express = require("express");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const { v2: cloudinary } = require("cloudinary");
const { Readable } = require("stream");
const crypto = require("crypto");

const { pool } = require("../db");
const { requireAdmin } = require("../middleware/auth");
const { verifyCsrf } = require("../middleware/security");

const router = express.Router();

const categories = [
  "history",
  "education",
  "achievement",
  "project",
  "update"
];

// Image upload configuration
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter(req, file, cb) {
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      return cb(
        new Error("Only JPG, PNG and WEBP images are allowed.")
      );
    }

    cb(null, true);
  }
});

// Cloudinary configuration
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Generate URL-friendly content slugs
function slugify(value) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 180);
}

// Upload image to Cloudinary
function uploadImage(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "innocent-website",
        resource_type: "image"
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve(result);
      }
    );

    Readable.from(buffer).pipe(stream);
  });
}

// Validate post fields
function validatePost(body) {
  const title = String(body.title || "").trim();
  const content = String(body.content || "").trim();
  const category = String(body.category || "");
  const status =
    body.status === "published" ? "published" : "draft";

  if (!title || title.length > 255) {
    throw new Error("Enter a valid content title.");
  }

  if (!content) {
    throw new Error("Content description cannot be empty.");
  }

  if (!categories.includes(category)) {
    throw new Error("Select a valid content category.");
  }

  return { title, content, category, status };
}

// Protect administrator routes
router.use(requireAdmin);


// =====================================================
// DASHBOARD
// =====================================================

router.get("/dashboard", async (req, res, next) => {
  try {
    const [posts, messages, media] = await Promise.all([
      pool.query(
        "SELECT COUNT(*)::int AS total FROM posts"
      ),
      pool.query(
        "SELECT COUNT(*)::int AS total FROM messages WHERE is_read = FALSE"
      ),
      pool.query(
        "SELECT COUNT(*)::int AS total FROM media"
      )
    ]);

    res.render("admin/dashboard", {
      adminEmail: req.session.adminEmail,
      postCount: posts.rows[0].total,
      unreadMessages: messages.rows[0].total,
      imageCount: media.rows[0].total
    });
  } catch (error) {
    next(error);
  }
});


// =====================================================
// CONTENT MANAGEMENT
// =====================================================

// List content
router.get("/posts", async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT * FROM posts ORDER BY created_at DESC"
    );

    res.render("admin/posts", {
      posts: result.rows,
      categories
    });
  } catch (error) {
    next(error);
  }
});

// Display new content form
router.get("/posts/new", (req, res) => {
  res.render("admin/post-form", {
    post: null,
    categories
  });
});

// Create new content
router.post(
  "/posts",
  upload.single("image"),
  verifyCsrf,
  async (req, res, next) => {
    try {
      const {
        title,
        content,
        category,
        status
      } = validatePost(req.body);

      let imageUrl = null;

      // Upload optional photograph
      if (req.file) {
        const uploaded = await uploadImage(req.file.buffer);

        imageUrl = uploaded.secure_url;

        await pool.query(
          `INSERT INTO media
           (url, public_id, description)
           VALUES ($1, $2, $3)`,
          [
            uploaded.secure_url,
            uploaded.public_id,
            title
          ]
        );
      }

      const slug =
        (slugify(title) || "post") +
        "-" +
        crypto.randomBytes(3).toString("hex");

      // Use a separate Boolean parameter for publication.
      // This prevents PostgreSQL parameter type conflicts.
      const isPublished = status === "published";

      await pool.query(
        `INSERT INTO posts
         (
           title,
           slug,
           category,
           content,
           image_url,
           status,
           published_at
         )
         VALUES (
           $1,
           $2,
           $3,
           $4,
           $5,
           $6,
           CASE WHEN $7::boolean THEN NOW() ELSE NULL END
         )`,
        [
          title,
          slug,
          category,
          content,
          imageUrl,
          status,
          isPublished
        ]
      );

      res.redirect("/admin/posts");

    } catch (error) {
      console.error("Create content error:", error);
      next(error);
    }
  }
);


// Display edit form
router.get("/posts/:id/edit", async (req, res, next) => {
  try {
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

  } catch (error) {
    next(error);
  }
});


// Update existing content
router.post(
  "/posts/:id/edit",
  upload.single("image"),
  verifyCsrf,
  async (req, res, next) => {
    try {
      const result = await pool.query(
        "SELECT * FROM posts WHERE id = $1",
        [req.params.id]
      );

      if (!result.rows.length) {
        return res.status(404).send("Content not found.");
      }

      const oldPost = result.rows[0];

      const {
        title,
        content,
        category,
        status
      } = validatePost(req.body);

      let imageUrl = oldPost.image_url;

      // Replace image only when a new one is supplied
      if (req.file) {
        const uploaded = await uploadImage(req.file.buffer);

        imageUrl = uploaded.secure_url;

        await pool.query(
          `INSERT INTO media
           (url, public_id, description)
           VALUES ($1, $2, $3)`,
          [
            uploaded.secure_url,
            uploaded.public_id,
            title
          ]
        );
      }

      const isPublished = status === "published";

      await pool.query(
        `UPDATE posts
         SET
           title = $1,
           content = $2,
           category = $3,
           image_url = $4,
           status = $5,
           published_at = CASE
             WHEN $7::boolean
             THEN COALESCE(published_at, NOW())
             ELSE NULL
           END,
           updated_at = NOW()
         WHERE id = $6`,
        [
          title,
          content,
          category,
          imageUrl,
          status,
          req.params.id,
          isPublished
        ]
      );

      res.redirect("/admin/posts");

    } catch (error) {
      console.error("Update content error:", error);
      next(error);
    }
  }
);


// Delete content
router.post("/posts/:id/delete", async (req, res, next) => {
  try {
    await pool.query(
      "DELETE FROM posts WHERE id = $1",
      [req.params.id]
    );

    res.redirect("/admin/posts");

  } catch (error) {
    next(error);
  }
});


// =====================================================
// PROFILE MANAGEMENT
// ===================================================
// Display profile settings.
router.get("/profile", async (req, res) => {
  const result = await pool.query("SELECT * FROM settings");
  const profile = {};

  result.rows.forEach(row => {
    profile[row.setting_key] = row.setting_value;
  });

  res.render("admin/profile", { profile });
});


// UPLOAD PROFILE PICTURE DIRECTLY FROM DEVICE.
router.post(
  "/profile/image",
  upload.single("profile_image"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "Please select a photograph."
        });
      }

      const uploaded = await uploadImage(req.file.buffer);

      await pool.query(
        `INSERT INTO settings (setting_key, setting_value)
         VALUES ('profile_image', $1)
         ON CONFLICT (setting_key)
         DO UPDATE SET setting_value = EXCLUDED.setting_value`,
        [uploaded.secure_url]
      );

      res.json({
        success: true,
        message: "Profile picture uploaded successfully.",
        imageUrl: uploaded.secure_url
      });

    } catch (error) {
      console.error("Profile image upload error:", error);

      res.status(500).json({
        success: false,
        message: "Unable to upload profile picture. Check Cloudinary configuration."
      });
    }
  }
);


// SAVE OTHER PROFILE INFORMATION.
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
    "linkedin"
  ];

  try {
    for (const field of fields) {
      const value = String(req.body[field] || "").trim();

      await pool.query(
        `INSERT INTO settings (setting_key, setting_value)
         VALUES ($1, $2)
         ON CONFLICT (setting_key)
         DO UPDATE SET setting_value = EXCLUDED.setting_value`,
        [field, value]
      );
    }

    res.redirect("/admin/profile");

  } catch (error) {
    console.error("Profile update error:", error);
    res.status(500).send("Unable to save profile information.");
  }
});
 =====================================================
// VISITOR MESSAGES
// =====================================================

router.get("/messages", async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT * FROM messages ORDER BY created_at DESC"
    );

    res.render("admin/messages", {
      messages: result.rows
    });

  } catch (error) {
    next(error);
  }
});

router.post("/messages/:id/read", async (req, res, next) => {
  try {
    await pool.query(
      "UPDATE messages SET is_read = TRUE WHERE id = $1",
      [req.params.id]
    );

    res.redirect("/admin/messages");

  } catch (error) {
    next(error);
  }
});

router.post("/messages/:id/delete", async (req, res, next) => {
  try {
    await pool.query(
      "DELETE FROM messages WHERE id = $1",
      [req.params.id]
    );

    res.redirect("/admin/messages");

  } catch (error) {
    next(error);
  }
});


// =====================================================
// GALLERY MANAGEMENT
// =====================================================

// Display photographs
router.get("/gallery", async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT * FROM media ORDER BY created_at DESC"
    );

    res.render("admin/gallery", {
      media: result.rows
    });

  } catch (error) {
    next(error);
  }
});


// Upload photograph
router.post(
  "/gallery",
  upload.single("image"),
  verifyCsrf,
  async (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).send("Select an image.");
      }

      const uploaded = await uploadImage(req.file.buffer);

      await pool.query(
        `INSERT INTO media
         (url, public_id, description)
         VALUES ($1, $2, $3)`,
        [
          uploaded.secure_url,
          uploaded.public_id,
          String(req.body.description || "").slice(0, 255)
        ]
      );

      res.redirect("/admin/gallery");

    } catch (error) {
      console.error("Gallery upload error:", error);
      next(error);
    }
  }
);


// Delete photograph
router.post("/gallery/:id/delete", async (req, res, next) => {
  try {
    const imageId = req.params.id;

    if (!/^\d+$/.test(imageId)) {
      return res.status(400).send("Invalid photograph ID.");
    }

    const result = await pool.query(
      "SELECT id, url, public_id FROM media WHERE id = $1",
      [imageId]
    );

    if (!result.rows.length) {
      return res.status(404).send("Photograph not found.");
    }

    const image = result.rows[0];

    // Prevent deleting images used by existing posts
    const postCheck = await pool.query(
      "SELECT id FROM posts WHERE image_url = $1 LIMIT 1",
      [image.url]
    );

    if (postCheck.rows.length) {
      return res.status(409).send(
        "This photograph is being used by a post. Change or remove the post image first."
      );
    }

    // Delete from Cloudinary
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
          "Cloudinary could not delete the photograph."
        );
      }
    }

    // Delete database record
    await pool.query(
      "DELETE FROM media WHERE id = $1",
      [imageId]
    );

    res.redirect("/admin/gallery");

  } catch (error) {
    console.error("Gallery deletion error:", error);
    next(error);
  }
});


// =====================================================
// ADMINISTRATOR PASSWORD
// =====================================================

router.get("/password", (req, res) => {
  res.render("admin/password");
});

router.post("/change-password", async (req, res, next) => {
  try {
    const current = String(req.body.currentPassword || "");
    const newPassword = String(req.body.newPassword || "");

    if (
      newPassword.length < 12 ||
      newPassword.length > 72
    ) {
      return res.status(400).send(
        "New password must be between 12 and 72 characters."
      );
    }

    const result = await pool.query(
      "SELECT password_hash FROM admins WHERE id = $1",
      [req.session.adminId]
    );

    if (
      !result.rows.length ||
      !(await bcrypt.compare(
        current,
        result.rows[0].password_hash
      ))
    ) {
      return res.status(403).send(
        "Current password is incorrect."
      );
    }

    const hash = await bcrypt.hash(newPassword, 12);

    await pool.query(
      "UPDATE admins SET password_hash = $1 WHERE id = $2",
      [hash, req.session.adminId]
    );

    req.session.destroy(() => {
      res.redirect("/admin/login");
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
