import { Reflector } from '@nestjs/core';
import type { ProjectResource } from '@/auth/project-resource.enum.js';

export interface ProjectAccessRule {
	resource: ProjectResource;
	param: string;
}

export const ProjectAccess = Reflector.createDecorator<ProjectAccessRule>();
