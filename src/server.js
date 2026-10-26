
"use strict";

require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const initSqlJs = require("sql.js");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();

app.set("trust proxy", 1);

const PORT = Number(process.env.PORT) || 3000;
const NODE_ENV = process.env.NODE_ENV || "development";
const IS_PRODUCTION = NODE_ENV === "production";
const SESSION_SECRET = process.env.SESSION_SECRET;

const ROOT_DIR = path.join(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const UPLOAD_DIR = path.resolve(
  process.env.UPLOAD_DIR || path.join(ROOT_DIR, "uploads")
);
const DB_PATH = path.join(DATA_DIR, "cine.sqlite");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

if (IS_PRODUCTION && (!SESSION_SECRET || SESSION_SECRET.length < 32)) {
  throw new Error("Define SESSION_SECRET com pelo menos 32 caracteres.");
}

if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  console.warn("AVISO: configura SESSION_SECRET no ficheiro .env.");
}

let db;
let databaseReady = false;

function saveDatabase() {
  if (!db) throw new Error("Base de dados não inicializada.");
  fs.writeFileSync(DB_PATH, Buffer.from(db.export()));
}

function getOne(sql, params = []) {
  const statement = db.prepare(sql);
  try {
    statement.bind(params);
    return statement.step() ? statement.getAsObject() : null;
  } finally {
    statement.free();
  }
}

function getAll(sql, params = []) {
  const statement = db.prepare(sql);
  try {
    statement.bind(params);
    const rows = [];
    while (statement.step()) rows.push(statement.getAsObject());
    return rows;
  } finally {
    statement.free();
  }
}

function run(sql, params = []) {
  db.run(sql, params);
  saveDatabase();
}

function getColumns(tableName) {
  const result = db.exec(`PRAGMA table_info("${tableName}")`);
  return result.length
    ? result[0].values.map(column => String(column[1]))
    : [];
}

function publicUser(user) {
  if (!user) return null;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    avatar_path: user.avatar_path || null,
    created_at: user.created_at
  };
}

