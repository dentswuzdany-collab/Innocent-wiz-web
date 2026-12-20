
const crypto = require("crypto");

function security(req, res, next) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  }

  res.locals.csrfToken = req.session.csrfToken;

  if (req.method === "POST") {
    const submitted =
      req.get("x-csrf-token") ||
      (req.body && req.body._csrf);

    const stored = req.session.csrfToken;

    if (
      typeof submitted !== "string" ||
      typeof stored !== "string" ||
      submitted.length !== stored.length ||
      !crypto.timingSafeEqual(
        Buffer.from(submitted),
        Buffer.from(stored)
      )
    ) {
      return res.status(403).send("Invalid security token.");
    }
  }

  next();
}

module.exports = security;
