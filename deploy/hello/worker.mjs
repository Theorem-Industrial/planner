// Minimal Worker for P1. Returns JSON so a request has a real (small) body.
const worker = {
  async fetch(request) {
    const url = new URL(request.url);
    return Response.json({ ok: true, path: url.pathname, at: new Date().toISOString() });
  },
};

export default worker;
