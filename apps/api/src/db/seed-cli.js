import { loadConfig } from '../config.js';
import { openDatabase } from './index.js';
import { seedDemo } from './seed.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);
const counts = seedDemo(db);
console.log('Dados sintéticos recriados:', counts);
db.close();
