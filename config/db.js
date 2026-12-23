const mysql = require('mysql2/promise');
require('dotenv').config({ quiet: true });

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'pendataan_warga_rt',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true, // tanggal dikembalikan sebagai string 'YYYY-MM-DD'
});

module.exports = pool;
