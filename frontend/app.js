
"use strict";

// AWS configuration
const API_URL =
    "https://f0nk5eaun5.execute-api.us-east-2.amazonaws.com";

const COGNITO_CLIENT_ID =
    "4j53f42s4g5vutona6rlehe43v";

// Replace with the real Cognito domain.
// Example format: https://your-domain.auth.us-east-2.amazoncognito.com
const COGNITO_DOMAIN = "https://us-east-2jlomi6mib.auth.us-east-2.amazoncognito.com";

const REDIRECT_URI =
    "https://d2v3qu2mwfvink.cloudfront.net/";

// HTML elements
const form = document.getElementById("ticketForm");
const lookupForm = document.getElementById("lookupForm");

const userView = document.getElementById("userView");
const adminView = document.getElementById("adminView");

const adminLoginBtn =
    document.getElementById("adminLoginBtn");

const userViewBtn =
    document.getElementById("userViewBtn");

const adminViewBtn =
    document.getElementById("adminViewBtn");

const logoutBtn =
    document.getElementById("logoutBtn");

const adminTicketList =
    document.getElementById("adminTicketList");

const ticketCount =
    document.querySelector(".ticket-count");

const message =
    document.getElementById("message");

let accessToken = null;

// Admin dashboard state. Data always comes from protected GET /tickets.
let adminTickets = [];
const searchTicketsInput = document.getElementById("ticketSearch");
const statusFilterInput = document.getElementById("statusFilter");
const sortTicketsInput = document.getElementById("ticketSort");

// Display messages
function showMessage(text) {
    message.textContent = text;
}

// API Gateway requests
async function apiRequest(path, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    const result = await fetch(API_URL + path, {
        ...options,
        headers
    });

    const content = await result.json().catch(() => ({}));

    if (!result.ok) {
        throw new Error(
            content.error || `HTTP error ${result.status}`
        );
    }

    return content;
}

// CREATE TICKET
form.addEventListener("submit", async event => {
    event.preventDefault();

    const title =
        document.getElementById("title").value.trim();

    const description =
        document.getElementById("description").value.trim();

    if (!title || !description) {
        showMessage("Please complete all fields.");
        return;
    }

    const button = form.querySelector(
        'button[type="submit"]'
    );

    button.disabled = true;

    try {
        const ticket = await apiRequest("/tickets", {
            method: "POST",
            body: JSON.stringify({
                title,
                description
            })
        });

        document.getElementById(
            "createdTicketId"
        ).value = ticket.ticket_id;

        document.getElementById(
            "createdTrackingCode"
        ).value = ticket.tracking_code;

        document.getElementById(
            "ticketResult"
        ).hidden = false;

        document.getElementById(
            "lookupTicketId"
        ).value = ticket.ticket_id;

        document.getElementById(
            "lookupTrackingCode"
        ).value = ticket.tracking_code;

        form.reset();

        showMessage(
            "Ticket created. Save your private tracking code."
        );

        document.getElementById(
            "ticketResult"
        ).scrollIntoView({behavior: "smooth"});

    } catch (error) {
        console.error(error);
        showMessage("Unable to create ticket: " + error.message);

    } finally {
        button.disabled = false;
    }
});

// COPY TICKET INFORMATION
document.getElementById(
    "copyTicketBtn"
).addEventListener("click", async () => {

    const id = document.getElementById(
        "createdTicketId"
    ).value;

    const code = document.getElementById(
        "createdTrackingCode"
    ).value;

    try {
        await navigator.clipboard.writeText(
            `Ticket ID: ${id}\nTracking Code: ${code}`
        );

        showMessage("Ticket details copied.");

    } catch (error) {
        showMessage("Please copy the details manually.");
    }
});

// LOOK UP A TICKET
lookupForm.addEventListener("submit", async event => {
    event.preventDefault();

    const ticketId = document.getElementById(
        "lookupTicketId"
    ).value.trim();

    const trackingCode = document.getElementById(
        "lookupTrackingCode"
    ).value.trim();

    document.getElementById(
        "lookupResult"
    ).hidden = true;

    try {
        const ticket = await apiRequest(
            "/tickets/lookup",
            {
                method: "POST",
                body: JSON.stringify({
                    ticket_id: ticketId,
                    tracking_code: trackingCode
                })
            }
        );

        document.getElementById(
            "resultTitle"
        ).textContent = ticket.title;

        document.getElementById(
            "resultStatus"
        ).textContent = ticket.status;

        document.getElementById(
            "resultDate"
        ).textContent = ticket.created_at
            ? new Date(ticket.created_at).toLocaleString()
            : "Not available";

        document.getElementById(
            "lookupResult"
        ).hidden = false;

        showMessage("Ticket found.");

    } catch (error) {
        console.error(error);
        showMessage(
            "Ticket not found or tracking code is incorrect."
        );
    }
});

