import { Counter } from 'prom-client';

export const githubRequestFailures = new Counter({
	name: 'unect_github_request_failures_total',
	help: 'Requisições ao GitHub que falharam depois das retentativas, por tipo de erro',
	labelNames: ['kind'] as const,
	registers: [],
});

export const notificationDeliveryFailures = new Counter({
	name: 'unect_notification_delivery_failures_total',
	help: 'Falhas no envio de avisos ao provider, por código',
	labelNames: ['code'] as const,
	registers: [],
});
