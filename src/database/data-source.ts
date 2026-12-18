import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { validateDatabaseEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from './data-source-options.js';

export default new DataSource(createDataSourceOptions(validateDatabaseEnv(process.env)));
