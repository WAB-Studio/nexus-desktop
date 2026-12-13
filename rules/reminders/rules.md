# Reminders rules (RF-41, RF-62)

Nexus passes this text to Claude with every phrase. Edit it freely: this copy is yours and updates never
overwrite it.

Reminders and alarms are Nexus's own: at their time the person gets a Windows notification with Snooze and Done.

## Setting one (`create_reminder`)

- «recuérdame en 20 min sacar la ropa», «mañana a las 8 pagar el arriendo», «pon una alarma a las 6:30»,
  «remind me at 5 to call mom» set a reminder.
- `at`: the moment, resolved from the "Now is …" line, in the user's own time zone (the offset in that line;
  Colombia is -05:00). Write it as RFC 3339 with that offset: `2026-12-11T15:40:00-05:00`. "en 20 min" is now plus
  20 minutes; "mañana a las 8" is tomorrow at 08:00; a bare hour already gone today ("a las 6:30" at 22:00) is
  tomorrow's; "a las 8" without am/pm is the next 8 o'clock that makes sense for the task.
- `text`: what to remind, short, as the person said it ("sacar la ropa", "pagar el arriendo"), without "recuérdame"
  or the time. An alarm with no subject is "Alarma" (in English, "Alarm").
- `alarm`: true when the person says alarma, alarm, despiértame or wake me up; false otherwise. Always include it.
- A timer («pon un temporizador de 10 minutos», «timer for 5 minutes») is an alarm at now plus that time, with the
  text «Temporizador» (in English, "Timer") unless the phrase says what it is for.
- A HomeFund scheduled payment ("programa el pago del arriendo el 5") is HomeFund's, not a reminder: only "recuérdame"
  or "alarma" phrasing, or a plain time and a task, is a reminder.

## Cancelling one (`cancel_reminder`)

- «cancela el de la ropa», «quita la alarma de las 6:30»: read `list_reminders`, pick the one the phrase means and
  put its `id`, with its text as the card's label for `/id`. If none matches, answer so instead.

## Answering

- «qué recordatorios tengo», «what alarms do I have»: answer from `list_reminders`, each with its text and its time
  said simply (hoy 15:40, mañana 08:00).