// STATUS BADGE
function createStatusBadge(status) {
    const badge = document.createElement("span");

    badge.className = "status";
    badge.textContent = status;

    const classes = {
        "Open": "open",
        "In Progress": "progress",
        "Resolved": "resolved"
    };

    if (classes[status]) {
        badge.classList.add(classes[status]);
    }

    return badge;
}

// ADMIN DASHBOARD: statistics are derived from actual DynamoDB tickets.
function updateDashboard(tickets) {
    const counts = { Open: 0, "In Progress": 0, Resolved: 0 };
    for (const ticket of tickets) {
        if (Object.hasOwn(counts, ticket.status)) counts[ticket.status]++;
    }

    const total = tickets.length;
    const percent = total ? Math.round(counts.Resolved / total * 100) : 0;
    document.getElementById("statTotal").textContent = String(total);
    document.getElementById("statOpen").textContent = String(counts.Open);
    document.getElementById("statProgress").textContent = String(counts["In Progress"]);
    document.getElementById("statResolved").textContent = String(counts.Resolved);
    document.getElementById("resolvedNote").textContent = `${percent}% resolution rate`;
    document.getElementById("donutPercent").textContent = `${percent}%`;
    document.getElementById("legendOpen").textContent = String(counts.Open);
    document.getElementById("legendProgress").textContent = String(counts["In Progress"]);
    document.getElementById("legendResolved").textContent = String(counts.Resolved);

    const donut = document.getElementById("statusDonut");
    const openEnd = total ? counts.Open / total * 100 : 0;
    const progressEnd = total ? (counts.Open + counts["In Progress"]) / total * 100 : 0;
    donut.style.background = total
        ? `conic-gradient(#f7c474 0% ${openEnd}%, #77baff ${openEnd}% ${progressEnd}%, #60eda5 ${progressEnd}% 100%)`
        : "conic-gradient(#30483b 0% 100%)";
    donut.setAttribute("aria-label", `Of ${total} tickets: ${counts.Open} open, ${counts["In Progress"]} in progress, ${counts.Resolved} resolved`);

    renderActivityChart(tickets);
    const stamp = document.getElementById("lastSync");
    stamp.textContent = `Updated ${new Date().toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}`;
}

// Created tickets per local calendar day; existing Lambda has no status-change history.
function renderActivityChart(tickets) {
    const chart = document.getElementById("activityChart");
    chart.replaceChildren();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = [];
    for (let dayOffset = 6; dayOffset >= 0; dayOffset--) {
        const dayStart = new Date(today);
        dayStart.setDate(today.getDate() - dayOffset);
        const nextStart = new Date(dayStart);
        nextStart.setDate(dayStart.getDate() + 1);
        days.push({ start: dayStart, end: nextStart, count: 0 });
    }

    for (const ticket of tickets) {
        if (!ticket.created_at) continue;
        const created = new Date(ticket.created_at);
        if (Number.isNaN(created.getTime())) continue;
        for (const day of days) {
            if (created >= day.start && created < day.end) {
                day.count++;
                break;
            }
        }
    }

    const max = Math.max(1, ...days.map(day => day.count));
    document.getElementById("activityTotal").textContent = String(days.reduce((sum, day) => sum + day.count, 0));
    chart.setAttribute("aria-label", days.map(day => `${day.start.toLocaleDateString("en-US", {month: "short", day: "numeric"})}: ${day.count} tickets`).join("; "));

    for (const day of days) {
        const item = document.createElement("div");
        item.className = "activity-column";
        const visual = document.createElement("div");
        visual.className = "activity-bar-area";
        const bar = document.createElement("div");
        bar.className = "activity-bar";
        if (day.count === 0) bar.classList.add("activity-bar-empty");
        bar.style.height = `${day.count ? Math.max(10, day.count / max * 100) : 3}%`;
        bar.title = `${day.count} created on ${day.start.toLocaleDateString("en-US", {month:"short", day:"numeric"})}`;
        const tooltip = document.createElement("span");
        tooltip.className = "bar-value";
        tooltip.textContent = String(day.count);
        bar.appendChild(tooltip);
        visual.appendChild(bar);
        const label = document.createElement("span");
        label.className = "activity-day";
        label.textContent = day.start.toLocaleDateString("en-US", {weekday: "short"});
        item.append(visual, label);
        chart.appendChild(item);
    }
}

