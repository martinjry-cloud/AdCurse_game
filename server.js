import { startServer } from "./저주정화게임/server.js";
export { handleRequest, enableIndonesia } from "./저주정화게임/server.js";

if (import.meta.main ?? process.argv[1] === import.meta.filename) startServer();
