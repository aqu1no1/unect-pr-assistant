import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessPolicy } from './access-policy.service.js';
import { ProjectAccessGuard } from './guards/project-access.guard.js';
import { ServiceUserGuard } from './guards/service-user.guard.js';
import { RolesGuard } from './guards/roles.guard.js';

@Module({
	providers: [
		AccessPolicy,
		{ provide: APP_GUARD, useClass: ServiceUserGuard },
		{ provide: APP_GUARD, useClass: RolesGuard },
		{ provide: APP_GUARD, useClass: ProjectAccessGuard },
	],
	exports: [AccessPolicy],
})
export class AuthModule {}
