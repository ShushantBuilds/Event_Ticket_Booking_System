function toIcsTimestamp(date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(value = "") {
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function downloadBookingIcs(booking) {
  if (!booking?.event) return;

  const start = new Date(booking.event.date_time);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000); // default 2h duration
  const now = new Date();

  const descriptionLines = [
    `EventPulse Booking (${booking.tickets} ticket${booking.tickets === 1 ? "" : "s"})`,
    booking.pass_code ? `Gate Pass Code: ${booking.pass_code}` : null,
    `Event Code: ${booking.event.event_code}`,
  ]
    .filter(Boolean)
    .join("\\n");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EventPulse//Ticketing//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${booking.id}@eventpulse.shushant.me`,
    `DTSTAMP:${toIcsTimestamp(now)}`,
    `DTSTART:${toIcsTimestamp(start)}`,
    `DTEND:${toIcsTimestamp(end)}`,
    `SUMMARY:${escapeIcsText(booking.event.name)}`,
    `LOCATION:${escapeIcsText(booking.event.venue)}`,
    `DESCRIPTION:${descriptionLines}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  const blob = new Blob([lines.join("\r\n")], {
    type: "text/calendar;charset=utf-8",
  });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", `eventpulse-${booking.event.event_code}.ics`);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}