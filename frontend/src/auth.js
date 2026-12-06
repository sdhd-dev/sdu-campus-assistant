export const SESSION_EXPIRED = 'Your session has expired. Please sign in again.';

export class ApiError extends Error {
  constructor(kind, status = null) {
    const messages = {
      unavailable: 'The campus service is unavailable. Please try again shortly.',
      timeout: 'The campus service took too long to respond. Please try again.',
      protocol: 'The campus service returned an unexpected response. Please try again.',
    };
    super(messages[kind] || messages.unavailable);
    this.name = 'ApiError'; this.kind = kind; this.status = status;
  }
}

// Session cookies stay in the browser; CSRF tokens live only in component state.
export async function apiRequest(path, { signal, timeout = 15000, query, allowErrorResponse = false, ...options } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
  try {
    const response = await fetch(`/api/${path}/${query ? `?${query}` : ''}`, {
      ...options,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (response.status >= 500 && !allowErrorResponse) throw new ApiError('unavailable', response.status);
    let data = null;
    if (response.status !== 204) {
      try { data = await response.json(); }
      catch { throw new ApiError('protocol', response.status); }
    }
    return { response, data };
  } catch (error) {
    if (signal?.aborted || error instanceof ApiError) throw error;
    throw new ApiError(timedOut ? 'timeout' : 'unavailable');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export function authRequest(path, options) {
  return apiRequest(`auth/${path}`, options);
}

export function isSession(data) {
  return typeof data?.email === 'string' && Boolean(data.email)
    && typeof data.csrf_token === 'string' && Boolean(data.csrf_token);
}

// The server owns the list of affiliations; the page never invents a value.
export function isProfile(data) {
  return isSession(data)
    && typeof data.profile_type === 'string'
    && Array.isArray(data.profile_types) && data.profile_types.length > 0
    && data.profile_types.every((option) => typeof option?.value === 'string'
      && Boolean(option.value) && typeof option.label === 'string' && Boolean(option.label))
    && data.profile_types.some((option) => option.value === data.profile_type)
    && [null, 'STUDENT', 'STAFF'].includes(data.verified_affiliation)
    && (data.university_email === null || typeof data.university_email === 'string')
    && typeof data.verification_available === 'boolean';
}

export function isSecurity(data) {
  return typeof data?.csrf_token === 'string' && Boolean(data.csrf_token)
    && ['google_available', 'google_linked', 'has_password', 'two_factor_enabled',
      'email_two_factor_enabled', 'email_code_pending']
      .every((key) => typeof data[key] === 'boolean')
    && typeof data.email === 'string' && Boolean(data.email)
    && Number.isInteger(data.recovery_codes_remaining) && Number.isInteger(data.email_resend_in);
}

export function isVerification(data) {
  const text = (value) => value === null || (typeof value === 'string' && Boolean(value));
  return typeof data?.csrf_token === 'string' && Boolean(data.csrf_token)
    && ['STUDENT', 'STAFF', 'VISITOR'].includes(data.profile_type)
    && [null, 'STUDENT', 'STAFF'].includes(data.verified_affiliation)
    && text(data.university_email) && text(data.verified_at) && text(data.pending_email)
    && [null, 'STUDENT', 'STAFF'].includes(data.pending_role ?? null)
    && Number.isInteger(data.resend_in) && data.resend_in >= 0
    && ['student_domains', 'staff_domains'].every((key) => Array.isArray(data[key])
      && data[key].every((domain) => typeof domain === 'string'));
}

export function searchRequest(query, page, { faculty = '', type = '', ...options } = {}) {
  return apiRequest('campus/search', { ...options, query: new URLSearchParams({ q: query, page, ...(faculty ? {faculty} : {}), ...(type ? {type} : {}) }) });
}

export function locationRequest(params, options) {
  return apiRequest('campus/location', { ...options, query: params });
}

export function chatRequest(message, { csrfToken, context, selection, history = [], signal } = {}) {
  return apiRequest('campus/chat', {
    method: 'POST', signal, timeout: 45000,
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
    body: JSON.stringify({ message, context, selection, history }),
  });
}
