
from tickets import create_ticket, get_tickets, update_ticket

# Create a test ticket
ticket = create_ticket(
    "Wi-Fi not working",
    "My computer cannot connect to the network"
)

print("Ticket created:")
print(ticket)

# Show all tickets
print("\nAll tickets:")
print(get_tickets())

# Update ticket status
update_ticket(ticket["ticket_id"], "Resolved")

print("\nUpdated ticket:")
print(get_tickets())
