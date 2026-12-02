import { createDatabase } from './db.js';
import { createApp } from './app.js';
import { seedIfEmpty } from './seed.js';

const PORT = Number(process.env.PORT || 3001);
const db = createDatabase();
seedIfEmpty(db);

const app = createApp(db);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`ProofDesk API server listening on http://0.0.0.0:${PORT}`);
});
