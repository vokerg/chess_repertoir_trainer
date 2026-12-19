// Initially move the bounded Home, authentication and course reads. The existing
// API continues to handle other operations until their Worker acceptance passes.
// The production library catalog exceeded the hosted acceptance and stays on Render.
const paths = new Set([
  '/health', '/api/me', '/api/me/accounts',
  '/api/imported-games', '/api/imported-games/facets', '/api/me/activity/today',
  '/api/me/activity/preferences', '/api/courses',
]);

export function isEdgeRead(method, path) {
  return (method === 'GET' || method === 'HEAD') && (
    paths.has(path) || /^\/api\/courses\/\d+$/.test(path) ||
    /^\/api\/me\/accounts\/\d+\/performance-stats$/.test(path)
  );
}

export function handleOnEdge(request) {
  const path = new URL(request.url).pathname;
  const method = request.method === 'OPTIONS'
    ? request.headers.get('access-control-request-method') : request.method;
  return isEdgeRead(method, path);
}
