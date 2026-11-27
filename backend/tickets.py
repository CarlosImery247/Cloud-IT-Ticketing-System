
from uuid import uuid4

# Temporary storage for our test tickets
tickets = {}


def create_ticket(title, description):
    ticket_id = str(uuid4())

    ticket = {
        "ticket_id": ticket_id,
        "title": title,
        "description": description,
        "status": "Open"
    }

    tickets[ticket_id] = ticket
    return ticket


def get_tickets():
    return list(tickets.values())


def update_ticket(ticket_id, new_status):
    valid_statuses = ["Open", "In Progress", "Resolved"]

    if new_status not in valid_statuses:
        raise ValueError("Invalid status")

    if ticket_id not in tickets:
        raise ValueError("Ticket not found")

    tickets[ticket_id]["status"] = new_status
    return tickets[ticket_id]
