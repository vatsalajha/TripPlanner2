export function install(override?: (url: string, init?: RequestInit) => Response | undefined): void;
export function osrmRoute(stops: [number, number][], speed?: number): unknown;
export function answer(url: string, init?: RequestInit): Response | null;
