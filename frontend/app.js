
const form = document.getElementById("ticketForm");
const userView = document.getElementById("userView");
const adminView = document.getElementById("adminView");

const userViewBtn = document.getElementById("userViewBtn");
const adminViewBtn = document.getElementById("adminViewBtn");

const userTicketList = document.getElementById("userTicketList");
const adminTicketList = document.getElementById("adminTicketList");
const ticketCount = document.querySelector(".ticket-count");

let tickets = [];
let nextTicketId = 1001;

// Switch between user and admin views
function switchView(role) {
    const isAdmin = role === "admin";

    userView.hidden = isAdmin;
    adminView.hidden = !isAdmin;

    userViewBtn.classList.toggle("active", !isAdmin);
    adminViewBtn.classList.toggle("active", isAdmin);

    displayTickets();
}

userViewBtn.addEventListener("click", () => switchView("user"));
adminViewBtn.addEventListener("click", () => switchView("admin"));

// Create a new ticket
form.addEventListener("submit", event => {
    event.preventDefault();

    const title = document.getElementById("title").value.trim();
    const description = document.getElementById("description").value.trim();

    if (!title || !description) {
        alert("Please fill in all fields.");
        return;
    }

    const ticket = {
        id: nextTicketId++,
        title: title,
        description: description,
        status: "Open"
    };

    tickets.push(ticket);
    form.reset();
    displayTickets();

    alert("Ticket created successfully!");
});

// Update a ticket status
function updateTicket(id, newStatus) {
    const ticket = tickets.find(ticket => ticket.id === id);

    const validStatuses = ["Open", "In Progress", "Resolved"];

    if (!ticket || !validStatuses.includes(newStatus)) {
        return;
    }

    ticket.status = newStatus;
    displayTickets();
}

// Create status badge
function createStatusBadge(status) {
    const badge = document.createElement("span");

    badge.className = "status";
    badge.textContent = status;

    if (status === "Open") {
        badge.classList.add("open");
    } else if (status === "In Progress") {
        badge.classList.add("progress");
    } else {
        badge.classList.add("resolved");
    }

    return badge;
}

// Create a table row
function createTicketRow(ticket, isAdmin) {
    const row = document.createElement("tr");

    const idCell = document.createElement("td");
    idCell.textContent = `#${ticket.id}`;

    const titleCell = document.createElement("td");
    titleCell.textContent = ticket.title;

    const statusCell = document.createElement("td");
    statusCell.appendChild(createStatusBadge(ticket.status));

    row.append(idCell, titleCell, statusCell);

    if (isAdmin) {
        const actionCell = document.createElement("td");
        const select = document.createElement("select");

        select.className = "status-select";

        ["Open", "In Progress", "Resolved"].forEach(status => {
            const option = document.createElement("option");
            option.value = status;
            option.textContent = status;
            select.appendChild(option);
        });

        select.value = ticket.status;

        select.addEventListener("change", () => {
            updateTicket(ticket.id, select.value);
        });

        actionCell.appendChild(select);
        row.appendChild(actionCell);
    }

    return row;
}

// Display tickets in both views
function displayTickets() {
    userTicketList.replaceChildren();
    adminTicketList.replaceChildren();

    tickets.forEach(ticket => {
        userTicketList.appendChild(createTicketRow(ticket, false));
        adminTicketList.appendChild(createTicketRow(ticket, true));
    });

    ticketCount.textContent = `${tickets.length} Tickets`;
}

// Start with the user view
switchView("user");

