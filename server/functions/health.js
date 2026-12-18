// API function: health. Whether the planner's API answers, and the desktop release it is built for. The logic is in lib/health.js.
import { createHealthApi } from '../lib/health.js';

let api;
const get = () => (api ??= createHealthApi());

export const handler = (event) => get().health(event);
