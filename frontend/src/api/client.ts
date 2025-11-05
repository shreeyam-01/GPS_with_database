import { API_BASE_URL } from '../constants';

const JSON_HEADERS: HeadersInit = {
  'Content-Type': 'application/json',
};

// Build an absolute URL for API requests.
function buildUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

// Execute a GET request and parse JSON responses.
export async function getJson<TResponse>(path: string): Promise<TResponse> {
  const response = await fetch(buildUrl(path));
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }
  return (await response.json()) as TResponse;
}

// Execute a POST request with a JSON body.
export async function postJson<TBody, TResponse>(
  path: string,
  body: TBody
): Promise<TResponse> {
  const response = await fetch(buildUrl(path), {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }
  return (await response.json()) as TResponse;
}
