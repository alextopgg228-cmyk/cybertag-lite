(function () {
  "use strict";

  const workspace = document.querySelector("[data-booking]");
  if (!workspace) return;

  const sectors = [
    { name: "А", area: "a" }, { name: "Б", area: "b" },
    { name: "В", area: "v" }, { name: "Г", area: "g" },
    { name: "Д", area: "d" }, { name: "Е", area: "e" },
    { name: "Ж", area: "zh" }, { name: "З", area: "z" }
  ];
  const rowsPerSector = 10;
  const seatsPerRow = 25;
  const sectorCapacity = rowsPerSector * seatsPerRow;
  const capacity = sectors.length * sectorCapacity;
  const storageKey = "sgus_football_bookings_2026_v1";

  const matches = new Map(Array.from(document.querySelectorAll("[data-match-id]"), (row) => {
    const time = row.querySelector("time").textContent;
    const date = row.closest(".football-card").querySelector("h3 time").textContent;
    const name = row.querySelector(".match-name").textContent;
    const id = row.dataset.matchId;
    return [id, { id, date, time, name }];
  }));
  const matchSelect = document.getElementById("booking-match");
  const rowSelect = document.getElementById("booking-row");
  const stadium = workspace.querySelector("[data-stadium]");
  const seatList = workspace.querySelector("[data-seats]");
  const selectionList = workspace.querySelector("[data-selection]");
  const confirmButton = workspace.querySelector("[data-book-confirm]");
  const status = workspace.querySelector("[data-book-status]");
  const historyList = document.querySelector("[data-reservations]");

  let reservations = [];
  let sector = sectors[0].name;
  let row = 1;
  let selected = new Set();
  let busy = false;
  let storageAvailable = true;

  const seatKey = (name, rowNumber, seatNumber) => `${name}-${rowNumber}-${seatNumber}`;

  function seatLabel(key) {
    const [name, rowNumber, seatNumber] = key.split("-");
    return `Сектор ${name}, ряд ${rowNumber}, место ${seatNumber}`;
  }

  function matchLabel(match) {
    return `${match.date}, ${match.time} — ${match.name}`;
  }

  function validSeat(key) {
    if (typeof key !== "string") return false;
    const [name, rowNumber, seatNumber] = key.split("-");
    const r = Number(rowNumber);
    const n = Number(seatNumber);
    return sectors.some((item) => item.name === name)
      && Number.isInteger(r) && r >= 1 && r <= rowsPerSector
      && Number.isInteger(n) && n >= 1 && n <= seatsPerRow
      && key === seatKey(name, r, n);
  }

  function loadReservations() {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
    const ids = new Set();
    const occupied = new Set();
    if (!Array.isArray(saved)) throw new Error("Некорректные данные бронирования");
    for (const booking of saved) {
      if (!booking || typeof booking.id !== "string" || ids.has(booking.id)
          || !matches.has(booking.matchId) || !Array.isArray(booking.seats) || !booking.seats.length) {
        throw new Error("Некорректные данные бронирования");
      }
      ids.add(booking.id);
      for (const key of booking.seats) {
        const unique = `${booking.matchId}:${key}`;
        if (!validSeat(key) || occupied.has(unique)) throw new Error("Некорректные места");
        occupied.add(unique);
      }
    }
    return saved;
  }

  function occupiedSeats(matchId, data = reservations) {
    return new Set(data.filter((booking) => booking.matchId === matchId).flatMap((booking) => booking.seats));
  }

  function withBookingLock(action) {
    return navigator.locks
      ? navigator.locks.request(storageKey, action)
      : Promise.resolve().then(action);
  }

  function setStatus(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
  }

  function createElement(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function renderSelection() {
    selectionList.replaceChildren();
    if (!selected.size) {
      selectionList.append(createElement("p", "Выберите свободные места на схеме.", "booking-selection-empty"));
    } else {
      const list = createElement("ul", "", "booking-selection-list");
      for (const key of selected) {
        const item = createElement("li");
        const remove = createElement("button", "×", "booking-remove");
        remove.type = "button";
        remove.disabled = busy;
        remove.dataset.removeSeat = key;
        remove.setAttribute("aria-label", `Убрать: ${seatLabel(key)}`);
        item.append(createElement("span", seatLabel(key)), remove);
        list.append(item);
      }
      selectionList.append(list);
    }
    confirmButton.textContent = selected.size ? `Забронировать (${selected.size})` : "Забронировать";
    confirmButton.disabled = !selected.size || busy || !storageAvailable;
  }

  function renderSeats(occupied) {
    const keyAt = (number) => seatKey(sector, row, number);
    for (const button of seatList.children) {
      const key = keyAt(Number(button.dataset.seat));
      const booked = occupied.has(key);
      button.disabled = booked || busy || !storageAvailable;
      button.setAttribute("aria-pressed", String(selected.has(key)));
      button.setAttribute("aria-label", `${seatLabel(key)}${booked ? ", занято" : ""}`);
      button.title = button.getAttribute("aria-label");
    }
  }

  function renderHistory() {
    const count = document.querySelector("[data-booking-count]");
    count.textContent = String(reservations.length);
    historyList.replaceChildren();
    if (!reservations.length) {
      historyList.append(createElement("p", storageAvailable ? "Здесь появятся ваши подтверждённые бронирования." : "История бронирований недоступна.", "booking-hint"));
      return;
    }
    for (const booking of [...reservations].reverse()) {
      const card = createElement("article", "", "football-card booking-history-item");
      const body = createElement("div");
      body.append(createElement("h4", matchLabel(matches.get(booking.matchId))));
      body.append(createElement("div", `Номер брони: ${booking.id}`, "booking-history-code"));
      const seats = createElement("ul", "", "booking-history-seats");
      booking.seats.forEach((key) => seats.append(createElement("li", seatLabel(key))));
      body.append(seats);
      const cancel = createElement("button", "Отменить бронь", "booking-remove");
      cancel.type = "button";
      cancel.dataset.cancelBooking = booking.id;
      cancel.disabled = busy || !storageAvailable;
      cancel.setAttribute("aria-label", `Отменить бронь ${booking.id}`);
      card.append(body, cancel);
      historyList.append(card);
    }
  }

  function render() {
    const matchId = matchSelect.value;
    const match = matches.get(matchId);
    matchSelect.disabled = busy;
    const occupied = occupiedSeats(matchId);
    const availability = new Map(sectors.map((item) => [item.name, sectorCapacity]));
    for (const key of occupied) {
      const name = key.split("-")[0];
      availability.set(name, availability.get(name) - 1);
    }
    workspace.querySelector("[data-match-detail]").textContent = `${match.date}, начало в ${match.time}`;
    workspace.querySelector("[data-match-available]").textContent = storageAvailable
      ? `${capacity - occupied.size} из ${capacity} мест свободно`
      : "Доступность не определена";
    workspace.querySelector("[data-summary-match]").textContent = matchLabel(match);
    for (const button of stadium.querySelectorAll("[data-sector]")) {
      const name = button.dataset.sector;
      const remaining = availability.get(name);
      button.querySelector("small").textContent = storageAvailable ? `${remaining} / ${sectorCapacity}` : "—";
      button.setAttribute("aria-pressed", String(sector === name));
      button.setAttribute("aria-label", `Сектор ${name}${storageAvailable ? `, свободно ${remaining} мест` : ""}`);
    }
    workspace.querySelector("[data-sector-title]").textContent = `Сектор ${sector}`;
    workspace.querySelector("[data-sector-available]").textContent = storageAvailable
      ? `${availability.get(sector)} мест свободно`
      : "Доступность не определена";
    renderSeats(occupied);
    renderSelection();
    renderHistory();
  }

  function syncReservations() {
    try {
      reservations = loadReservations();
      storageAvailable = true;
      const occupied = occupiedSeats(matchSelect.value);
      const before = selected.size;
      selected = new Set([...selected].filter((key) => !occupied.has(key)));
      if (before !== selected.size) setStatus("Некоторые выбранные места уже заняты. Проверьте выбор.", true);
    } catch (error) {
      storageAvailable = false;
      setStatus("Хранилище браузера недоступно. Бронирование временно невозможно.", true);
    }
  }

  async function confirmBooking() {
    if (busy || !selected.size || !storageAvailable) return;
    const matchId = matchSelect.value;
    const seats = [...selected];
    busy = true;
    render();
    try {
      await withBookingLock(() => {
        const latest = loadReservations();
        const occupied = occupiedSeats(matchId, latest);
        if (seats.some((key) => occupied.has(key))) {
          reservations = latest;
          selected = new Set([...selected].filter((key) => !occupied.has(key)));
          setStatus("Некоторые места уже забронированы. Выберите другие.", true);
          return;
        }
        let id;
        do {
          id = `SGUS-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        } while (latest.some((item) => item.id === id));
        const updated = [...latest, { id, matchId, seats }];
        localStorage.setItem(storageKey, JSON.stringify(updated));
        reservations = updated;
        selected.clear();
        setStatus(`Бронь подтверждена. Номер ${id}. Билетов: ${seats.length}.`);
      });
    } catch (error) {
      setStatus("Не удалось сохранить бронь. Попробуйте ещё раз.", true);
    } finally {
      busy = false;
      render();
    }
  }

  async function cancelBooking(id) {
    if (busy || !storageAvailable) return;
    busy = true;
    render();
    try {
      await withBookingLock(() => {
        const latest = loadReservations();
        const updated = latest.filter((booking) => booking.id !== id);
        localStorage.setItem(storageKey, JSON.stringify(updated));
        reservations = updated;
        setStatus(`Бронь ${id} отменена. Места снова доступны.`);
      });
    } catch (error) {
      setStatus("Не удалось отменить бронь. Попробуйте ещё раз.", true);
    } finally {
      busy = false;
      render();
    }
  }

  for (const match of matches.values()) {
    matchSelect.add(new Option(matchLabel(match), match.id));
  }
  const requestedMatch = new URLSearchParams(location.search).get("match");
  if (matches.has(requestedMatch)) matchSelect.value = requestedMatch;

  for (let number = 1; number <= rowsPerSector; number++) {
    rowSelect.add(new Option(String(number), String(number)));
  }
  for (const item of sectors) {
    const button = createElement("button", "", "booking-sector");
    button.type = "button";
    button.dataset.sector = item.name;
    button.style.gridArea = item.area;
    button.append(createElement("span", item.name), createElement("small"));
    stadium.append(button);
  }
  for (let number = 1; number <= seatsPerRow; number++) {
    const button = createElement("button", String(number), "booking-seat");
    button.type = "button";
    button.dataset.seat = String(number);
    seatList.append(button);
  }

  matchSelect.addEventListener("change", () => {
    selected.clear();
    setStatus("");
    const url = new URL(location.href);
    url.searchParams.set("match", matchSelect.value);
    history.replaceState(null, "", url);
    syncReservations();
    render();
  });
  stadium.addEventListener("click", (event) => {
    const button = event.target.closest("[data-sector]");
    if (!button) return;
    sector = button.dataset.sector;
    render();
  });
  rowSelect.addEventListener("change", () => {
    row = Number(rowSelect.value);
    render();
  });
  seatList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-seat]");
    if (!button || button.disabled) return;
    const key = seatKey(sector, row, Number(button.dataset.seat));
    if (selected.has(key)) selected.delete(key);
    else selected.add(key);
    setStatus("");
    render();
  });
  selectionList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-seat]");
    if (!button) return;
    selected.delete(button.dataset.removeSeat);
    render();
  });
  confirmButton.addEventListener("click", confirmBooking);
  historyList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-cancel-booking]");
    if (button) cancelBooking(button.dataset.cancelBooking);
  });
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) {
      syncReservations();
      render();
    }
  });

  workspace.hidden = false;
  syncReservations();
  render();
})();
