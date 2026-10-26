
"use strict";

const $ = (selector) => document.querySelector(selector);

let currentUser = null;
let eventsCache = [];
let usersCache = [];
let ticketsCache = [];
let confirmCallback = null;
let editingEventId = null;
let editingUserId = null;

const STATUS_LABELS = {
    published: "Publicado",
    approved: "Aprovado",
    pending: "Pendente",
    rejected: "Rejeitado",
    cancelled: "Cancelado",
    confirmed: "Confirmado",
    used: "Utilizado",
    paid: "Pago",
    failed: "Falhou",
    refunded: "Reembolsado"
};

async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    const isFormData =
        typeof FormData !== "undefined" && options.body instanceof FormData;

    if (options.body && !isFormData && !headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
        credentials: "same-origin",
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            data.error ||
            (response.status === 401
                ? "A sessão expirou. Inicia sessão novamente."
                : "Não foi possível concluir a operação.")
        );
    }

    return data;
}

function showToast(message, type = "info") {
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;

    const icon = document.createElement("i");
    icon.className = "fas " + (
        type === "success" ? "fa-check-circle" :
        type === "error" ? "fa-exclamation-circle" :
        "fa-info-circle"
    );
    icon.classList.add("toast-icon");

    const text = document.createElement("span");
    text.textContent = message;

    toast.append(icon, text);
    document.body.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add("show"));

    setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

function escapeText(value) {
    return String(value ?? "");
}

function formatDate(value) {
    if (!value) return "—";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);

    return date.toLocaleString("pt-MZ", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function formatMoney(value) {
    return `${Number(value || 0).toLocaleString("pt-MZ")} MT`;
}

function getStatusLabel(status) {
    return STATUS_LABELS[status] || status || "Desconhecido";
}

function setText(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value;
}

function setCell(row, value, tag = "td") {
    const cell = document.createElement(tag);
    cell.textContent = value === null || value === undefined || value === ""
        ? "—"
        : String(value);
    row.appendChild(cell);
    return cell;
}

function emptyRow(tbody, columns, message) {
    if (!tbody) return;

    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = columns;
    cell.className = "empty-state";
    cell.textContent = message;

    row.replaceChildren(cell);
    tbody.replaceChildren(row);
}

function makeActionButton(icon, title, callback, className = "btn-edit") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `btn-action ${className}`;
    button.title = title;
    button.setAttribute("aria-label", title);

    const symbol = document.createElement("i");
    symbol.className = `fas ${icon}`;
    button.appendChild(symbol);
    button.addEventListener("click", callback);

    return button;
}

function statusBadge(status) {
    const badge = document.createElement("span");
    badge.className = "status-badge";
    badge.textContent = getStatusLabel(status);

    badge.classList.add(
        ["published", "approved", "confirmed", "paid"].includes(status)
            ? "status-active"
            : "status-inactive"
    );

    return badge;
}

function openModal(id) {
    const modal = $(`#${id}`);
    if (!modal) return;

    modal.classList.add("show");
    document.body.style.overflow = "hidden";
}

function closeModal(id) {
    const modal = $(`#${id}`);
    if (!modal) return;

    modal.classList.remove("show");

    if (!document.querySelector(".modal.show")) {
        document.body.style.overflow = "";
    }
}

function askConfirmation(title, message, callback) {
    setText("#confirmTitle", title);
    setText("#confirmMessage", message);
    confirmCallback = callback;
    openModal("confirmModal");
}

function getEventDate(event) {
    return event.date || event.event_date || "";
}

function getEventPrice(event) {
    return event.price ?? event.price_mzn ?? 0;
}

