import { addBusinessHours, businessCalendar, isBusinessTime, nextBusinessTime } from './business-calendar.js';

const calendar = businessCalendar({
	TZ: 'America/Sao_Paulo',
	BUSINESS_DAYS: '1,2,3,4,5',
	BUSINESS_HOURS_START: '09:00',
	BUSINESS_HOURS_END: '18:00',
});

describe('calendário de horas úteis', () => {
	it.each([
		['2026-12-21T11:59:00Z', false],
		['2026-12-21T12:00:00-03:00', true],
		['2026-12-21T17:59:00-03:00', true],
		['2026-12-21T18:00:00-03:00', false],
		['2026-12-19T12:00:00-03:00', false],
	])('%s está dentro do horário comercial: %s', (instant, expected) => {
		expect(isBusinessTime(new Date(instant), calendar)).toBe(expected);
	});

	it('leva o instante fora do horário para a próxima abertura', () => {
		expect(nextBusinessTime(new Date('2026-12-18T19:30:00-03:00'), calendar)).toEqual(
			new Date('2026-12-21T09:00:00-03:00'),
		);
		expect(nextBusinessTime(new Date('2026-12-21T07:15:00-03:00'), calendar)).toEqual(
			new Date('2026-12-21T09:00:00-03:00'),
		);
	});

	it('mantém o instante que já está no horário', () => {
		const instant = new Date('2026-12-21T10:30:00-03:00');

		expect(nextBusinessTime(instant, calendar)).toBe(instant);
	});

	it('soma horas úteis pulando a noite e o fim de semana', () => {
		expect(addBusinessHours(new Date('2026-12-18T16:00:00-03:00'), 24, calendar)).toEqual(
			new Date('2026-12-23T13:00:00-03:00'),
		);
	});

	it('conta a partir da abertura quando o pedido chega fora do horário', () => {
		expect(addBusinessHours(new Date('2026-12-19T10:00:00-03:00'), 9, calendar)).toEqual(
			new Date('2026-12-21T18:00:00-03:00'),
		);
	});

	it('respeita os dias úteis configurados', () => {
		const weekend = businessCalendar({
			TZ: 'America/Sao_Paulo',
			BUSINESS_DAYS: '6',
			BUSINESS_HOURS_START: '08:00',
			BUSINESS_HOURS_END: '12:00',
		});

		expect(addBusinessHours(new Date('2026-12-21T10:00:00-03:00'), 6, weekend)).toEqual(
			new Date('2027-01-02T10:00:00-03:00'),
		);
	});
});