function requireAuth(req, res, next) {
  if (!req.session?.userId) {
    return res.status(401).json({
      error: "Inicia sessão para continuar."
    });
  }

  try {
    const user = getOne(
      `SELECT id, name, email, role, created_at
       FROM users WHERE id = ?`,
      [req.session.userId]
    );

    if (!user) {
      return req.session.destroy(() => {
        res.status(401).json({ error: "A sessão expirou." });
      });
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({
      error: "Não tens autorização para executar esta operação."
    });
  }
  next();
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateEvent(body = {}) {
  const title = String(body.title || "").trim();
  const description = String(body.description || "").trim();
  const date = String(body.date || body.event_date || "").trim();
  const location = String(body.location || "").trim();
  const category = String(body.category || "").trim();
  const price = Number(body.price ?? body.price_mzn ?? 0);
  const image_url = String(body.image_url || "").trim();

  if (title.length < 2 || title.length > 150) {
    return { error: "O título deve ter entre 2 e 150 caracteres." };
  }

  if (description.length > 10000) {
    return { error: "A descrição é demasiado longa." };
  }

  if (!date || date.length > 100 || Number.isNaN(Date.parse(date))) {
    return { error: "Indica uma data válida para o evento." };
  }

  if (!location || location.length > 200) {
    return { error: "Indica um local válido, até 200 caracteres." };
  }

  if (category.length > 80) {
    return { error: "A categoria é demasiado longa." };
  }

  if (!Number.isFinite(price) || price < 0 || price > 100000000) {
    return { error: "O preço indicado não é válido." };
  }

  if (image_url.length > 2000) {
    return { error: "O endereço da imagem é demasiado longo." };
  }

  return { title, description, date, location, category, price, image_url };
}

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, UPLOAD_DIR),
  filename: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    callback(null, `${Date.now()}-${crypto.randomUUID()}${extension}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const allowed = new Set([
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif"
    ]);

    if (!allowed.has(file.mimetype)) {
      return callback(new Error("Usa uma imagem JPG, PNG, WEBP ou GIF."));
    }

    callback(null, true);
  }
});

function uploadedImagePath(req) {
  return req.file ? `/uploads/${req.file.filename}` : null;
}

function removeUploadedFile(imageUrl) {
  if (!imageUrl || !imageUrl.startsWith("/uploads/")) return;

  const filename = path.basename(imageUrl);
  const filePath = path.join(UPLOAD_DIR, filename);

  if (fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch (error) {
      console.error("Não foi possível remover a imagem:", error.message);
    }
  }
}

async function initialiseDatabase() {
  const SQL = await initSqlJs();

  db = fs.existsSync(DB_PATH)
    ? new SQL.Database(fs.readFileSync(DB_PATH))
    : new SQL.Database();

  db.run("PRAGMA foreign_keys = ON");

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      created_at TEXT NOT NULL
    )
  `);

  // Migração de utilizadores: adicionar avatar_path se faltar.
  let userColumns = getColumns("users");

  if (!userColumns.includes("avatar_path")) {
    db.run("ALTER TABLE users ADD COLUMN avatar_path TEXT DEFAULT NULL");
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      date TEXT DEFAULT '',
      location TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    )
  `);

  // Migração de eventos existentes.
  let eventColumns = getColumns("events");

  const eventMigrations = [
    ["date", "TEXT DEFAULT ''"],
    ["location", "TEXT DEFAULT ''"],
    ["image_url", "TEXT DEFAULT ''"],
    ["status", "TEXT DEFAULT 'pending'"],
    ["category", "TEXT DEFAULT ''"],
    ["price", "REAL DEFAULT 0"]
  ];

  for (const [column, definition] of eventMigrations) {
    if (!eventColumns.includes(column)) {
      db.run(`ALTER TABLE events ADD COLUMN "${column}" ${definition}`);
    }
  }

  // Se uma versão anterior usava event_date, preservar as datas.
  eventColumns = getColumns("events");

  if (eventColumns.includes("event_date")) {
    db.run(`
      UPDATE events
      SET date = event_date
      WHERE (date IS NULL OR date = '')
        AND event_date IS NOT NULL
    `);
  }

  // Preservar compatibilidade com instalações antigas que tenham
  // a coluna event_date como NOT NULL.
  if (!eventColumns.includes("event_date")) {
    db.run("ALTER TABLE events ADD COLUMN event_date TEXT DEFAULT ''");
  }

  eventColumns = getColumns("events");

  if (eventColumns.includes("price_mzn")) {
    db.run(`
      UPDATE events
      SET price = price_mzn
      WHERE (price IS NULL OR price = 0)
        AND price_mzn IS NOT NULL
    `);
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      event_id INTEGER NOT NULL,
      ticket_code TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'cancelled', 'used')),
      payment_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (event_id) REFERENCES events(id)
    )
  `);

  db.run("CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)");
  db.run("CREATE INDEX IF NOT EXISTS idx_events_status ON events(status)");
  db.run("CREATE INDEX IF NOT EXISTS idx_tickets_user ON tickets(user_id)");
  db.run("CREATE INDEX IF NOT EXISTS idx_tickets_event ON tickets(event_id)");

  saveDatabase();

  const adminEmail = String(process.env.ADMIN_EMAIL || "")
    .trim()
    .toLowerCase();
  const adminPassword = String(process.env.ADMIN_PASSWORD || "");

  if (adminEmail && adminPassword) {
    if (!validEmail(adminEmail)) {
      throw new Error("ADMIN_EMAIL inválido.");
    }

    if (adminPassword.length < 12) {
      throw new Error(
        "ADMIN_PASSWORD deve ter pelo menos 12 caracteres."
      );
    }

    const existingAdmin = getOne(
      "SELECT id, role FROM users WHERE LOWER(email) = LOWER(?)",
      [adminEmail]
    );

    const passwordHash = await bcrypt.hash(adminPassword, 12);

    if (!existingAdmin) {
      run(
        `INSERT INTO users
          (name, email, password_hash, role, created_at)
         VALUES (?, ?, ?, 'admin', ?)`,
        [
          String(process.env.ADMIN_NAME || "Administrador").trim(),
          adminEmail,
          passwordHash,
          new Date().toISOString()
        ]
      );
    } else {
      run(
        `UPDATE users
         SET password_hash = ?, role = 'admin'
         WHERE id = ?`,
        [passwordHash, existingAdmin.id]
      );
    }
  }

  databaseReady = true;
  console.log("Base de dados SQLite pronta.");
}