function getFilteredEvents() {
    const search = ($("#searchEvents")?.value || "").trim().toLowerCase();
    const statusFilter = $("#filterStatus")?.value || "";
    const categoryFilter = $("#filterCategory")?.value || "";

    return eventsCache.filter(event => {
        const title = String(event.title || "").toLowerCase();
        const location = String(event.location || "").toLowerCase();
        const category = String(event.category || "");

        const matchesSearch =
            !search || title.includes(search) || location.includes(search);

        const matchesStatus =
            !statusFilter ||
            (statusFilter === "active" &&
                ["published", "approved"].includes(event.status)) ||
            (statusFilter === "inactive" &&
                !["published", "approved"].includes(event.status)) ||
            statusFilter === event.status;

        const matchesCategory =
            !categoryFilter || category === categoryFilter;

        return matchesSearch && matchesStatus && matchesCategory;
    });
}

function renderEventRow(event, recent = false) {
    const row = document.createElement("tr");

    if (!recent) {
        const imageCell = document.createElement("td");
        const image = document.createElement("img");

        image.className = "event-image-small";
        image.alt = `Imagem de ${event.title || "evento"}`;
        image.loading = "lazy";
        image.src = event.image_url ||
            "https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?w=300";

        image.onerror = () => {
            image.onerror = null;
            image.src =
                "https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?w=300";
        };

        imageCell.appendChild(image);
        row.appendChild(imageCell);
    }

    setCell(row, event.title);

    if (!recent) {
        setCell(row, event.category || "Geral");
    }

    setCell(row, formatDate(getEventDate(event)));

    if (recent) {
        setCell(row, formatMoney(getEventPrice(event)));
    } else {
        setCell(row, formatMoney(getEventPrice(event)));
    }

    const statusCell = document.createElement("td");
    statusCell.appendChild(statusBadge(event.status));
    row.appendChild(statusCell);

    const actionsCell = document.createElement("td");
    const actions = document.createElement("div");
    actions.className = "action-buttons";

    if (!recent) {
        actions.appendChild(makeActionButton(
            "fa-edit",
            "Editar evento",
            () => editEvent(event)
        ));

        if (!["published", "approved"].includes(event.status)) {
            actions.appendChild(makeActionButton(
                "fa-check",
                "Publicar evento",
                () => changeEventStatus(event.id, "published")
            ));
        }

        if (event.status !== "rejected") {
            actions.appendChild(makeActionButton(
                "fa-ban",
                "Rejeitar evento",
                () => changeEventStatus(event.id, "rejected"),
                "btn-delete"
            ));
        }

        actions.appendChild(makeActionButton(
            "fa-trash",
            "Eliminar evento",
            () => deleteEvent(event),
            "btn-delete"
        ));
    }

    actionsCell.appendChild(actions);
    row.appendChild(actionsCell);

    return row;
}

function renderEvents() {
    const filtered = getFilteredEvents();
    const allBody = $("#allEventsTable tbody");
    const recentBody = $("#recentEventsTable tbody");

    if (allBody) {
        allBody.replaceChildren();

        if (!filtered.length) {
            emptyRow(allBody, 7, "Não existem eventos para mostrar.");
        } else {
            filtered.forEach(event => {
                allBody.appendChild(renderEventRow(event));
            });
        }
    }

    if (recentBody) {
        recentBody.replaceChildren();

        const recent = [...eventsCache].slice(0, 5);

        if (!recent.length) {
            emptyRow(recentBody, 5, "Ainda não existem eventos.");
        } else {
            recent.forEach(event => {
                recentBody.appendChild(renderEventRow(event, true));
            });
        }
    }

    setText("#totalEvents", eventsCache.filter(
        event => ["published", "approved"].includes(event.status)
    ).length);
}

async function loadEvents() {
    const data = await api("/api/admin/events");
    eventsCache = Array.isArray(data.events) ? data.events : [];
    renderEvents();
}

