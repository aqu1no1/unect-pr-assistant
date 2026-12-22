const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export interface BusinessCalendar {
	timeZone: string;
	days: ReadonlySet<number>;
	startMinute: number;
	endMinute: number;
}

export interface BusinessCalendarSettings {
	TZ: string;
	BUSINESS_DAYS: string;
	BUSINESS_HOURS_START: string;
	BUSINESS_HOURS_END: string;
}

interface LocalTime {
	weekday: number;
	minuteOfDay: number;
}

function minutesOf(time: string): number {
	const [hours, minutes] = time.split(':').map(Number);
	return hours * HOUR_MINUTES + minutes;
}

export function businessCalendar(settings: BusinessCalendarSettings): BusinessCalendar {
	return {
		timeZone: settings.TZ,
		days: new Set(settings.BUSINESS_DAYS.split(',').map(Number)),
		startMinute: minutesOf(settings.BUSINESS_HOURS_START),
		endMinute: minutesOf(settings.BUSINESS_HOURS_END),
	};
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
	let formatter = formatters.get(timeZone);
	if (formatter === undefined) {
		formatter = new Intl.DateTimeFormat('en-US', {
			timeZone,
			weekday: 'short',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
		});
		formatters.set(timeZone, formatter);
	}
	return formatter;
}

function localTime(instant: Date, timeZone: string): LocalTime {
	const parts = formatterFor(timeZone).formatToParts(instant);
	const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((item) => item.type === type)?.value ?? '';
	return {
		weekday: WEEKDAY_INDEX[part('weekday')],
		minuteOfDay: Number(part('hour')) * HOUR_MINUTES + Number(part('minute')),
	};
}

function startOfMinute(instant: Date): Date {
	return new Date(Math.floor(instant.getTime() / MINUTE_MS) * MINUTE_MS);
}

function plusMinutes(instant: Date, minutes: number): Date {
	return new Date(instant.getTime() + minutes * MINUTE_MS);
}

function minutesUntilNextStart(local: LocalTime, calendar: BusinessCalendar): number {
	if (calendar.days.has(local.weekday) && local.minuteOfDay < calendar.startMinute) {
		return calendar.startMinute - local.minuteOfDay;
	}
	for (let days = 1; days <= 7; days += 1) {
		if (calendar.days.has((local.weekday + days) % 7)) {
			return days * DAY_MINUTES - local.minuteOfDay + calendar.startMinute;
		}
	}
	throw new Error('Calendário sem dias úteis');
}

export function isBusinessTime(instant: Date, calendar: BusinessCalendar): boolean {
	const local = localTime(instant, calendar.timeZone);
	return (
		calendar.days.has(local.weekday) &&
		local.minuteOfDay >= calendar.startMinute &&
		local.minuteOfDay < calendar.endMinute
	);
}

export function nextBusinessTime(instant: Date, calendar: BusinessCalendar): Date {
	if (isBusinessTime(instant, calendar)) {
		return instant;
	}
	const start = startOfMinute(instant);
	return plusMinutes(start, minutesUntilNextStart(localTime(start, calendar.timeZone), calendar));
}

export function addBusinessHours(start: Date, hours: number, calendar: BusinessCalendar): Date {
	let remaining = hours * HOUR_MINUTES;
	let cursor = startOfMinute(start);
	while (remaining > 0) {
		cursor = nextBusinessTime(cursor, calendar);
		const available = calendar.endMinute - localTime(cursor, calendar.timeZone).minuteOfDay;
		const used = Math.min(available, remaining);
		cursor = plusMinutes(cursor, used);
		remaining -= used;
	}
	return cursor;
}