app.disable("x-powered-by");

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      fontSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"]
    }
  }
}));

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));

app.use((req, res, next) => {
  if (!databaseReady) {
    return res.status(503).json({
      error: "O servidor está a preparar a base de dados."
    });
  }
  next();
});

app.use(session({
  name: "cine.sid",
  secret: SESSION_SECRET || "desenvolvimento-cine-qrcode-seguro-local",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000
  }
}));

app.use("/uploads", express.static(UPLOAD_DIR, {
  index: false,
  maxAge: "1d"
}));

// -------------------- PERFIL --------------------

app.get("/api/profile", requireAuth, (req, res, next) => {
  try {
    const user = getOne(
      `SELECT id, name, email, role, avatar_path, created_at
       FROM users WHERE id = ?`,
      [req.user.id]
    );

    const stats = getOne(
      "SELECT COUNT(*) AS ticketCount FROM tickets WHERE user_id = ?",
      [req.user.id]
    );

    res.json({
      user: publicUser(user),
      ticketCount: Number(stats?.ticketCount || 0)
    });
  } catch (error) {
    next(error);
  }
});

app.put("/api/profile", requireAuth, async (req, res, next) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");

    const currentUser = getOne(
      `SELECT id, name, email, role, password_hash, avatar_path, created_at
       FROM users WHERE id = ?`,
      [req.user.id]
    );

    if (!currentUser) {
      return res.status(404).json({ error: "Utilizador não encontrado." });
    }

    if (currentPassword || newPassword) {
      if (!currentPassword || !newPassword) {
        return res.status(400).json({
          error: "Preenche a palavra-passe actual e a nova palavra-passe."
        });
      }

      if (newPassword.length < 8 || newPassword.length > 128) {
        return res.status(400).json({
          error: "A nova palavra-passe deve ter entre 8 e 128 caracteres."
        });
      }

      const passwordMatches = await bcrypt.compare(
        currentPassword,
        currentUser.password_hash
      );

      if (!passwordMatches) {
        return res.status(401).json({
          error: "A palavra-passe actual está incorrecta."
        });
      }

      run(
        "UPDATE users SET password_hash = ? WHERE id = ?",
        [await bcrypt.hash(newPassword, 12), req.user.id]
      );

      return res.json({
        message: "Palavra-passe actualizada com sucesso."
      });
    }

    if (name.length < 2 || name.length > 80 || !validEmail(email)) {
      return res.status(400).json({
        error: "Indica um nome válido e um email válido."
      });
    }

    const existingUser = getOne(
      "SELECT id FROM users WHERE email = ? AND id != ?",
      [email, req.user.id]
    );

    if (existingUser) {
      return res.status(409).json({
        error: "Este email já está associado a outra conta."
      });
    }

    run(
      "UPDATE users SET name = ?, email = ? WHERE id = ?",
      [name, email, req.user.id]
    );

    const updatedUser = getOne(
      `SELECT id, name, email, role, avatar_path, created_at
       FROM users WHERE id = ?`,
      [req.user.id]
    );

    res.json({
      message: "Perfil actualizado com sucesso.",
      user: publicUser(updatedUser)
    });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/profile/avatar",
  requireAuth,
  upload.single("avatar"),
  (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: "Selecciona uma fotografia primeiro."
        });
      }

      const current = getOne(
        "SELECT avatar_path FROM users WHERE id = ?",
        [req.user.id]
      );

      if (!current) {
        removeUploadedFile(`/uploads/${req.file.filename}`);
        return res.status(404).json({
          error: "Utilizador não encontrado."
        });
      }

      const avatarUrl = `/uploads/${req.file.filename}`;

      run(
        "UPDATE users SET avatar_path = ? WHERE id = ?",
        [avatarUrl, req.user.id]
      );

      if (current.avatar_path && current.avatar_path !== avatarUrl) {
        removeUploadedFile(current.avatar_path);
      }

      const updatedUser = getOne(
        `SELECT id, name, email, role, avatar_path, created_at
         FROM users WHERE id = ?`,
        [req.user.id]
      );

      res.json({
        message: "Fotografia actualizada com sucesso.",
        user: publicUser(updatedUser),
        avatar_path: avatarUrl
      });
    } catch (error) {
      if (req.file) {
        removeUploadedFile(`/uploads/${req.file.filename}`);
      }
      next(error);
    }
  }
);

