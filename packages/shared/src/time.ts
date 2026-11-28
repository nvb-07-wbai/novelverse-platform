const saigonFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Saigon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function saigonDate(date: Date = new Date()): string {
  return saigonFormatter.format(date);
}
