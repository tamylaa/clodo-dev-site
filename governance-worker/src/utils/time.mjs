export function nowIso() {
    return new Date().toISOString();
}

export function addSeconds(iso, seconds) {
    const base = new Date(iso).getTime();
    return new Date(base + seconds * 1000).toISOString();
}