async function changeEventStatus(id, status) {
    try {
        await api(`/api/admin/events/${id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status })
        });

        showToast("Estado do evento actualizado.", "success");
        await Promise.all([loadEvents(), loadStats()]);
    } catch (error) {
        showToast(error.message, "error");
    }
}

function deleteEvent(event) {
    askConfirmation(
        "Eliminar evento",
        `Queres eliminar "${event.title}"? Esta acção não pode ser desfeita.`,
        async () => {
            await api(`/api/admin/events/${event.id}`, { method: "DELETE" });
            showToast("Evento eliminado.", "success");
            await Promise.all([loadEvents(), loadStats()]);
        }
    );
}

function ensureImageUploadInput() {
    const urlInput = $("#eventImage");
    if (!urlInput || $("#eventImageFile")) return;

    const wrapper = document.createElement("div");
    wrapper.className = "form-group";

    const label = document.createElement("label");
    label.htmlFor = "eventImageFile";
    label.textContent = "Ou carregar imagem do computador (máx. 5 MB)";

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.id = "eventImageFile";
    fileInput.accept = "image/jpeg,image/png,image/webp,image/gif";

    wrapper.append(label, fileInput);
    urlInput.insertAdjacentElement("afterend", wrapper);
}

function setDateInputValue(value) {
    const input = $("#eventDate");
    if (!input || !value) return;

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        input.value = "";
        return;
    }

    const localDate = new Date(
        date.getTime() - date.getTimezoneOffset() * 60000
    );

    input.value = localDate.toISOString().slice(0, 16);
}

function editEvent(event) {
    editingEventId = event.id;

    $("#eventForm")?.reset();

    setText("#modalEventTitle", "Editar Evento");

    if ($("#eventId")) $("#eventId").value = event.id;
    if ($("#eventName")) $("#eventName").value = event.title || "";
    if ($("#eventCategory")) $("#eventCategory").value = event.category || "";
    if ($("#eventPrice")) $("#eventPrice").value = getEventPrice(event);
    if ($("#eventLocation")) $("#eventLocation").value = event.location || "";
    if ($("#eventImage")) $("#eventImage").value = event.image_url || "";
    if ($("#eventDescription")) {
        $("#eventDescription").value = event.description || "";
    }

    setDateInputValue(getEventDate(event));
    openModal("eventModal");
}

async function createOrUpdateEvent(form) {
    const title = $("#eventName")?.value.trim() || "";
    const category = $("#eventCategory")?.value.trim() || "";
    const description = $("#eventDescription")?.value.trim() || "";
    const location = $("#eventLocation")?.value.trim() || "";
    const dateValue = $("#eventDate")?.value || "";
    const price = Number($("#eventPrice")?.value);
    const imageUrl = $("#eventImage")?.value.trim() || "";
    const file = $("#eventImageFile")?.files?.[0] || null;

    if (!title || !location || !dateValue ||
        !Number.isFinite(price) || price < 0) {
        showToast("Preenche o título, local, data e um preço válido.", "error");
        return;
    }

    if (file && file.size > 5 * 1024 * 1024) {
        showToast("A imagem não pode ultrapassar 5 MB.", "error");
        return;
    }

    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) {
        showToast("A data do evento é inválida.", "error");
        return;
    }

    const payload = {
        title,
        category,
        description,
        location,
        date: date.toISOString(),
        price,
        image_url: imageUrl
    };

    const button = $("#saveEventBtn");
    if (button) button.disabled = true;

    try {
        let result;

        if (file) {
            const formData = new FormData();

            Object.entries(payload).forEach(([key, value]) => {
                formData.append(key, String(value));
            });

            formData.append("image", file);

            result = await api(
                editingEventId
                    ? `/api/admin/events/${editingEventId}`
                    : "/api/admin/events",
                {
                    method: editingEventId ? "PUT" : "POST",
                    body: formData
                }
            );
        } else {
            result = await api(
                editingEventId
                    ? `/api/admin/events/${editingEventId}`
                    : "/api/admin/events",
                {
                    method: editingEventId ? "PUT" : "POST",
                    body: JSON.stringify(payload)
                }
            );
        }

        closeModal("eventModal");
        form.reset();
        editingEventId = null;

        showToast(result.message || "Evento guardado com sucesso.", "success");
        await Promise.all([loadEvents(), loadStats()]);
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        if (button) button.disabled = false;
    }
}

// Utilizadores
function renderUserRow(user, recent = false) {
    const row = document.createElement("tr");

    setCell(row, user.name);
    setCell(row, user.email);

    if (!recent) {
        setCell(row, user.role === "admin" ? "Administrador" : "Utilizador");
    }

    setCell(row, Number(user.ticket_count || 0));
    setCell(row, formatDate(user.created_at));

    if (!recent) {
        const actionsCell = document.createElement("td");
        const actions = document.createElement("div");
        actions.className = "action-buttons";

        actions.appendChild(makeActionButton(
            "fa-edit",
            "Editar utilizador",
            () => editUser(user)
        ));

        if (Number(user.id) !== Number(currentUser?.id)) {
            actions.appendChild(makeActionButton(
                "fa-trash",
                "Eliminar utilizador",
                () => deleteUser(user),
                "btn-delete"
            ));
        }

        actionsCell.appendChild(actions);
        row.appendChild(actionsCell);
    }

    return row;
}

async function loadUsers() {
    const data = await api("/api/admin/users");
    usersCache = Array.isArray(data.users) ? data.users : [];
    renderUsers();
}

function renderUsers() {
    const allBody = $("#allUsersTable tbody");
    const recentBody = $("#recentUsersTable tbody");

    if (allBody) {
        allBody.replaceChildren();

        if (!usersCache.length) {
            emptyRow(allBody, 6, "Ainda não existem utilizadores.");
        } else {
            usersCache.forEach(user => {
                allBody.appendChild(renderUserRow(user));
            });
        }
    }

    if (recentBody) {
        recentBody.replaceChildren();

        const recent = usersCache.slice(0, 5);

        if (!recent.length) {
            emptyRow(recentBody, 5, "Ainda não existem utilizadores.");
        } else {
            recent.forEach(user => {
                recentBody.appendChild(renderUserRow(user, true));
            });
        }
    }

    setText("#totalUsers", usersCache.filter(user => user.role !== "admin").length);
}

function editUser(user) {
    editingUserId = user.id;

    $("#userForm")?.reset();

    if ($("#userEmailOriginal")) {
        $("#userEmailOriginal").value = user.email || "";
    }
    if ($("#userName")) $("#userName").value = user.name || "";
    if ($("#userEmail")) $("#userEmail").value = user.email || "";
    if ($("#userType")) {
        $("#userType").value = user.role === "admin" ? "admin" : "user";
    }
    if ($("#userPassword")) {
        $("#userPassword").value = "";
        $("#userPassword").required = false;
        $("#userPassword").placeholder = "Deixa vazio para manter a senha actual";
    }

    setText("#modalUserTitle", "Editar Utilizador");
    openModal("userModal");
}

async function saveUser(form) {
    const name = $("#userName")?.value.trim() || "";
    const email = $("#userEmail")?.value.trim() || "";
    const password = $("#userPassword")?.value || "";
    const role = $("#userType")?.value || "user";

    if (!name || !email) {
        showToast("Preenche o nome e o email.", "error");
        return;
    }

    if (!editingUserId && password.length < 10) {
        showToast("A senha deve ter pelo menos 10 caracteres.", "error");
        return;
    }

    if (password && password.length < 10) {
        showToast("A senha deve ter pelo menos 10 caracteres.", "error");
        return;
    }

    const payload = { name, email, role };
    if (password) payload.password = password;

    const button = $("#saveUserBtn");
    if (button) button.disabled = true;

    try {
        const result = await api(
            editingUserId
                ? `/api/admin/users/${editingUserId}`
                : "/api/admin/users",
            {
                method: editingUserId ? "PATCH" : "POST",
                body: JSON.stringify(payload)
            }
        );

        closeModal("userModal");
        form.reset();
        editingUserId = null;

        if ($("#userPassword")) {
            $("#userPassword").required = true;
            $("#userPassword").placeholder = "";
        }

        showToast(result.message || "Utilizador guardado.", "success");
        await Promise.all([loadUsers(), loadStats()]);
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        if (button) button.disabled = false;
    }
}

function deleteUser(user) {
    askConfirmation(
        "Eliminar utilizador",
        `Queres eliminar a conta de ${user.name}?`,
        async () => {
            await api(`/api/admin/users/${user.id}`, { method: "DELETE" });
            showToast("Utilizador eliminado.", "success");
            await Promise.all([loadUsers(), loadStats()]);
        }
    );
}

// Tickets e pagamentos
function renderTicketRow(ticket) {
    const row = document.createElement("tr");

    setCell(row, ticket.ticket_code || `#${ticket.id}`);
    setCell(row, ticket.user_name);
    setCell(row, ticket.user_email);
    setCell(row, ticket.event_title);
    setCell(row, formatMoney(ticket.event_price));

    const paymentCell = document.createElement("td");
    paymentCell.appendChild(statusBadge(ticket.payment_status));
    row.appendChild(paymentCell);

    const statusCell = document.createElement("td");
    statusCell.appendChild(statusBadge(ticket.status));
    row.appendChild(statusCell);

    setCell(row, formatDate(ticket.created_at));

    const actionsCell = document.createElement("td");
    const actions = document.createElement("div");
    actions.className = "action-buttons";

    if (ticket.payment_status !== "paid" && ticket.status !== "cancelled") {
        actions.appendChild(makeActionButton(
            "fa-check-circle",
            "Confirmar pagamento recebido",
            () => confirmTicketPayment(ticket)
        ));
    }

    if (ticket.payment_status === "paid" && ticket.status === "confirmed") {
        actions.appendChild(makeActionButton(
            "fa-qrcode",
            "Marcar entrada como utilizada",
            () => changeTicketStatus(ticket, "used")
        ));
    }

    if (ticket.status !== "cancelled") {
        actions.appendChild(makeActionButton(
            "fa-ban",
            "Cancelar ticket",
            () => changeTicketStatus(ticket, "cancelled"),
            "btn-delete"
        ));
    }

    actionsCell.appendChild(actions);
    row.appendChild(actionsCell);

    return row;
}

async function loadTickets() {
    const data = await api("/api/admin/tickets");
    ticketsCache = Array.isArray(data.tickets) ? data.tickets : [];
    renderTickets();
}

function renderTickets() {
    const tbody = $("#allTicketsTable tbody");
    if (!tbody) return;

    tbody.replaceChildren();

    if (!ticketsCache.length) {
        emptyRow(tbody, 9, "Ainda não existem tickets registados.");
    } else {
        ticketsCache.forEach(ticket => {
            tbody.appendChild(renderTicketRow(ticket));
        });
    }

    setText("#totalTickets", ticketsCache.length);
}

function confirmTicketPayment(ticket) {
    askConfirmation(
        "Confirmar pagamento",
        `Confirma que recebeste efectivamente o pagamento do ticket ${ticket.ticket_code || `#${ticket.id}`} de ${ticket.user_name}?`,
        async () => {
            await api(`/api/admin/tickets/${ticket.id}/payment`, {
                method: "PATCH",
                body: JSON.stringify({ payment_status: "paid" })
            });

            showToast("Pagamento marcado como confirmado.", "success");
            await Promise.all([loadTickets(), loadStats()]);
        }
    );
}

function changeTicketStatus(ticket, status) {
    const label = getStatusLabel(status);

    askConfirmation(
        `${label} ticket`,
        `Queres alterar o estado do ticket ${ticket.ticket_code || `#${ticket.id}`} para "${label}"?`,
        async () => {
            await api(`/api/admin/tickets/${ticket.id}/status`, {
                method: "PATCH",
                body: JSON.stringify({ status })
            });

            showToast("Estado do ticket actualizado.", "success");
            await Promise.all([loadTickets(), loadStats()]);
        }
    );
}

// Estatísticas
async function loadStats() {
    try {
        const stats = await api("/api/admin/stats");

        setText("#totalEvents", stats.activeEvents ?? stats.events ?? 0);
        setText("#totalUsers", stats.users ?? 0);
        setText("#totalTickets", stats.tickets ?? 0);
        setText("#totalRevenue", formatMoney(stats.revenue ?? 0));
    } catch (error) {
        console.error("Não foi possível carregar as estatísticas:", error);
    }
}

// Navegação
function switchSection(section) {
    const titles = {
        dashboard: ["Painel Admin", "Estatísticas e análises"],
        events: ["Gestão de Eventos", "Criar, publicar e gerir eventos"],
        users: ["Gestão de Utilizadores", "Contas registadas no sistema"],
        tickets: ["Gestão de Tickets", "Bilhetes, pagamentos e entradas"]
    };

    if (!titles[section]) return;

    setText("#pageTitle", titles[section][0]);
    setText("#pageSubtitle", titles[section][1]);

    document.querySelectorAll(".section-content").forEach(element => {
        element.classList.toggle("active", element.id === `${section}Section`);
    });

    document.querySelectorAll("[data-tab]").forEach(element => {
        element.classList.toggle("active", element.dataset.tab === section);
    });

    document.querySelectorAll("[data-section]").forEach(element => {
        element.classList.toggle("active", element.dataset.section === section);
    });

    closeSidebar();

    if (section === "events") loadEvents().catch(error => showToast(error.message, "error"));
    if (section === "users") loadUsers().catch(error => showToast(error.message, "error"));
    if (section === "tickets") loadTickets().catch(error => showToast(error.message, "error"));
    if (section === "dashboard") loadStats();
}

function isMobile() {
    return window.innerWidth <= 767;
}

function toggleSidebar() {
    if (!isMobile()) return;

    $("#sidebar")?.classList.toggle("mobile-visible");
    $("#sidebarOverlay")?.classList.toggle("visible");

    document.body.style.overflow =
        $("#sidebar")?.classList.contains("mobile-visible") ? "hidden" : "";
}

function closeSidebar() {
    $("#sidebar")?.classList.remove("mobile-visible");
    $("#sidebarOverlay")?.classList.remove("visible");
    document.body.style.overflow = "";
}

function adjustLayout() {
    if (isMobile()) {
        $("#mainContent")?.classList.add("full-width");
    } else {
        closeSidebar();
        $("#mainContent")?.classList.remove("full-width");
    }
}

function bindIfExists(selector, eventName, callback) {
    const element = $(selector);
    if (element) element.addEventListener(eventName, callback);
}

async function initialise() {
    try {
        const data = await api("/api/auth/me");
        currentUser = data.user;

        if (!currentUser || currentUser.role !== "admin") {
            showToast("Inicia sessão com uma conta de administrador.", "error");
            setTimeout(() => {
                window.location.href = "/index.html";
            }, 1200);
            return;
        }

        const name = currentUser.name || "Administrador";
        const initials = name.trim().charAt(0).toUpperCase();

        setText("#adminName", name);
        setText("#adminNameHeader", name);
        setText("#adminInitials", initials);
        setText("#adminInitialsHeader", initials);

        ensureImageUploadInput();
        adjustLayout();

        document.querySelectorAll("[data-tab]").forEach(button => {
            button.addEventListener("click", () => switchSection(button.dataset.tab));
        });

        document.querySelectorAll("[data-section]").forEach(link => {
            link.addEventListener("click", event => {
                const section = link.dataset.section;
                if (section) {
                    event.preventDefault();
                    switchSection(section);
                }
            });
        });

        bindIfExists("#mobileMenuBtn", "click", toggleSidebar);
        bindIfExists("#sidebarOverlay", "click", closeSidebar);
        window.addEventListener("resize", adjustLayout);

        bindIfExists("#createEventBtn", "click", () => {
            editingEventId = null;
            $("#eventForm")?.reset();
            if ($("#eventId")) $("#eventId").value = "";
            setText("#modalEventTitle", "Criar Novo Evento");
            openModal("eventModal");
        });

        bindIfExists("#sidebarCreateEvent", "click", event => {
            event.preventDefault();
            $("#createEventBtn")?.click();
        });

        bindIfExists("#closeEventModal", "click", () => closeModal("eventModal"));
        bindIfExists("#cancelEventBtn", "click", () => closeModal("eventModal"));
        bindIfExists("#closeUserModal", "click", () => closeModal("userModal"));
        bindIfExists("#cancelUserBtn", "click", () => closeModal("userModal"));
        bindIfExists("#closeConfirmModal", "click", () => closeModal("confirmModal"));
        bindIfExists("#cancelActionBtn", "click", () => closeModal("confirmModal"));

        document.querySelectorAll(".modal").forEach(modal => {
            modal.addEventListener("click", event => {
                if (event.target === modal) closeModal(modal.id);
            });
        });

        bindIfExists("#eventForm", "submit", event => {
            event.preventDefault();
            createOrUpdateEvent(event.currentTarget);
        });

        bindIfExists("#userForm", "submit", event => {
            event.preventDefault();
            saveUser(event.currentTarget);
        });

        bindIfExists("#confirmActionBtn", "click", async () => {
            if (!confirmCallback) return;

            const callback = confirmCallback;
            confirmCallback = null;

            const button = $("#confirmActionBtn");
            if (button) button.disabled = true;

            try {
                await callback();
            } catch (error) {
                showToast(error.message, "error");
            } finally {
                if (button) button.disabled = false;
                closeModal("confirmModal");
            }
        });

        bindIfExists("#searchEvents", "input", renderEvents);
        bindIfExists("#filterStatus", "change", renderEvents);
        bindIfExists("#filterCategory", "change", renderEvents);

        bindIfExists("#viewAllEventsBtn", "click", event => {
            event.preventDefault();
            switchSection("events");
        });

        bindIfExists("#viewAllUsersBtn", "click", event => {
            event.preventDefault();
            switchSection("users");
        });

        bindIfExists("#viewSiteBtn", "click", event => {
            event.preventDefault();
            window.location.href = "/eventos.html";
        });

        bindIfExists("#createUserBtn", "click", () => {
            editingUserId = null;
            $("#userForm")?.reset();

            if ($("#userEmailOriginal")) $("#userEmailOriginal").value = "";
            if ($("#userPassword")) {
                $("#userPassword").required = true;
                $("#userPassword").placeholder = "";
            }

            setText("#modalUserTitle", "Criar Utilizador");
            openModal("userModal");
        });

        bindIfExists("#sidebarCreateUser", "click", event => {
            event.preventDefault();
            $("#createUserBtn")?.click();
        });

        bindIfExists("#logoutBtn", "click", async event => {
            event.preventDefault();

            try {
                await api("/api/auth/logout", { method: "POST" });
                window.location.href = "/index.html";
            } catch (error) {
                showToast(error.message, "error");
            }
        });

        await Promise.all([
            loadEvents(),
            loadUsers(),
            loadTickets(),
            loadStats()
        ]);

        switchSection("dashboard");
        showToast("Painel administrativo ligado à base de dados.", "success");
    } catch (error) {
        showToast(error.message, "error");
        console.error("Erro ao iniciar o painel:", error);
    }
}

document.addEventListener("DOMContentLoaded", initialise);
