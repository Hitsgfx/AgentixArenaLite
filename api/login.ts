import { handleLogin } from '../src/lib/session.js'; // .js: see stock.ts

const run = (req: Request) => handleLogin(req, process.env);
export { run as GET, run as POST, run as DELETE };