app.delete("/api/profile", requireAuth, async (req, res, next) => {
  try {
    const password = String(req.body?.password || "");

    if (!password) {
      return res.status(400).json({
        error: "Introduz a tua palavra-passe para confirmar."
      });
    }

    const user = getOne(
      "SELECT id, role, password_hash, avatar_path FROM users WHERE id = ?",
      [req.user.id]
    );

    if (!user) {
      return res.status(404).json({ error: "Conta não encontrada." });
    }

    if (!(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({
        error: "A palavra-passe está incorrecta."
      });
    }

    if (user.role === "admin") {
      return res.status(403).json({
        error: "A conta de administrador não pode ser eliminada nesta página."
      });
    }

    const tickets = getOne(
      "SELECT COUNT(*) AS total FROM tickets WHERE user_id = ?",
      [user.id]
    );

    if (Number(tickets?.total || 0) > 0) {
      return res.status(409).json({
        error: "A conta tem bilhetes associados. Contacta o administrador para tratar da eliminação sem perder o histórico."
      });
    }

    run("DELETE FROM users WHERE id = ?", [user.id]);

    if (user.avatar_path) removeUploadedFile(user.avatar_path);

    req.session.destroy(error => {
      if (error) {
        console.error("Erro ao terminar a sessão:", error);
        return res.status(500).json({
          error: "A conta foi eliminada, mas não foi possível terminar a sessão."
        });
      }

      res.clearCookie("cine.sid", {
        httpOnly: true,
        secure: IS_PRODUCTION,
        sameSite: "lax"
      });

      res.json({
        ok: true,
        message: "Conta eliminada com sucesso."
      });
    });
  } catch (error) {
    next(error);
  }
});

// -------------------- AUTENTICAÇÃO --------------------

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/auth/register", async (req, res, next) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({
        error: "O nome deve ter entre 2 e 80 caracteres."
      });
    }

    if (!validEmail(email) || email.length > 254) {
      return res.status(400).json({ error: "Indica um email válido." });
    }

    if (password.length < 10 || password.length > 128) {
      return res.status(400).json({
        error: "A palavra-passe deve ter entre 10 e 128 caracteres."
      });
    }

    if (getOne("SELECT id FROM users WHERE email = ?", [email])) {
      return res.status(409).json({
        error: "Este email já está registado."
      });
    }

    run(
      `INSERT INTO users (name, email, password_hash, role, created_at)
       VALUES (?, ?, ?, 'customer', ?)`,
      [
        name,
        email,
        await bcrypt.hash(password, 12),
        new Date().toISOString()
      ]
    );

    const user = getOne(
      `SELECT id, name, email, role, avatar_path, created_at
       FROM users WHERE email = ?`,
      [email]
    );

    req.session.regenerate(error => {
      if (error) return next(error);

      req.session.userId = user.id;

      req.session.save(saveError => {
        if (saveError) return next(saveError);

        res.status(201).json({
          message: "Cadastro efectuado.",
          user: publicUser(user)
        });
      });
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!email || !password) {
      return res.status(400).json({
        error: "Preenche o email e a palavra-passe."
      });
    }

    const user = getOne(
      "SELECT * FROM users WHERE LOWER(email) = LOWER(?)",
      [email]
    );

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({
        error: "Email ou palavra-passe incorrectos."
      });
    }

    req.session.regenerate(error => {
      if (error) return next(error);

      req.session.userId = user.id;

      req.session.save(saveError => {
        if (saveError) return next(saveError);

        res.json({
          message: "Sessão iniciada.",
          user: publicUser(user)
        });
      });
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/auth/me", (req, res) => {
  if (!req.session?.userId) {
    return res.status(401).json({
      error: "Não existe uma sessão activa."
    });
  }

  const user = getOne(
    `SELECT id, name, email, role, avatar_path, created_at
     FROM users WHERE id = ?`,
    [req.session.userId]
  );

  if (!user) {
    return res.status(401).json({
      error: "Sessão inválida."
    });
  }

  res.json({ user: publicUser(user) });
});

