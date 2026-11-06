import { baseConfig } from '@zewarhub/config/eslint';
import nextVitals from 'eslint-config-next/core-web-vitals';

const config = [...baseConfig(import.meta.dirname), ...nextVitals];

export default config;
