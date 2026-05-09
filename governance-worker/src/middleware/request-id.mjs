export function ensureRequestId(request) {
    const headerId = request.headers.get("x-request-id");
    return headerId || crypto.randomUUID();
}
