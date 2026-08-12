import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { migrate } from './db.js';
import { attachUser } from './auth.js';
import { authRouter } from './routes/auth.js';
import { employeesRouter } from './routes/employees.js';
import { timesheetsRouter } from './routes/timesheets.js';
import { scheduleRouter } from './routes/schedule.js';
import { payrollRouter } from './routes/payroll.js';
import { bankingRouter } from './routes/banking.js';
import { reportsRouter } from './routes/reports.js';
import { companyRouter } from './routes/company.js';
import { providerName, isLiveMoney } from './services/bank/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4000);

migrate();

const app = express();

app.use(cors({
  origin: process.env.CORS_ORIGIN?.split(',') ?? ['http://localhost:5173', 'http://127.0.0.1:5173'],
  credentials: true,
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(attachUser);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'aurum-payroll',
    bankProvider: providerName(),
    liveMoney: isLiveMoney(),
    time: new Date().toISOString(),
  });
});

app.use('/api/auth', authRouter);
app.use('/api/employees', employeesRouter);
app.use('/api/timesheets', timesheetsRouter);
app.use('/api/schedule', scheduleRouter);
app.use('/api/payroll', payrollRouter);
app.use('/api/banking', bankingRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/company', companyRouter);

// Serve the built SPA when it exists, so `npm run build && npm start` gives
// you the whole product on one port.
const dist = path.join(__dirname, '..', '..', 'web', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));

// eslint-disable-next-line no-unused-vars -- Express identifies error handlers by arity.
app.use((err, _req, res, _next) => {
  const status = err.status ?? 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: err.message || 'Something went wrong.',
    ...(err.details ? { details: err.details } : {}),
  });
});

app.listen(PORT, () => {
  console.log(`\n  Aurum Payroll API → http://localhost:${PORT}`);
  console.log(`  Bank provider: ${providerName()}${isLiveMoney() ? '  ** LIVE MONEY **' : '  (sandbox — no real money moves)'}\n`);
});
