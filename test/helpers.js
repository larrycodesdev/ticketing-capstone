/** Start a server on a free port; returns its base URL and a close function. */
export async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }),
  };
}

/** A logger that keeps errors instead of printing them, so tests stay quiet. */
export function quietLogger() {
  const errors = [];
  return { errors, error: (e) => errors.push(e), log() {}, warn() {}, info() {} };
}

/** Insert a user straight into the repository (no password), for tests that do not log in. */
export async function addUser(repo, id, role = 'attendee') {
  return repo.insertUser({ id, email: `${id}@test.local`, role, passwordHash: null, createdAt: new Date().toISOString() });
}
