import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository as TypeOrmRepository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { returnedIds } from '@/common/returned-ids.js';
import type { EnvironmentVariables } from '@/config/env.validation.js';
import { Repository } from '@/repositories/entities/repository.entity.js';
import { WebhookEvent } from './entities/webhook-event.entity.js';
import { WebhookEventStatus } from './enums/webhook-event-status.enum.js';
import { isSupportedEvent, readGithubPayload, type GithubPayload } from './github-delivery.js';
import { GithubEventsProducer, type GithubEventToEnqueue } from './github-events.producer.js';

export interface GithubDelivery {
	deliveryId: string;
	event: string;
	payload: unknown;
}

@Injectable()
export class GithubWebhookService {
	private readonly logger = new Logger(GithubWebhookService.name);

	constructor(
		@InjectRepository(WebhookEvent) private readonly webhookEvents: TypeOrmRepository<WebhookEvent>,
		@InjectRepository(Repository) private readonly repositories: TypeOrmRepository<Repository>,
		private readonly producer: GithubEventsProducer,
		private readonly config: ConfigService<EnvironmentVariables, true>,
	) {}

	async receive({ deliveryId, event, payload }: GithubDelivery): Promise<void> {
		const fields = readGithubPayload(event, payload);
		const repositoryId = await this.registeredRepositoryId(event, fields);
		const webhookEventId = await this.register(deliveryId, event, fields, repositoryId);
		if (webhookEventId === null) {
			this.logger.log({ deliveryId, event }, 'Entrega repetida do GitHub');
			return;
		}
		if (repositoryId === null) {
			this.logger.debug({ deliveryId, event }, 'Entrega do GitHub ignorada');
			return;
		}
		void this.enqueue({ webhookEventId, deliveryId });
	}

	private async registeredRepositoryId(event: string, fields: GithubPayload): Promise<string | null> {
		const { installationId, githubRepositoryId, pullRequestNumber, headSha } = fields;
		const expectedInstallationId = String(this.config.get('GITHUB_APP_INSTALLATION_ID', { infer: true }));
		if (
			!isSupportedEvent(event) ||
			installationId !== expectedInstallationId ||
			githubRepositoryId === null ||
			(pullRequestNumber === null && headSha === null)
		) {
			return null;
		}
		const repository = await this.repositories.findOne({
			where: { githubRepositoryId, installationId },
			select: { id: true },
		});
		return repository?.id ?? null;
	}

	private async register(
		deliveryId: string,
		event: string,
		{ action, pullRequestNumber, headSha }: GithubPayload,
		repositoryId: string | null,
	): Promise<string | null> {
		const inserted = await this.webhookEvents
			.createQueryBuilder()
			.insert()
			.values({
				id: uuidv7(),
				deliveryId,
				event,
				action,
				repositoryId,
				pullRequestNumber,
				headSha,
				status: repositoryId === null ? WebhookEventStatus.IGNORED : WebhookEventStatus.RECEIVED,
			})
			.orIgnore()
			.returning(['id'])
			.execute();
		const [id] = returnedIds(inserted);
		return id ?? null;
	}

	private async enqueue(event: GithubEventToEnqueue): Promise<void> {
		try {
			await this.producer.enqueue(event);
		} catch (error) {
			this.logger.error({ ...event, err: error }, 'Entrega registrada, mas fora da fila até a reidratação');
		}
	}
}
