
const express = require("express");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { db } = require("../db");
const { requireAuth } = require("../middleware/auth");
const { publicUser } = require("../utils");

const router = express.Router();

const uploadDir = path.resolve(process.env.UPLOAD_DIR || "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const allowedMimeTypes = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif"
};

const storage = multer.diskStorage({
    destination: (_req, _file, callback) => {
        callback(null, uploadDir);
    },
    filename: (req, file, callback) => {
        const extension = allowedMimeTypes[file.mimetype];

        if (!extension) {
            return callback(new Error("Formato de imagem não permitido."));
        }

        const filename =
            `${req.user.id}-${Date.now()}-${crypto.randomUUID()}${extension}`;

        callback(null, filename);
    }
});

const upload = multer({
    storage,
    limits: {
        fileSize: 2 * 1024 * 1024
    },
    fileFilter: (_req, file, callback) => {
        if (!allowedMimeTypes[file.mimetype]) {
            return callback(
                new Error("Usa uma imagem JPG, PNG, WEBP ou GIF.")
            );
        }

        callback(null, true);
    }
});

function removeOldAvatar(avatarPath) {
    if (!avatarPath || !avatarPath.startsWith("/uploads/")) {
        return;
    }

    const filename = path.basename(avatarPath);
    const fullPath = path.join(uploadDir, filename);

    if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
    }
}

// GET /api/profile
// Consulta os dados reais do utilizador autenticado.
router.get("/", requireAuth, (req, res) => {
    const stats = db.prepare(`
        SELECT COUNT(*) AS ticketCount
        FROM tickets
        WHERE user_id = ?
    `).get(req.user.id);

    const user = db.prepare(`
        SELECT id, name, email, role, avatar_path, created_at
        FROM users
        WHERE id = ?
    `).get(req.user.id);

    res.json({
        user: publicUser(user),
        ticketCount: stats.ticketCount
    });
});

// PUT /api/profile
// Atualiza nome, e-mail e, opcionalmente, palavra-passe.
router.put("/", requireAuth, (req, res, next) => {
    try {
        const name = String(req.body.name ?? req.user.name).trim();
        const email = String(req.body.email ?? req.user.email)
            .trim()
            .toLowerCase();
        const password = String(req.body.password || "");

        if (name.length < 2) {
            return res.status(400).json({
                error: "O nome deve ter pelo menos 2 caracteres."
            });
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({
                error: "O e-mail indicado não é válido."
            });
        }

        if (password && password.length < 8) {
            return res.status(400).json({
                error: "A nova palavra-passe deve ter pelo menos 8 caracteres."
            });
        }

        const conflict = db.prepare(`
            SELECT id
            FROM users
            WHERE email = ? COLLATE NOCASE
              AND id <> ?
        `).get(email, req.user.id);

        if (conflict) {
            return res.status(409).json({
                error: "Este e-mail já está a ser utilizado."
            });
        }

        if (password) {
            const passwordHash = bcrypt.hashSync(password, 12);

            db.prepare(`
                UPDATE users
                SET name = ?, email = ?, password_hash = ?
                WHERE id = ?
            `).run(name, email, passwordHash, req.user.id);
        } else {
            db.prepare(`
                UPDATE users
                SET name = ?, email = ?
                WHERE id = ?
            `).run(name, email, req.user.id);
        }

        const updatedUser = db.prepare(`
            SELECT id, name, email, role, avatar_path, created_at
            FROM users
            WHERE id = ?
        `).get(req.user.id);

        res.json({
            message: "Perfil atualizado com sucesso.",
            user: publicUser(updatedUser)
        });
    } catch (err) {
        next(err);
    }
});

// POST /api/profile/avatar
// Recebe uma imagem e guarda-a no servidor.
router.post("/avatar", requireAuth, (req, res, next) => {
    upload.single("avatar")(req, res, (err) => {
        if (err) {
            if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
                return res.status(413).json({
                    error: "A imagem não pode ultrapassar 2 MB."
                });
            }

            return res.status(400).json({
                error: err.message || "Não foi possível receber a imagem."
            });
        }

        try {
            if (!req.file) {
                return res.status(400).json({
                    error: "Seleciona uma fotografia primeiro."
                });
            }

            const current = db.prepare(`
                SELECT avatar_path
                FROM users
                WHERE id = ?
            `).get(req.user.id);

            const avatarUrl = `/uploads/${req.file.filename}`;

            db.prepare(`
                UPDATE users
                SET avatar_path = ?
                WHERE id = ?
            `).run(avatarUrl, req.user.id);

            if (current?.avatar_path && current.avatar_path !== avatarUrl) {
                removeOldAvatar(current.avatar_path);
            }

            const updatedUser = db.prepare(`
                SELECT id, name, email, role, avatar_path, created_at
                FROM users
                WHERE id = ?
            `).get(req.user.id);

            res.json({
                message: "Fotografia atualizada com sucesso.",
                user: publicUser(updatedUser)
            });
        } catch (error) {
            if (req.file?.path && fs.existsSync(req.file.path)) {
                fs.unlinkSync(req.file.path);
            }

            next(error);
        }
    });
});

// DELETE /api/profile
// Exclui a conta apenas após confirmar a palavra-passe.
router.delete("/", requireAuth, (req, res) => {
    const password = String(req.body.password || "");

    const user = db.prepare(`
        SELECT id, role, password_hash, avatar_path
        FROM users
        WHERE id = ?
    `).get(req.user.id);

    if (!user) {
        return res.status(404).json({
            error: "Conta não encontrada."
        });
    }

    if (!password || !bcrypt.compareSync(password, user.password_hash)) {
        return res.status(401).json({
            error: "A palavra-passe está incorreta."
        });
    }

    if (user.role === "admin") {
        return res.status(403).json({
            error: "A conta de administrador não pode ser excluída por esta página."
        });
    }

    try {
        const deleteUser = db.transaction(() => {
            // Os pagamentos e ingressos do utilizador têm regras de
            // relacionamento na base de dados. Apagamos primeiro os
            // ingressos, depois os pagamentos e finalmente a conta.
            db.prepare("DELETE FROM tickets WHERE user_id = ?").run(user.id);
            db.prepare("DELETE FROM payments WHERE user_id = ?").run(user.id);
            db.prepare("DELETE FROM users WHERE id = ?").run(user.id);
        });

        deleteUser();

        removeOldAvatar(user.avatar_path);

        res.clearCookie("cine_session", {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.COOKIE_SECURE === "true",
            path: "/"
        });

        res.json({
            ok: true,
            message: "A conta foi excluída com sucesso."
        });
    } catch (error) {
        console.error("Erro ao excluir conta:", error);

        res.status(500).json({
            error: "Não foi possível excluir a conta. Verifica os dados relacionados."
        });
    }
});

module.exports = router;