app.post("/api/auth/logout", (req, res) => {
  if (!req.session) {
    return res.json({ message: "Sessão terminada." });
  }

  req.session.destroy(error => {
    if (error) {
      return res.status(500).json({
        error: "Não foi possível terminar a sessão."
      });
    }

    res.clearCookie("cine.sid", {
      httpOnly: true,
      secure: IS_PRODUCTION,
      sameSite: "lax"
    });

    res.json({ message: "Sessão terminada." });
  });
});

// -------------------- EVENTOS PÚBLICOS --------------------

app.get("/api/events", (_req, res, next) => {
  try {
    const events = getAll(
      `SELECT id, title, description, date, date AS event_date,
              location, image_url, category, price, price AS price_mzn,
              status, created_at
       FROM events
       WHERE status IN ('published', 'approved')
       ORDER BY date ASC`
    );

    res.json({ events });
  } catch (error) {
    next(error);
  }
});

// -------------------- ADMINISTRAÇÃO: EVENTOS --------------------

app.get("/api/admin/events", requireAuth, requireAdmin, (_req, res, next) => {
  try {
    res.json({
      events: getAll("SELECT * FROM events ORDER BY created_at DESC")
    });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/admin/events",
  requireAuth,
  requireAdmin,
  upload.single("image"),
  (req, res, next) => {
    try {
      const body = { ...req.body };
      if (uploadedImagePath(req)) body.image_url = uploadedImagePath(req);

      const event = validateEvent(body);

      if (event.error) {
        if (req.file) removeUploadedFile(body.image_url);
        return res.status(400).json({ error: event.error });
      }

      const now = new Date().toISOString();

      // Escreve nas duas colunas para manter compatibilidade com
      // bases de dados antigas que possam exigir event_date.
      run(
        `INSERT INTO events
          (title, description, date, event_date, location, image_url,
           category, price, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', ?)`,
        [
          event.title,
          event.description,
          event.date,
          event.date,
          event.location,
          event.image_url,
          event.category,
          event.price,
          now
        ]
      );

      res.status(201).json({
        message: "Evento criado e publicado.",
        event: getOne("SELECT * FROM events WHERE id = last_insert_rowid()")
      });
    } catch (error) {
      if (req.file) removeUploadedFile(`/uploads/${req.file.filename}`);
      next(error);
    }
  }
);

app.put(
  "/api/admin/events/:id",
  requireAuth,
  requireAdmin,
  upload.single("image"),
  (req, res, next) => {
    try {
      const id = Number(req.params.id);

      if (!Number.isInteger(id) || id < 1) {
        if (req.file) removeUploadedFile(`/uploads/${req.file.filename}`);
        return res.status(400).json({ error: "ID de evento inválido." });
      }

      const existing = getOne("SELECT * FROM events WHERE id = ?", [id]);

      if (!existing) {
        if (req.file) removeUploadedFile(`/uploads/${req.file.filename}`);
        return res.status(404).json({ error: "Evento não encontrado." });
      }

      const body = { ...req.body };

      if (uploadedImagePath(req)) {
        body.image_url = uploadedImagePath(req);
      } else {
        body.image_url = body.image_url ?? existing.image_url;
      }

      const event = validateEvent(body);

      if (event.error) {
        if (req.file) removeUploadedFile(`/uploads/${req.file.filename}`);
        return res.status(400).json({ error: event.error });
      }

      run(
        `UPDATE events
         SET title = ?, description = ?, date = ?, event_date = ?,
             location = ?, image_url = ?, category = ?, price = ?
         WHERE id = ?`,
        [
          event.title,
          event.description,
          event.date,
          event.date,
          event.location,
          event.image_url,
          event.category,
          event.price,
          id
        ]
      );

      if (req.file && existing.image_url !== event.image_url) {
        removeUploadedFile(existing.image_url);
      }

      res.json({
        message: "Evento actualizado.",
        event: getOne("SELECT * FROM events WHERE id = ?", [id])
      });
    } catch (error) {
      if (req.file) removeUploadedFile(`/uploads/${req.file.filename}`);
      next(error);
    }
  }
);

app.patch(
  "/api/admin/events/:id/status",
  requireAuth,
  requireAdmin,
  (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body?.status || "").trim();
      const allowed = [
        "pending",
        "published",
        "approved",
        "rejected",
        "cancelled"
      ];

      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: "ID de evento inválido." });
      }

      if (!allowed.includes(status)) {
        return res.status(400).json({ error: "Estado de evento inválido." });
      }

      if (!getOne("SELECT id FROM events WHERE id = ?", [id])) {
        return res.status(404).json({ error: "Evento não encontrado." });
      }

      run("UPDATE events SET status = ? WHERE id = ?", [status, id]);

      res.json({
        message: "Estado actualizado.",
        event: getOne("SELECT * FROM events WHERE id = ?", [id])
      });
    } catch (error) {
      next(error);
    }
  }
);

