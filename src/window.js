'use strict';
const { config } = require('./config');

function minutesNowInTz(tz = config.timezone, date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour').value);
  const minute = Number(parts.find((p) => p.type === 'minute').value);
  return (hour % 24) * 60 + minute;
}

/** True when nudge emails are allowed to go out right now. */
function insideNudgeWindow(windowSpec = config.nudgeWindow, nowMinutes = minutesNowInTz()) {
  if (!windowSpec) return true;
  const match = String(windowSpec).match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
  if (!match) return true;
  const start = Number(match[1]) * 60 + Number(match[2]);
  const end = Number(match[3]) * 60 + Number(match[4]);
  return start <= end ? nowMinutes >= start && nowMinutes < end : nowMinutes >= start || nowMinutes < end;
}

module.exports = { insideNudgeWindow, minutesNowInTz };
