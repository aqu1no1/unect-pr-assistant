import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Param,
	ParseUUIDPipe,
	Patch,
	Post,
	Query,
} from '@nestjs/common';
import type { AuthenticatedUser } from '@/auth/authenticated-user.js';
import { CurrentUser } from '@/auth/decorators/current-user.decorator.js';
import { Roles } from '@/auth/decorators/roles.decorator.js';
import { GLOBAL_ROLES } from '@/auth/global-roles.js';
import { PaginationQueryDto, type Page } from '@/common/pagination.js';
import type { AdminMember, AdminProject, AdminRepository, AdminUser } from './admin-items.js';
import { AdminService } from './admin.service.js';
import { AddMemberDto } from './dto/member.dto.js';
import { CreateProjectDto, UpdateProjectDto } from './dto/project.dto.js';
import { CreateRepositoryDto, UpdateRepositoryDto } from './dto/repository.dto.js';
import { CreateUserDto, UpdateUserDto } from './dto/user.dto.js';

@Roles(GLOBAL_ROLES)
@Controller('admin')
export class AdminController {
	constructor(private readonly admin: AdminService) {}

	@Get('users')
	users(@Query() query: PaginationQueryDto): Promise<Page<AdminUser>> {
		return this.admin.users(query);
	}

	@Post('users')
	createUser(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateUserDto): Promise<AdminUser> {
		return this.admin.createUser(actor, dto);
	}

	@Patch('users/:id')
	updateUser(
		@CurrentUser() actor: AuthenticatedUser,
		@Param('id', ParseUUIDPipe) id: string,
		@Body() dto: UpdateUserDto,
	): Promise<AdminUser> {
		return this.admin.updateUser(actor, id, dto);
	}

	@Get('projects')
	projects(@Query() query: PaginationQueryDto): Promise<Page<AdminProject>> {
		return this.admin.projects(query);
	}

	@Post('projects')
	createProject(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateProjectDto): Promise<AdminProject> {
		return this.admin.createProject(actor, dto);
	}

	@Patch('projects/:id')
	updateProject(
		@CurrentUser() actor: AuthenticatedUser,
		@Param('id', ParseUUIDPipe) id: string,
		@Body() dto: UpdateProjectDto,
	): Promise<AdminProject> {
		return this.admin.updateProject(actor, id, dto);
	}

	@Get('projects/:projectId/repositories')
	repositories(
		@Param('projectId', ParseUUIDPipe) projectId: string,
		@Query() query: PaginationQueryDto,
	): Promise<Page<AdminRepository>> {
		return this.admin.repositories(projectId, query);
	}

	@Post('projects/:projectId/repositories')
	createRepository(
		@CurrentUser() actor: AuthenticatedUser,
		@Param('projectId', ParseUUIDPipe) projectId: string,
		@Body() dto: CreateRepositoryDto,
	): Promise<AdminRepository> {
		return this.admin.createRepository(actor, projectId, dto);
	}

	@Patch('repositories/:id')
	updateRepository(
		@CurrentUser() actor: AuthenticatedUser,
		@Param('id', ParseUUIDPipe) id: string,
		@Body() dto: UpdateRepositoryDto,
	): Promise<AdminRepository> {
		return this.admin.updateRepository(actor, id, dto);
	}

	@Delete('repositories/:id')
	@HttpCode(HttpStatus.NO_CONTENT)
	deleteRepository(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
		return this.admin.deleteRepository(actor, id);
	}

	@Get('projects/:projectId/members')
	members(
		@Param('projectId', ParseUUIDPipe) projectId: string,
		@Query() query: PaginationQueryDto,
	): Promise<Page<AdminMember>> {
		return this.admin.members(projectId, query);
	}

	@Post('projects/:projectId/members')
	addMember(
		@CurrentUser() actor: AuthenticatedUser,
		@Param('projectId', ParseUUIDPipe) projectId: string,
		@Body() { userId }: AddMemberDto,
	): Promise<AdminMember> {
		return this.admin.addMember(actor, projectId, userId);
	}

	@Delete('projects/:projectId/members/:userId')
	@HttpCode(HttpStatus.NO_CONTENT)
	endMember(
		@CurrentUser() actor: AuthenticatedUser,
		@Param('projectId', ParseUUIDPipe) projectId: string,
		@Param('userId', ParseUUIDPipe) userId: string,
	): Promise<void> {
		return this.admin.endMember(actor, projectId, userId);
	}
}