app.delete(
  "/api/admin/events/:id",
  requireAuth,
  requireAdmin,
  (req, res, next) => {
    try {
      const id = Number(req.params.id);

      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: "ID de evento inválido." });
      }

      const event = getOne("SELECT * FROM events WHERE id = ?", [id]);

      if (!event) {
        return res.status(404).json({ error: "Evento não encontrado." });
      }

      const tickets = getOne(
        "SELECT COUNT(*) AS total FROM tickets WHERE event_id = ?",
        [id]
      );

      if (Number(tickets?.total || 0) > 0) {
        return res.status(409).json({
          error: "Este evento tem tickets associados. Cancela o evento em vez de o eliminar."
        });
      }

      run("DELETE FROM events WHERE id = ?", [id]);
      removeUploadedFile(event.image_url);

      res.json({ message: "Evento eliminado." });
    } catch (error) {
      next(error);
    }
  }
);

// -------------------- ADMINISTRAÇÃO: UTILIZADORES --------------------

app.get("/api/admin/users", requireAuth, requireAdmin, (_req, res, next) => {
  try {
    const users = getAll(
      `SELECT u.id, u.name, u.email, u.role, u.created_at,
              COUNT(t.id) AS ticket_count
       FROM users u
       LEFT JOIN tickets t ON t.user_id = u.id
       GROUP BY u.id
       ORDER BY u.created_at DESC`
    );

    res.json({ users });
  } catch (error) {
    next(error);
  }
});

