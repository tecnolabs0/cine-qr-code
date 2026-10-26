
"use strict";

document.addEventListener("DOMContentLoaded", () => {
  const $ = (selector) => document.querySelector(selector);

  const loginTab = $("#loginTab");
  const registerTab = $("#registerTab");
  const loginForm = $("#loginForm");
  const registerForm = $("#registerForm");

  function showMessage(message, type = "info") {
    let toast = $("#cineToast");

    if (!toast) {
      toast = document.createElement("div");
      toast.id = "cineToast";
      toast.setAttribute("role", "status");
      Object.assign(toast.style, {
        position: "fixed",
        bottom: "24px",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: "99999",
        padding: "13px 20px",
        borderRadius: "10px",
        color: "#fff",
        maxWidth: "90%",
        textAlign: "center",
        fontSize: "14px",
        boxShadow: "0 8px 30px rgba(0,0,0,.35)"
      });
      document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.style.background =
      type === "error" ? "#b42318" :
      type === "success" ? "#16794b" : "#242424";

    toast.hidden = false;

    if (toast._timeout) clearTimeout(toast._timeout);
    toast._timeout = setTimeout(() => {
      toast.hidden = true;
    }, 4500);
  }

  function switchTab(mode) {
    const isLogin = mode === "login";

    if (loginTab) {
      loginTab.classList.toggle("active", isLogin);
      loginTab.setAttribute("aria-selected", String(isLogin));
    }

    if (registerTab) {
      registerTab.classList.toggle("active", !isLogin);
      registerTab.setAttribute("aria-selected", String(!isLogin));
    }

    if (loginForm) {
      loginForm.classList.toggle("active", isLogin);
      loginForm.hidden = false;
      loginForm.setAttribute("aria-hidden", String(!isLogin));
    }

    if (registerForm) {
      registerForm.classList.toggle("active", !isLogin);
      registerForm.hidden = false;
      registerForm.setAttribute("aria-hidden", String(isLogin));
    }
  }

  loginTab?.addEventListener("click", (event) => {
    event.preventDefault();
    switchTab("login");
  });

  registerTab?.addEventListener("click", (event) => {
    event.preventDefault();
    switchTab("register");
  });

  async function apiRequest(url, options = {}) {
    let response;

    try {
      response = await fetch(url, {
        ...options,
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...options.headers
        }
      });
    } catch (error) {
      console.error("Erro de ligação à API:", error);
      throw new Error(
        "Não foi possível contactar o servidor. Confirma se o Cine QRCode está ligado e se abriste a página através de http://localhost:3000."
      );
    }

    const contentType = response.headers.get("content-type") || "";
    let data = {};

    if (contentType.includes("application/json")) {
      data = await response.json().catch(() => ({}));
    } else {
      const text = await response.text().catch(() => "");
      data.error = text || "O servidor devolveu uma resposta inesperada.";
    }

    if (!response.ok) {
      throw new Error(
        data.error || `O pedido falhou (HTTP ${response.status}).`
      );
    }

    return data;
  }

  function setFormBusy(form, busy) {
    if (!form) return;

    form.querySelectorAll(
      'button[type="submit"], input[type="submit"]'
    ).forEach((button) => {
      if (busy) {
        button.dataset.originalText = button.textContent || "";
        button.disabled = true;
      } else {
        button.disabled = false;
      }
    });
  }

  function redirectUser(user) {
    if (user?.role === "admin") {
      window.location.href = "/admin.html";
    } else {
      window.location.href = "/eventos.html";
    }
  }

  loginForm?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const emailInput = $("#loginEmail");
    const passwordInput = $("#loginPassword");

    const email = emailInput?.value.trim() || "";
    const password = passwordInput?.value || "";

    if (!email || !password) {
      showMessage("Preenche o email e a palavra-passe.", "error");
      return;
    }

    setFormBusy(loginForm, true);

    try {
      const result = await apiRequest("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password })
      });

      if (!result.user) {
        throw new Error("O servidor não devolveu os dados do utilizador.");
      }

      showMessage("Sessão iniciada com sucesso!", "success");
      redirectUser(result.user);
    } catch (error) {
      showMessage(error.message, "error");
    } finally {
      setFormBusy(loginForm, false);
    }
  });

  registerForm?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const name = $("#registerName")?.value.trim() || "";
    const email = $("#registerEmail")?.value.trim() || "";
    const password = $("#registerPassword")?.value || "";

    if (name.length < 2 || name.length > 80) {
      showMessage("O nome deve ter entre 2 e 80 caracteres.", "error");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showMessage("Indica um email válido.", "error");
      return;
    }

    if (password.length < 10 || password.length > 128) {
      showMessage(
        "A palavra-passe deve ter entre 10 e 128 caracteres.",
        "error"
      );
      return;
    }

    setFormBusy(registerForm, true);

    try {
      const result = await apiRequest("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ name, email, password })
      });

      if (!result.user) {
        throw new Error("O servidor não devolveu os dados do utilizador.");
      }

      showMessage("Cadastro efectuado com sucesso!", "success");
      redirectUser(result.user);
    } catch (error) {
      showMessage(error.message, "error");
    } finally {
      setFormBusy(registerForm, false);
    }
  });

  function setupPasswordToggle(buttonSelector, inputSelector) {
    const button = $(buttonSelector);
    const input = $(inputSelector);

    if (!button || !input) return;

    button.addEventListener("click", (event) => {
      event.preventDefault();

      const showPassword = input.type === "password";
      input.type = showPassword ? "text" : "password";
      button.setAttribute(
        "aria-label",
        showPassword ? "Ocultar palavra-passe" : "Mostrar palavra-passe"
      );
    });
  }

  setupPasswordToggle("#loginPasswordToggle", "#loginPassword");
  setupPasswordToggle("#registerPasswordToggle", "#registerPassword");

  $("#googleLogin")?.addEventListener("click", () => {
    showMessage(
      "O acesso com Google ainda não foi configurado.",
      "info"
    );
  });

  $("#googleRegister")?.addEventListener("click", () => {
    showMessage(
      "O cadastro com Google ainda não foi configurado.",
      "info"
    );
  });

  $("#logoutButton")?.addEventListener("click", async () => {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
      window.location.href = "/index.html";
    } catch (error) {
      showMessage(error.message, "error");
    }
  });

  // Verifica se a sessão já existe sem guardar senhas no navegador.
  apiRequest("/api/auth/me")
    .then((result) => {
      if (result.user && loginForm && registerForm) {
        redirectUser(result.user);
      }
    })
    .catch((error) => {
      // Não impede o utilizador de abrir o formulário quando não tem sessão.
      console.debug("Não foi possível recuperar a sessão:", error.message);
    });

  switchTab("login");
});
