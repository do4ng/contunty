import {
  GET as rawGET,
  POST as rawPOST,
  PUT as rawPUT,
  PATCH as rawPATCH,
  DELETE as rawDELETE,
  HEAD as rawHEAD,
  OPTIONS as rawOPTIONS,
  fetch as rawFetch,
} from '../dist/server/vercel.mjs';

function withPrivateNoStore(handler) {
  return async function wrapped(request) {
    const response = await handler(request);
    const headers = new Headers(response.headers);
    headers.set('cache-control', 'private, no-store');
    headers.set('x-content-type-options', 'nosniff');
    headers.set('x-frame-options', 'DENY');
    headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');

    const vary = headers.get('vary');
    if (!vary) {
      headers.set('vary', 'Cookie');
    } else if (!vary.split(',').some((v) => v.trim().toLowerCase() === 'cookie')) {
      headers.set('vary', `${vary}, Cookie`);
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

export const GET = withPrivateNoStore(rawGET);
export const POST = withPrivateNoStore(rawPOST);
export const PUT = withPrivateNoStore(rawPUT);
export const PATCH = withPrivateNoStore(rawPATCH);
export const DELETE = withPrivateNoStore(rawDELETE);
export const HEAD = withPrivateNoStore(rawHEAD);
export const OPTIONS = withPrivateNoStore(rawOPTIONS);
export const fetch = withPrivateNoStore(rawFetch);

export default {
  GET,
  POST,
  PUT,
  PATCH,
  DELETE,
  HEAD,
  OPTIONS,
  fetch,
};