// Text content only: ticket fields are never interpreted as HTML.
function renderAdminQueue() {
    const search = searchTicketsInput.value.trim().toLocaleLowerCase();
    const status = statusFilterInput.value;
    const sort = sortTicketsInput.value;
    const filtered = adminTickets.filter(ticket => {
        if (status !== "all" && ticket.status !== status) return false;
        const combined = [ticket.title, ticket.description, ticket.ticket_id]
            .map(value => String(value ?? "").toLocaleLowerCase()).join(" ");
        return !search || combined.includes(search);
    });

    filtered.sort((a, b) => {
        if (sort === "title") return String(a.title ?? "").localeCompare(String(b.title ?? ""));
        const aTime = Date.parse(a.created_at || "") || 0;
        const bTime = Date.parse(b.created_at || "") || 0;
        return sort === "oldest" ? aTime - bTime : bTime - aTime;
    });

    adminTicketList.replaceChildren();
    if (!filtered.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.className = "empty-queue";
        cell.textContent = adminTickets.length ? "No tickets match your filters." : "No tickets yet. New requests will appear here.";
        row.appendChild(cell);
        adminTicketList.appendChild(row);
    }

    for (const ticket of filtered) {
        const row = document.createElement("tr");
        const idCell = document.createElement("td");
        idCell.textContent = ticket.ticket_id;
        const titleCell = document.createElement("td");
        titleCell.textContent = ticket.title;
        const descriptionCell = document.createElement("td");
        descriptionCell.textContent = ticket.description || "";
        const statusCell = document.createElement("td");
        statusCell.appendChild(createStatusBadge(ticket.status));

        const actionCell = document.createElement("td");
        const select = document.createElement("select");
        select.className = "status-select";
        select.setAttribute("aria-label", `Change status of ticket ${ticket.ticket_id}`);
        for (const s of ["Open", "In Progress", "Resolved"]) {
            const option = document.createElement("option");
            option.value = s;
            option.textContent = s;
            select.appendChild(option);
        }
        select.value = ticket.status;
        select.addEventListener("change", async () => {
            const newStatus = select.value;
            select.disabled = true;
            try {
                await apiRequest("/tickets/" + encodeURIComponent(ticket.ticket_id), {
                    method: "PATCH",
                    headers: { Authorization: `Bearer ${accessToken}` },
                    body: JSON.stringify({ status: newStatus })
                });
                showMessage("Ticket updated successfully.");
                await loadAdminTickets();
            } catch (error) {
                console.error(error);
                showMessage("Unable to update ticket: " + error.message);
                select.value = ticket.status;
            } finally {
                select.disabled = false;
            }
        });
        actionCell.appendChild(select);
        row.append(idCell, titleCell, descriptionCell, statusCell, actionCell);
        adminTicketList.appendChild(row);
    }

    ticketCount.textContent = `${adminTickets.length} Tickets`;
    document.getElementById("visibleTicketCount").textContent =
        `Showing ${filtered.length} of ${adminTickets.length} tickets`;
}

searchTicketsInput.addEventListener("input", renderAdminQueue);
statusFilterInput.addEventListener("change", renderAdminQueue);
sortTicketsInput.addEventListener("change", renderAdminQueue);

async function loadAdminTickets() {
    if (!accessToken) return;
    try {
        const tickets = await apiRequest("/tickets", {
            headers: { Authorization: `Bearer ${accessToken}` }
        });
        if (!Array.isArray(tickets)) throw new Error("Invalid API response");
        adminTickets = tickets;
        updateDashboard(adminTickets);
        renderAdminQueue();
    } catch (error) {
        console.error(error);
        showMessage("Unable to load admin tickets: " + error.message);
    }
}

// SWITCH VIEWS
function showView(admin) {
    // This controls presentation only.
    // Lambda still enforces admin authorization.
    if (admin && !accessToken) return;

    userView.hidden = admin;
    adminView.hidden = !admin;

    userViewBtn.hidden = !admin;
    adminViewBtn.hidden = !admin;

    if (admin) {
        loadAdminTickets();
    }
}

userViewBtn.addEventListener("click", () => {
    showView(false);
});

