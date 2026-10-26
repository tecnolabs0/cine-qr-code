
"use strict";

const API_BASE = "/api";

let currentUser = null;
let tickets = [];
let activeFilter = "all";
let searchTerm = "";

const $ = (selector) => document.querySelector(selector);

async function api(path, options = {}) {
    const response = await fetch(`${API_BASE}${path}`, {
        credentials: "same-origin",
        ...options,
        headers: {
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        }
    });

    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
        ? await response.json()
        : {};

    if (!response.ok) {
        throw new Error(data.message || data.error || `Erro HTTP ${response.status}`);
    }

    return data;
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function formatDate(value) {
    if (!value) return "Data não definida";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return String(value);
    }

    return date.toLocaleString("pt-MZ", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function getEventDate(ticket) {
    return ticket.event_date ||
        ticket.eventDate ||
        ticket.date ||
        null;
}

function getEventName(ticket) {
    return ticket.event_title ||
        ticket.eventName ||
        ticket.event_name ||
        ticket.title ||
        "Evento";
}

function getTicketStatus(ticket) {
    return String(ticket.status || "").toLowerCase();
}

function getDisplayStatus(ticket) {
    const status = getTicketStatus(ticket);
    const paymentStatus = String(ticket.payment_status || "").toLowerCase();

    if (status === "used") {
        return { text: "UTILIZADO", css: "used" };
    }

    if (status === "cancelled") {
        return { text: "CANCELADO", css: "cancelled" };
    }

    // Não considerar o ingresso confirmado sem pagamento confirmado.
    if (status === "confirmed" && paymentStatus === "paid") {
        if (isExpired(ticket)) {
            return { text: "EXPIRADO", css: "expired" };
        }

        return { text: "CONFIRMADO", css: "confirmed" };
    }

    if (paymentStatus === "failed") {
        return { text: "PAGAMENTO FALHOU", css: "cancelled" };
    }

    return { text: "PENDENTE", css: "" };
}

function isExpired(ticket) {
    const dateValue = getEventDate(ticket);
    if (!dateValue) return false;

    const date = new Date(dateValue);
    return !Number.isNaN(date.getTime()) && date < new Date();
}

function getDisplayStatus(ticket) {
    const status = getTicketStatus(ticket);

    if (["used", "utilizado", "used_up"].includes(status)) {
        return { text: "UTILIZADO", css: "used" };
    }

    if (["confirmed", "confirmed_payment", "paid", "approved", "confirmado"].includes(status)) {
        if (isExpired(ticket)) {
            return { text: "EXPIRADO", css: "expired" };
        }

        return { text: "CONFIRMADO", css: "confirmed" };
    }

    return { text: "PENDENTE", css: "" };
}

function updateUserInfo(user) {
    const name = user.name || user.email || "Utilizador";
    const initials = name
        .trim()
        .split(/\s+/)
        .map(part => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();

    $("#mobileUserName").textContent = name;
    $("#desktopUserName").textContent = name;
    $("#mobileUserInitials").textContent = initials;
    $("#desktopUserInitials").textContent = initials;

    const isAdmin = user.role === "admin";
    $("#mobileUserRole").textContent = isAdmin ? "👑 ADMIN" : "🎫 UTILIZADOR";
    $("#desktopUserRole").textContent = isAdmin ? "👑 Administrador" : "🎫 Utilizador";
}

function showMessage(message, type = "info") {
    let toast = $(".toast");

    if (!toast) {
        toast = document.createElement("div");
        toast.className = "toast";
        toast.setAttribute("role", "status");
        document.body.appendChild(toast);
    }

    toast.className = `toast ${type}`;
    toast.textContent = message;

    requestAnimationFrame(() => toast.classList.add("show"));

    clearTimeout(showMessage.timeout);
    showMessage.timeout = setTimeout(() => {
        toast.classList.remove("show");
    }, 3500);
}

function getFilteredTickets() {
    return tickets.filter(ticket => {
        const status = getDisplayStatus(ticket);
        const term = searchTerm.toLowerCase();

        const searchable = [
            getEventName(ticket),
            ticket.eventLocation,
            ticket.event_location,
            ticket.id,
            ticket.ticket_code
        ].filter(Boolean).join(" ").toLowerCase();

        if (term && !searchable.includes(term)) return false;

        if (activeFilter === "confirmed") {
            return status.css === "confirmed";
        }

        if (activeFilter === "used") {
            return status.css === "used";
        }

        if (activeFilter === "expired") {
            return status.css === "expired";
        }

        return true;
    });
}

function renderStats() {
    const total = tickets.length;
    const confirmed = tickets.filter(t => getDisplayStatus(t).css === "confirmed").length;
    const used = tickets.filter(t => getDisplayStatus(t).css === "used").length;
    const upcoming = confirmed;

    $("#ticketStats").innerHTML = [
        ["Total", total],
        ["Confirmados", confirmed],
        ["Próximos", upcoming],
        ["Usados", used]
    ].map(([label, number]) => `
        <div class="stat-card">
            <div class="stat-number">${number}</div>
            <div class="stat-label">${label}</div>
        </div>
    `).join("");
}

function renderTickets() {
    const grid = $("#ticketsGrid");
    const empty = $("#emptyState");
    const filtered = getFilteredTickets();

    grid.innerHTML = "";

    if (!filtered.length) {
        empty.style.display = "block";
        empty.innerHTML = `
            <i class="fas fa-ticket-alt empty-icon"></i>
            <h3>${tickets.length ? "NENHUM INGRESSO ENCONTRADO" : "NENHUM INGRESSO DISPONÍVEL"}</h3>
            <p>${tickets.length
                ? "Não existem ingressos que correspondam à pesquisa ou ao filtro."
                : "Quando tiveres ingressos associados à tua conta, eles aparecerão aqui."}</p>
            <a href="eventos.html" class="btn-explore">
                <i class="fas fa-search"></i>
                EXPLORAR EVENTOS
            </a>
        `;
        return;
    }

    empty.style.display = "none";

    filtered.forEach(ticket => {
        const status = getDisplayStatus(ticket);
        const eventName = getEventName(ticket);
        const eventDate = getEventDate(ticket);
        const location = ticket.eventLocation || ticket.event_location || "Local não indicado";
const purchaseDate =
    ticket.created_at ||
    ticket.purchaseDate ||
    ticket.purchase_date ||
    null;

const price =
    ticket.event_price ??
    ticket.price ??
    ticket.amount ??
    null;
        const ticketId = ticket.id ?? ticket.ticket_id ?? "";
        const category = ticket.category || "EVENTO";

        const card = document.createElement("article");
        card.className = "ticket-card fade-in";

        card.innerHTML = `
            <div class="ticket-header">
                <div class="ticket-badge">${escapeHTML(category)}</div>
                <div class="ticket-status ${escapeHTML(status.css)}">${escapeHTML(status.text)}</div>
            </div>

            <div class="ticket-content">
                <h3 class="ticket-title">${escapeHTML(eventName)}</h3>

                <div class="ticket-details">
                    <div class="ticket-detail">
                        <i class="far fa-calendar"></i>
                        <span>${escapeHTML(formatDate(eventDate))}</span>
                    </div>

                    <div class="ticket-detail">
                        <i class="fas fa-map-marker-alt"></i>
                        <span>${escapeHTML(location)}</span>
                    </div>

                    <div class="ticket-detail">
                        <i class="fas fa-money-bill-wave"></i>
                        <span>${price === null ? "Valor não disponível" : `${escapeHTML(price)} MT`}</span>
                    </div>

                    ${purchaseDate ? `
                        <div class="ticket-detail">
                            <i class="fas fa-shopping-cart"></i>
                            <span>Compra: ${escapeHTML(formatDate(purchaseDate))}</span>
                        </div>
                    ` : ""}
                </div>

                <div class="ticket-id">
                    <i class="fas fa-hashtag"></i>
                    Código: ${escapeHTML(ticket.ticket_code || ticketId || "Não atribuído")}
                </div>

                <div class="ticket-actions">
                    <button class="btn-ticket btn-qr" type="button"
                        data-action="qr" data-id="${escapeHTML(ticketId)}"
                        ${status.css !== "confirmed" ? "disabled" : ""}>
                        <i class="fas fa-qrcode"></i> VER QR CODE
                    </button>

                    <button class="btn-ticket btn-details" type="button" data-action="details"
                        data-id="${escapeHTML(ticketId)}">
                        <i class="fas fa-info-circle"></i> DETALHES
                    </button>
                </div>
            </div>
        `;

        grid.appendChild(card);
    });
}

function showTicketDetails(ticket) {
    const status = getDisplayStatus(ticket);

    const price = ticket.event_price ??
        ticket.price ??
        ticket.amount ??
        null;

    const details = [
        `EVENTO: ${getEventName(ticket)}`,
        `CÓDIGO: ${ticket.ticket_code || ticket.id || "Não atribuído"}`,
        `DATA: ${formatDate(getEventDate(ticket))}`,
        `LOCAL: ${ticket.event_location || ticket.eventLocation || "Não indicado"}`,
        `ESTADO: ${status.text}`,
        `PAGAMENTO: ${ticket.payment_status || "Não indicado"}`,
        `VALOR: ${price === null ? "Não disponível" : `${price} MT`}`
    ].join("\n");

    window.alert(details);
}

function showQRCode(ticket) {
    /*
     * Não gerar um QR falso.
     * O backend deverá disponibilizar um token ou conteúdo verificável
     * para cada ingresso confirmado.
     */
    if (!ticket.qr_token && !ticket.qr_data) {
        showMessage(
            "Este ingresso ainda não tem um QR Code verificável emitido pelo servidor.",
            "info"
        );
        return;
    }

    showMessage(
        "O ingresso tem dados QR, mas falta integrar o componente de geração e a validação do servidor.",
        "info"
    );
}

function setupFilters() {
    document.querySelectorAll(".filter-tab-mobile, .desktop-filter-tab")
        .forEach(button => {
            button.addEventListener("click", () => {
                activeFilter = button.dataset.filter || "all";

                document.querySelectorAll(".filter-tab-mobile, .desktop-filter-tab")
                    .forEach(tab => {
                        tab.classList.toggle("active", tab.dataset.filter === activeFilter);
                    });

                renderTickets();
            });
        });
}

function setupSearch() {
    const mobile = $("#mobileSearchInput");
    const desktop = $("#desktopSearchInput");

    function sync(source, target) {
        searchTerm = source.value.trim();
        target.value = source.value;
        renderTickets();
    }

    mobile.addEventListener("input", () => sync(mobile, desktop));
    desktop.addEventListener("input", () => sync(desktop, mobile));
}

function setupTicketActions() {
    $("#ticketsGrid").addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button || button.disabled) return;

        const ticket = tickets.find(item =>
            String(item.id ?? item.ticket_id) === button.dataset.id
        );

        if (!ticket) {
            showMessage("Não foi possível localizar este ingresso.", "error");
            return;
        }

        if (button.dataset.action === "details") {
            showTicketDetails(ticket);
        }

        if (button.dataset.action === "qr") {
            showQRCode(ticket);
        }
    });
}

