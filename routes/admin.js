
const express = require("express");
const { requireAdmin } = require("../middleware/auth");

const router = express.Router();

router.get("/dashboard", requireAdmin, (req, res) => {
  res.render("admin/dashboard", {
    adminEmail: req.session.adminEmail,
    csrfToken: req.session.csrfToken
  });
});

module.exports = router;
