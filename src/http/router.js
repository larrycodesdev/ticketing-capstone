/**
 * A tiny router: method + path pattern, with :params.
 *   router.get('/api/events/:id', handler)
 *   router.match('GET', '/api/events/42') -> { handler, params: { id: '42' } }
 */
export class Router {
  #routes = [];

  add(method, pattern, handler) {
    if (typeof handler !== 'function') throw new TypeError(`No handler for ${method} ${pattern}`);
    const names = [];
    const source = pattern
      .split('/')
      .map((part) => {
        if (part.startsWith(':')) {
          names.push(part.slice(1));
          return '([^/]+)';
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    this.#routes.push({ method: method.toUpperCase(), pattern, regex: new RegExp(`^${source}/?$`), names, handler });
    return this;
  }

  get(pattern, handler) { return this.add('GET', pattern, handler); }
  post(pattern, handler) { return this.add('POST', pattern, handler); }
  put(pattern, handler) { return this.add('PUT', pattern, handler); }
  patch(pattern, handler) { return this.add('PATCH', pattern, handler); }
  delete(pattern, handler) { return this.add('DELETE', pattern, handler); }

  /**
   * @returns {{ handler, params } | { allowed: string[] } | null}
   *   a match; or the methods that path does allow (for a 405); or null (404).
   */
  match(method, path) {
    const allowed = [];
    for (const route of this.#routes) {
      const found = route.regex.exec(path);
      if (!found) continue;
      if (route.method !== method.toUpperCase()) {
        allowed.push(route.method);
        continue;
      }
      const params = {};
      route.names.forEach((name, i) => {
        params[name] = safeDecode(found[i + 1]);
      });
      if (Object.values(params).includes(null)) return null; // undecodable %xx: treat as not found
      return { handler: route.handler, params };
    }
    return allowed.length > 0 ? { allowed: [...new Set(allowed)] } : null;
  }
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
