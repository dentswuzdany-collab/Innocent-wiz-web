
const crypto = require("crypto");

function verifyCsrf(req, res, next) {
  const submitted = req.body && req.body._csrf;
  const stored = req.session && req.session.csrfToken;

  if (
    typeof submitted !== "string" ||
    typeof stored !== "string" ||
    submitted.length !== stored.length ||
    !crypto.timingSafeEqual(
      Buffer.from(submitted),
      Buffer.from(stored)
    )
  ) {
    return res.status(403).send("Invalid security token. Refresh the page and try again.");
  }

  next();
}

function security(req, res, next) {
  if (!req.session) {
    return res.status(500).send("Session is not available.");
  }

  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  }

  res.locals.csrfToken = req.session.csrfToken;

  if (req.method !== "POST") {
    return next();
  }

  // Multer must read multipart form fields before CSRF validation.
  if (req.is("multipart/form-data")) {
    return next();
  }

  return verifyCsrf(req, res, next);
}

security.verifyCsrf = verifyCsrf;

module.exports = security;
