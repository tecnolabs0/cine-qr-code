
"use strict";

document.addEventListener("DOMContentLoaded", () => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const grid = $("#eventsGrid");
  const paymentModal = $("#paymentModal");
  const contactModal = $("#contactModal");
  const detailsModal = $("#detailsModal");

  let currentUser = null;
  let events = [];
  let selectedEvent = null;
  let activeFilter = "all";
  let searchTerm = "";

  function toast(message, type = "info") {
    const element = document.createElement("div");
    element.className = `toast-mobile ${type}`;
    element.setAttribute("role", "status");

    const icon = document.createElement("i");
    icon.className = `fas ${
      type === "success" ? "fa-check-circle" :
      type === "error" ? "fa-exclamation-circle" :
      "fa-info-circle"
    }`;

    const text = document.createElement("span");
    text.textContent = message;

    element.append(icon, text);
    document.body.appendChild(element);

    requestAnimationFrame(() => element.classList.add("show"));

    setTimeout(() => {
      element.classList.remove("show");
      setTimeout(() => element.remove(), 300);
    }, 3500);
  }

  async function api(url, options = {}) {
    let response;

    try {
      response = await fetch(url, {
        ...options,
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          ...(options.body
            ? { "Content-Type": "application/json" }
            : {}),
          ...options.headers
        }
      });
    } catch (error) {
      console.error("Erro de ligação:", error);
      throw new Error(
        "Não foi possível contactar o servidor. Verifica se o Cine QRCode está ligado."
      );
    }

    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json().catch(() => ({}))
      : {};

    if (!response.ok) {
      throw new Error(
        data.error || `O pedido falhou. Código HTTP ${response.status}.`
      );
    }

    return data;
  }

  function formatDate(value) {
    if (!value) return "Data a definir";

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

  function formatPrice(event) {
    if (event.price === null || event.price === undefined ||
        event.price === "") {
      return "Preço a confirmar";
    }

    const price = Number(event.price);

    if (!Number.isFinite(price) || price < 0) {
      return "Preço a confirmar";
    }

    return `${price.toLocaleString("pt-MZ")} MT`;
  }

  function eventTitle(event) {
    return event.title || event.name || "Evento sem título";
  }

  function eventImage(event) {
    const image = event.image_url || event.image || "";

    if (image.startsWith("/") || image.startsWith("https://")) {
      return image;
    }

    return "";
  }

  function getEventDate(event) {
    return event.date || event.datetime || "";
  }

  function getEventId(event) {
    return String(event.id);
  }

  function setText(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value;
  }

  function updateUserInfo(user) {
    const name = user.name || "Utilizador";
    const isAdmin = user.role === "admin";
    const initials = name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);

    setText("#mobileUserName", name);
    setText("#desktopUserName", name);
    setText("#mobileUserRole", isAdmin ? "ADMINISTRADOR" : "UTILIZADOR");
    setText("#desktopUserRole", isAdmin ? "Administrador" : "Utilizador");
    setText("#mobileUserInitials", initials);
    setText("#desktopUserInitials", initials);
  }

  function showEmptyState(title, message) {
    if (!grid) return;

    grid.replaceChildren();

    const container = document.createElement("div");
    container.className = "empty-state-mobile";

    const icon = document.createElement("i");
    icon.className = "fas fa-calendar-plus empty-icon";

    const heading = document.createElement("h3");
    heading.textContent = title;

    const paragraph = document.createElement("p");
    paragraph.textContent = message;

    container.append(icon, heading, paragraph);
    grid.appendChild(container);
  }

  function createButton(label, className, iconName, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `btn-mobile ${className}`;

    const icon = document.createElement("i");
    icon.className = `fas ${iconName}`;

    const text = document.createElement("span");
    text.textContent = label;

    button.append(icon, text);
    button.addEventListener("click", handler);

    return button;
  }

  function createEventCard(event) {
    const card = document.createElement("article");
    card.className = "event-card-mobile";

    const imageContainer = document.createElement("div");
    imageContainer.className = "event-image-mobile";

    const image = document.createElement("img");
    image.alt = eventTitle(event);
    image.loading = "lazy";

    const imageUrl = eventImage(event);

    if (imageUrl) {
      image.src = imageUrl;
      image.addEventListener("error", () => {
        image.removeAttribute("src");
        image.alt = "Imagem do evento indisponível";
      }, { once: true });
    } else {
      image.alt = "Este evento não tem imagem disponível";
    }

    const badge = document.createElement("div");
    badge.className = "event-badge-mobile";
    badge.textContent = event.category || "EVENTO";

    imageContainer.append(image, badge);

    const content = document.createElement("div");
    content.className = "event-content-mobile";

    const header = document.createElement("div");
    header.className = "event-header-mobile";

    const title = document.createElement("h3");
    title.className = "event-title-mobile";
    title.textContent = eventTitle(event);

    const price = document.createElement("div");
    price.className = "event-price-mobile";
    price.textContent = formatPrice(event);

    header.append(title, price);

    const details = document.createElement("div");
    details.className = "event-details-mobile";

    const dateRow = document.createElement("div");
    dateRow.className = "event-detail-mobile";

    const dateIcon = document.createElement("i");
    dateIcon.className = "far fa-calendar";

    const dateText = document.createElement("span");
    dateText.textContent = formatDate(getEventDate(event));

    dateRow.append(dateIcon, dateText);

    const locationRow = document.createElement("div");
    locationRow.className = "event-detail-mobile";

    const locationIcon = document.createElement("i");
    locationIcon.className = "fas fa-map-marker-alt";

    const locationText = document.createElement("span");
    locationText.textContent = event.location || "Local a definir";

    locationRow.append(locationIcon, locationText);
    details.append(dateRow, locationRow);

    const actions = document.createElement("div");
    actions.className = "event-actions-mobile";

    if (currentUser.role === "admin") {
      actions.append(
        createButton(
          "ELIMINAR",
          "btn-danger-mobile",
          "fa-trash",
          () => deleteEvent(event)
        ),
        createButton(
          "EDITAR",
          "btn-secondary-mobile",
          "fa-edit",
          () => {
            window.location.href =
              `/admin.html?edit=${encodeURIComponent(getEventId(event))}`;
          }
        )
      );
    } else {
      actions.append(
        createButton(
          "COMPRAR",
          "btn-primary-mobile",
          "fa-shopping-cart",
          () => openPaymentModal(event)
        ),
        createButton(
          "DETALHES",
          "btn-secondary-mobile",
          "fa-info-circle",
          () => showEventDetails(event)
        )
      );
    }

    content.append(header, details, actions);
    card.append(imageContainer, content);

    return card;
  }

  function renderEvents() {
    if (!grid) return;

    const filtered = events.filter((event) => {
      const title = eventTitle(event).toLowerCase();
      const location = String(event.location || "").toLowerCase();
      const category = String(event.category || "").toLowerCase();

      const matchesSearch =
        title.includes(searchTerm) ||
        location.includes(searchTerm) ||
        category.includes(searchTerm);

      const matchesCategory =
        activeFilter === "all" ||
        category === activeFilter ||
        (activeFilter === "show" &&
          ["show", "shows", "concerto"].includes(category)) ||
        (activeFilter === "esporte" &&
          ["esporte", "esportes", "desporto", "desportos"].includes(category));

      return matchesSearch && matchesCategory;
    });

    grid.replaceChildren();

    if (filtered.length === 0) {
      showEmptyState(
        events.length ? "NENHUM RESULTADO" : "NENHUM EVENTO",
        events.length
          ? "Tenta outra pesquisa ou selecciona outra categoria."
          : "Ainda não existem eventos publicados."
      );
      return;
    }

    const fragment = document.createDocumentFragment();

    filtered.forEach((event) => {
      fragment.appendChild(createEventCard(event));
    });

    grid.appendChild(fragment);
  }

  async function loadEvents() {
    if (grid) {
      grid.textContent = "A carregar eventos...";
    }

    try {
      const result = await api("/api/events");
      events = Array.isArray(result.events) ? result.events : [];
      renderEvents();
    } catch (error) {
      console.error("Erro ao carregar eventos:", error);
      showEmptyState("ERRO AO CARREGAR", error.message);
    }
  }

  async function deleteEvent(event) {
    if (currentUser.role !== "admin") {
      toast("Não tens autorização para eliminar eventos.", "error");
      return;
    }

    const confirmed = window.confirm(
      `Queres eliminar o evento "${eventTitle(event)}"? Esta acção não pode ser desfeita.`
    );

    if (!confirmed) return;

    try {
      await api(
        `/api/admin/events/${encodeURIComponent(getEventId(event))}`,
        { method: "DELETE" }
      );

      events = events.filter(
        (item) => getEventId(item) !== getEventId(event)
      );

      renderEvents();
      toast("Evento eliminado da base de dados.", "success");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  function showEventDetails(event) {
    selectedEvent = event;

    setText("#detailsEventTitle", eventTitle(event));
    setText("#detailsEventDate", formatDate(getEventDate(event)));
    setText("#detailsEventLocation", event.location || "Local a definir");
    setText("#detailsEventCategory", event.category || "Geral");
    setText("#detailsEventPrice", formatPrice(event));
    setText(
      "#detailsEventDescription",
      event.description || "Este evento não possui descrição."
    );

    const image = $("#detailsEventImage");
    if (image) {
      const url = eventImage(event);

      if (url) {
        image.src = url;
        image.alt = eventTitle(event);
      } else {
        image.removeAttribute("src");
        image.alt = "Imagem não disponível";
      }
    }

    detailsModal?.classList.add("show");
  }

  function closeDetailsModal() {
    detailsModal?.classList.remove("show");
    selectedEvent = null;
  }

  function openPaymentModal(event) {
    selectedEvent = event;

    $$(".payment-method").forEach((method) => {
      method.classList.remove("selected");
    });

    const confirmButton = $("#confirmPaymentBtn");

    if (confirmButton) {
      confirmButton.disabled = true;
      confirmButton.style.opacity = "0.6";
    }

    paymentModal?.classList.add("show");

    toast(
      "A integração de pagamentos ainda não está activa. Nenhuma cobrança será feita.",
      "info"
    );
  }

  function closePaymentModal() {
    paymentModal?.classList.remove("show");
    selectedEvent = null;
  }

  function openContactModal() {
    paymentModal?.classList.remove("show");
    contactModal?.classList.add("show");
  }

  function closeContactModal() {
    contactModal?.classList.remove("show");
  }

  async function logout() {
    try {
      await api("/api/auth/logout", { method: "POST" });
      window.location.replace("/index.html");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  function setupFilters() {
    $$(".filter-tab-mobile, .desktop-filter-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        activeFilter = tab.dataset.filter || "all";

        $$(".filter-tab-mobile, .desktop-filter-tab").forEach((item) => {
          item.classList.toggle(
            "active",
            item.dataset.filter === activeFilter
          );
        });

        renderEvents();
      });
    });

    const mobileSearch = $("#mobileSearchInput");
    const desktopSearch = $("#desktopSearchInput");

    function syncSearch(value, source) {
      searchTerm = value.trim().toLowerCase();

      if (source !== mobileSearch && mobileSearch) {
        mobileSearch.value = value;
      }

      if (source !== desktopSearch && desktopSearch) {
        desktopSearch.value = value;
      }

      renderEvents();
    }

    mobileSearch?.addEventListener("input", () => {
      syncSearch(mobileSearch.value, mobileSearch);
    });

    desktopSearch?.addEventListener("input", () => {
      syncSearch(desktopSearch.value, desktopSearch);
    });
  }

  function setupModals() {
    $("#cancelPaymentBtn")?.addEventListener("click", closePaymentModal);
    $("#closeContactBtn")?.addEventListener("click", closeContactModal);
    $("#closeDetailsBtn")?.addEventListener("click", closeDetailsModal);

    $("#helpPaymentLink")?.addEventListener("click", (event) => {
      event.preventDefault();
      openContactModal();
    });

    $("#buyFromDetailsBtn")?.addEventListener("click", () => {
      if (!selectedEvent) {
        toast("Não foi possível identificar o evento.", "error");
        return;
      }

      const event = selectedEvent;
      closeDetailsModal();
      openPaymentModal(event);
    });

    paymentModal?.addEventListener("click", (event) => {
      if (event.target === paymentModal) closePaymentModal();
    });

    contactModal?.addEventListener("click", (event) => {
      if (event.target === contactModal) closeContactModal();
    });

    detailsModal?.addEventListener("click", (event) => {
      if (event.target === detailsModal) closeDetailsModal();
    });

    // Não simular cobranças: o pagamento só será activado
    // depois da integração real com o respectivo fornecedor.
    $("#confirmPaymentBtn")?.addEventListener("click", () => {
      toast(
        "Pagamento indisponível: o fornecedor de pagamentos ainda não está integrado.",
        "error"
      );
    });

    $$(".payment-method").forEach((method) => {
      method.addEventListener("click", () => {
        toast(
          "Este método ainda não está ligado a um serviço de pagamentos.",
          "info"
        );
      });
    });
  }

  async function initialise() {
    try {
      const result = await api("/api/auth/me");

      if (!result.user) {
        window.location.replace("/index.html");
        return;
      }

      currentUser = result.user;

      updateUserInfo(currentUser);
      setupFilters();
      setupModals();

      $("#logoutBtn")?.addEventListener("click", (event) => {
        event.preventDefault();
        logout();
      });

      await loadEvents();
    } catch (error) {
      console.error("Erro ao iniciar a página de eventos:", error);
      toast(error.message, "error");

      if (
        error.message.includes("sessão") ||
        error.message.includes("HTTP 401")
      ) {
        window.location.replace("/index.html");
      } else {
        showEmptyState(
          "SERVIÇO INDISPONÍVEL",
          "Verifica o servidor e actualiza a página."
        );
      }
    }
  }

  initialise();
});
