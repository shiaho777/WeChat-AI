const configured = import.meta.env.VITE_API_URL?.trim();
export const ENV_API_BASE_URL = configured === "/" ? location.origin : configured?.replace(/\/+$/, "");
