import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { validateEnv } from '@/config/env.validation.js';
import { createDataSourceOptions } from './data-source-options.js';

export default new DataSource(createDataSourceOptions(validateEnv(process.env)));
