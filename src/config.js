const nodeEnv = process.env.NODE_ENV || 'development';

if (nodeEnv !== 'production') {
  require('dotenv').config();
}

module.exports = {
  DATABASE_URL: process.env.DATABASE_URL,
  SESSION_SECRET: process.env.SESSION_SECRET,
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT || 3000),
};