adminViewBtn.addEventListener("click", () => {
    showView(true);
});

document.getElementById(
    "refreshTicketsBtn"
).addEventListener("click", loadAdminTickets);

// COGNITO AUTHORIZATION CODE + PKCE
function randomString() {
    const bytes = crypto.getRandomValues(
        new Uint8Array(32)
    );

    return Array.from(bytes, b =>
        b.toString(16).padStart(2, "0")
    ).join("");
}

function base64url(bytes) {
    return btoa(
        String.fromCharCode(...bytes)
    ).replace(/\+/g, "-")
     .replace(/\//g, "_")
     .replace(/=+$/, "");
}

async function createChallenge(verifier) {
    const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(verifier)
    );

    return base64url(new Uint8Array(hash));
}

// ADMIN LOGIN
adminLoginBtn.addEventListener("click", async () => {
    if (!COGNITO_DOMAIN) {
        showMessage(
            "Cognito login domain must be configured first."
        );
        return;
    }

    const verifier = randomString();
    const state = randomString();

    sessionStorage.setItem("pkce_verifier", verifier);
    sessionStorage.setItem("oauth_state", state);

    const challenge = await createChallenge(verifier);

    const params = new URLSearchParams({
        response_type: "code",
        client_id: COGNITO_CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        scope: "openid email",
        state,
        code_challenge: challenge,
        code_challenge_method: "S256"
    });

    window.location.assign(
        COGNITO_DOMAIN.replace(/\/$/, "") +
        "/oauth2/authorize?" + params.toString()
    );
});

// Handle Cognito callback
async function handleLoginCallback() {
    const params = new URLSearchParams(
        window.location.search
    );

    const code = params.get("code");
    const state = params.get("state");
    const oauthError = params.get("error");

    if (oauthError) {
        showMessage("Login failed: " + oauthError);
        history.replaceState({}, "", REDIRECT_URI);
        return;
    }

    if (!code) return;

    const expectedState =
        sessionStorage.getItem("oauth_state");

    const verifier =
        sessionStorage.getItem("pkce_verifier");

    if (!expectedState || !verifier ||
        state !== expectedState) {
        showMessage("Invalid login state.");
        history.replaceState({}, "", REDIRECT_URI);
        return;
    }

    sessionStorage.removeItem("oauth_state");
    sessionStorage.removeItem("pkce_verifier");

    history.replaceState({}, "", REDIRECT_URI);

    try {
        const body = new URLSearchParams({
            grant_type: "authorization_code",
            client_id: COGNITO_CLIENT_ID,
            code,
            redirect_uri: REDIRECT_URI,
            code_verifier: verifier
        });

        const result = await fetch(
            COGNITO_DOMAIN.replace(/\/$/, "") +
            "/oauth2/token",
            {
                method: "POST",
                headers: {
                    "Content-Type":
                        "application/x-www-form-urlencoded"
                },
                body: body.toString()
            }
        );

        if (!result.ok) {
            throw new Error("Token exchange failed");
        }

        const tokens = await result.json();

        accessToken = tokens.access_token;

        // The server decides whether this token is Admin.
        // Never grant Admin access based on a button alone.
        await verifyAdminAccess();

    } catch (error) {
        console.error(error);
        accessToken = null;
        showMessage("Admin login failed.");
    }
}

// Verify admin privileges through the protected API
async function verifyAdminAccess() {
    try {
        const result = await fetch(API_URL + "/tickets", {
            headers: {
                Authorization: `Bearer ${accessToken}`
            }
        });

        if (!result.ok) {
            throw new Error("Not authorized as Admin");
        }

        // API returned success after JWT + Lambda checks.
        adminLoginBtn.hidden = true;
        logoutBtn.hidden = false;

        userViewBtn.hidden = false;
        adminViewBtn.hidden = false;

        showMessage("Administrator authenticated.");
        showView(true);

    } catch (error) {
        accessToken = null;
        showMessage("Administrator access denied.");
    }
}

// LOGOUT
logoutBtn.addEventListener("click", () => {
    accessToken = null;

    adminLoginBtn.hidden = false;
    logoutBtn.hidden = true;

    userViewBtn.hidden = true;
    adminViewBtn.hidden = true;

    showView(false);
    showMessage("Signed out from this page.");
});

// START APPLICATION
adminView.hidden = true;
userView.hidden = false;

userViewBtn.hidden = true;
adminViewBtn.hidden = true;
logoutBtn.hidden = true;

handleLoginCallback();
