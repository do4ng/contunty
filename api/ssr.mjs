import adapter from '../dist/server/vercel.mjs';

export const GET = adapter.GET;
export const POST = adapter.POST;
export const PUT = adapter.PUT;
export const PATCH = adapter.PATCH;
export const DELETE = adapter.DELETE;
export const HEAD = adapter.HEAD;
export const OPTIONS = adapter.OPTIONS;
export const fetch = adapter.fetch;

export default adapter;
