require('dotenv').config();
const { createApp } = require('./src/app');

const app = createApp({ corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173' });

const PORT = process.env.PORT || 5050;
app.listen(PORT, () => console.log(`RAG server running on http://localhost:${PORT}`));