app.post("/api/admin/users", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const inputRole = String(req.body?.role || "customer");
    const role = inputRole === "user" ? "customer" : inputRole;

    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({
        error: "O nome deve ter entre 2 e 80 caracteres."
      });
    }

    if (!validEmail(email) || email.length > 254) {
      return res.status(400).json({ error: "Email inválido." });
    }

    if (password.length < 10 || password.length > 128) {
      return res.status(400).json({
        error: "A palavra-passe deve ter entre 10 e 128 caracteres."
      });
    }

    if (!["admin", "customer"].includes(role)) {
      return res.status(400).json({
        error: "Tipo de utilizador inválido."
      });
    }

    if (getOne("SELECT id FROM users WHERE email = ? COLLATE NOCASE", [email])) {
      return res.status(409).json({
        error: "Este email já está registado."
      });
    }

    run(
      `INSERT INTO users (name, email, password_hash, role, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [
        name,
        email,
        await bcrypt.hash(password, 12),
        role,
        new Date().toISOString()
      ]
    );

    res.status(201).json({
      message: "Utilizador criado.",
      user: getOne(
        `SELECT id, name, email, role, avatar_path, created_at
         FROM users WHERE email = ?`,
        [email]
      )
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/admin/users/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ error: "ID de utilizador inválido." });
    }

    const existing = getOne("SELECT * FROM users WHERE id = ?", [id]);

    if (!existing) {
      return res.status(404).json({ error: "Utilizador não encontrado." });
    }

    if (id === req.user.id && req.body?.role && req.body.role !== "admin") {
      return res.status(400).json({
        error: "Não podes retirar a tua própria função de administrador."
      });
    }

    const name = String(req.body?.name ?? existing.name).trim();
    const email = String(req.body?.email ?? existing.email).trim().toLowerCase();
    const inputRole = String(req.body?.role ?? existing.role);
    const role = inputRole === "user" ? "customer" : inputRole;
    const password = String(req.body?.password || "");

    if (name.length < 2 || name.length > 80 || !validEmail(email)) {
      return res.status(400).json({ error: "Nome ou email inválido." });
    }

    if (!["admin", "customer"].includes(role)) {
      return res.status(400).json({
        error: "Tipo de utilizador inválido."
      });
    }

    if (password && (password.length < 10 || password.length > 128)) {
      return res.status(400).json({
        error: "A palavra-passe deve ter entre 10 e 128 caracteres."
      });
    }

    if (getOne(
      "SELECT id FROM users WHERE email = ? COLLATE NOCASE AND id <> ?",
      [email, id]
    )) {
      return res.status(409).json({
        error: "Este email já está a ser utilizado."
      });
    }

    if (password) {
      run(
        `UPDATE users
         SET name = ?, email = ?, role = ?, password_hash = ?
         WHERE id = ?`,
        [name, email, role, await bcrypt.hash(password, 12), id]
      );
    } else {
      run(
        "UPDATE users SET name = ?, email = ?, role = ? WHERE id = ?",
        [name, email, role, id]
      );
    }

    res.json({
      message: "Utilizador actualizado.",
      user: getOne(
        `SELECT id, name, email, role, avatar_path, created_at
         FROM users WHERE id = ?`,
        [id]
      )
    });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/admin/users/:id", requireAuth, requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({
        error: "ID de utilizador inválido."
      });
    }

    if (id === req.user.id) {
      return res.status(400).json({
        error: "Não podes eliminar a tua própria conta."
      });
    }

    const user = getOne(
      "SELECT id, avatar_path FROM users WHERE id = ?",
      [id]
    );

    if (!user) {
      return res.status(404).json({
        error: "Utilizador não encontrado."
      });
    }

    const tickets = getOne(
      "SELECT COUNT(*) AS total FROM tickets WHERE user_id = ?",
      [id]
    );

    if (Number(tickets?.total || 0) > 0) {
      return res.status(409).json({
        error: "Este utilizador tem tickets associados e não pode ser eliminado."
      });
    }

    run("DELETE FROM users WHERE id = ?", [id]);

    if (user.avatar_path) removeUploadedFile(user.avatar_path);

    res.json({ message: "Utilizador eliminado." });
  } catch (error) {
    next(error);
  }
});

// -------------------- ADMINISTRAÇÃO: TICKETS --------------------

app.get("/api/admin/tickets", requireAuth, requireAdmin, (_req, res, next) => {
  try {
    const tickets = getAll(
      `SELECT t.id, t.ticket_code, t.status, t.payment_status, t.created_at,
              u.id AS user_id, u.name AS user_name, u.email AS user_email,
              e.id AS event_id, e.title AS event_title, e.price AS event_price
       FROM tickets t
       JOIN users u ON u.id = t.user_id
       JOIN events e ON e.id = t.event_id
       ORDER BY t.created_at DESC`
    );

    res.json({ tickets });
  } catch (error) {
    next(error);
  }
});

app.patch(
  "/api/admin/tickets/:id/payment",
  requireAuth,
  requireAdmin,
  (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const paymentStatus = String(req.body?.payment_status || "");

      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: "ID de ticket inválido." });
      }

      if (!["paid", "pending", "failed", "refunded"].includes(paymentStatus)) {
        return res.status(400).json({
          error: "Estado de pagamento inválido."
        });
      }

      const ticket = getOne("SELECT * FROM tickets WHERE id = ?", [id]);

      if (!ticket) {
        return res.status(404).json({ error: "Ticket não encontrado." });
      }

      const ticketStatus = paymentStatus === "paid"
        ? "confirmed"
        : ["refunded", "failed"].includes(paymentStatus)
          ? "cancelled"
          : "pending";

      run(
        "UPDATE tickets SET payment_status = ?, status = ? WHERE id = ?",
        [paymentStatus, ticketStatus, id]
      );

      res.json({
        message: paymentStatus === "paid"
          ? "Pagamento marcado como confirmado manualmente."
          : "Estado do pagamento actualizado.",
        ticket: getOne("SELECT * FROM tickets WHERE id = ?", [id])
      });
    } catch (error) {
      next(error);
    }
  }
);

app.patch(
  "/api/admin/tickets/:id/status",
  requireAuth,
  requireAdmin,
  (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body?.status || "");

      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ error: "ID de ticket inválido." });
      }

      if (!["pending", "confirmed", "cancelled", "used"].includes(status)) {
        return res.status(400).json({
          error: "Estado de ticket inválido."
        });
      }

      const ticket = getOne("SELECT * FROM tickets WHERE id = ?", [id]);

      if (!ticket) {
        return res.status(404).json({ error: "Ticket não encontrado." });
      }

      if (status === "confirmed" && ticket.payment_status !== "paid") {
        return res.status(400).json({
          error: "Confirma primeiro o pagamento antes de confirmar o ticket."
        });
      }

      run("UPDATE tickets SET status = ? WHERE id = ?", [status, id]);

      res.json({ message: "Estado do ticket actualizado." });
    } catch (error) {
      next(error);
    }
  }
);

// -------------------- ESTATÍSTICAS DO ADMIN --------------------

app.get("/api/admin/stats", requireAuth, requireAdmin, (_req, res, next) => {
  try {
    const events = getOne(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status IN ('published','approved')
                       THEN 1 ELSE 0 END) AS active
       FROM events`
    );

    const users = getOne(
      "SELECT COUNT(*) AS total FROM users WHERE role <> 'admin'"
    );

    const tickets = getOne(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) AS paid
       FROM tickets`
    );

    const revenue = getOne(
      `SELECT COALESCE(SUM(e.price), 0) AS total
       FROM tickets t
       JOIN events e ON e.id = t.event_id
       WHERE t.payment_status = 'paid'`
    );

    res.json({
      events: Number(events?.total || 0),
      activeEvents: Number(events?.active || 0),
      users: Number(users?.total || 0),
      tickets: Number(tickets?.total || 0),
      paidTickets: Number(tickets?.paid || 0),
      revenue: Number(revenue?.total || 0)
    });
  } catch (error) {
    next(error);
  }
});

// -------------------- TICKETS DO UTILIZADOR --------------------

app.get("/api/tickets/me", requireAuth, (req, res, next) => {
  try {
    const tickets = getAll(
      `SELECT t.id, t.ticket_code, t.status, t.payment_status, t.created_at,
              e.id AS event_id, e.title AS event_title,
              e.description AS event_description,
              e.date AS event_date, e.location AS event_location,
              e.image_url AS event_image, e.price AS event_price
       FROM tickets t
       JOIN events e ON e.id = t.event_id
       WHERE t.user_id = ?
       ORDER BY t.created_at DESC`,
      [req.user.id]
    );

    res.json({ tickets });
  } catch (error) {
    next(error);
  }
});

// -------------------- FICHEIROS PÚBLICOS --------------------

app.use(express.static(PUBLIC_DIR, {
  index: "index.html",
  dotfiles: "deny"
}));

app.get("/", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.use("/api", (_req, res) => {
  res.status(404).json({
    error: "Rota da API não encontrada."
  });
});

// -------------------- TRATAMENTO DE ERROS --------------------

app.use((error, req, res, next) => {
  console.error("Erro no servidor:", error);

  if (res.headersSent) return next(error);

  if (error instanceof multer.MulterError) {
    return res.status(400).json({
      error: error.code === "LIMIT_FILE_SIZE"
        ? "A imagem não pode ultrapassar 5 MB."
        : "Não foi possível receber o ficheiro."
    });
  }

  if (error.message?.startsWith("Usa uma imagem")) {
    return res.status(400).json({ error: error.message });
  }

  res.status(500).json({
    error: IS_PRODUCTION
      ? "Ocorreu um erro interno no servidor."
      : error.message || "Ocorreu um erro interno no servidor."
  });
});

// -------------------- ARRANQUE --------------------

initialiseDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Cine QRCode disponível em http://localhost:${PORT}`);
      console.log(`Ambiente: ${NODE_ENV}`);
    });
  })
  .catch(error => {
    console.error("Não foi possível iniciar o Cine QRCode:", error);
    process.exit(1);
  });