async function loadTickets() {
    $("#ticketsGrid").innerHTML = `
        <div class="empty-state">
            <i class="fas fa-spinner fa-spin empty-icon"></i>
            <h3>A CARREGAR INGRESSOS</h3>
            <p>A consultar os dados da tua conta...</p>
        </div>
    `;

    /*
     * Esta rota tem de existir no backend e devolver apenas
     * os ingressos pertencentes ao utilizador autenticado.
     */
    const result = await api("/tickets/me");

    if (!Array.isArray(result.tickets)) {
        throw new Error("A API de ingressos não devolveu a lista esperada.");
    }

    tickets = result.tickets;
    renderStats();
    renderTickets();
}

async function logout() {
    try {
        await api("/auth/logout", { method: "POST" });
        window.location.href = "/index.html";
    } catch (error) {
        showMessage(`Não foi possível terminar a sessão: ${error.message}`, "error");
    }
}

async function initialise() {
    try {
        const result = await api("/auth/me");
        currentUser = result.user || result;

        if (!currentUser || !currentUser.id) {
            window.location.href = "/index.html";
            return;
        }

        updateUserInfo(currentUser);
        setupFilters();
        setupSearch();
        setupTicketActions();

        $("#logoutBtn").addEventListener("click", event => {
            event.preventDefault();
            logout();
        });

        await loadTickets();
    } catch (error) {
        console.error("Erro em Meus Ingressos:", error);

        $("#ticketsGrid").innerHTML = "";
        $("#emptyState").style.display = "block";
        $("#emptyState").innerHTML = `
            <i class="fas fa-exclamation-triangle empty-icon"></i>
            <h3>ERRO AO CARREGAR INGRESSOS</h3>
            <p>${escapeHTML(error.message)}</p>
            <button class="btn-explore" id="retryTickets" type="button">
                <i class="fas fa-redo"></i> TENTAR NOVAMENTE
            </button>
        `;

        $("#retryTickets").addEventListener("click", loadTickets);
    }
}

document.addEventListener("DOMContentLoaded", initialise);
