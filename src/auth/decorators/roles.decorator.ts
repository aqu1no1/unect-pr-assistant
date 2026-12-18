import { Reflector } from '@nestjs/core';
import type { UserRole } from '@/users/enums/user-role.enum.js';

export const Roles = Reflector.createDecorator<readonly UserRole[]>();
