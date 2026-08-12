import { Router } from 'express';
import { z } from 'zod';
import { db, getCompany } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { ah, audit, now, parse } from '../lib/util.js';
import { FICA, FUTA, TAX_YEAR, listStates } from '../services/taxEngine.js';

export const companyRouter = Router();
companyRouter.use(requireAuth);

companyRouter.get('/', (_req, res) => {
  res.json({
    company: getCompany(),
    taxYear: TAX_YEAR,
    constants: { fica: FICA, futa: FUTA },
    states: listStates(),
  });
});

const companyInput = z.object({
  legalName: z.string().min(1),
  dba: z.string().optional().nullable(),
  ein: z.string().optional().nullable(),
  addressLine1: z.string().optional().nullable(),
  addressLine2: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  state: z.string().optional().nullable(),
  postalCode: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  payFrequency: z.enum(['weekly', 'biweekly', 'semimonthly', 'monthly']),
  overtimeThreshold: z.number().min(0).max(168),
  overtimeMultiplier: z.number().min(1).max(5),
  doubletimeThreshold: z.number().min(0).max(168).nullable().optional(),
  doubletimeMultiplier: z.number().min(1).max(5).default(2),
  sutaRate: z.number().min(0).max(1),
  sutaWageBase: z.number().int().min(0),
});

companyRouter.put('/', requireRole('admin'), ah(async (req, res) => {
  const body = parse(companyInput, req.body);

  db.prepare(`
    UPDATE company SET legal_name = @legal_name, dba = @dba, ein = @ein,
      address_line1 = @address_line1, address_line2 = @address_line2, city = @city,
      state = @state, postal_code = @postal_code, phone = @phone,
      pay_frequency = @pay_frequency, overtime_threshold = @overtime_threshold,
      overtime_multiplier = @overtime_multiplier, doubletime_threshold = @doubletime_threshold,
      doubletime_multiplier = @doubletime_multiplier, suta_rate = @suta_rate,
      suta_wage_base = @suta_wage_base, updated_at = @updated_at
    WHERE id = 1`).run({
    legal_name: body.legalName,
    dba: body.dba || null,
    ein: body.ein || null,
    address_line1: body.addressLine1 || null,
    address_line2: body.addressLine2 || null,
    city: body.city || null,
    state: body.state || null,
    postal_code: body.postalCode || null,
    phone: body.phone || null,
    pay_frequency: body.payFrequency,
    overtime_threshold: body.overtimeThreshold,
    overtime_multiplier: body.overtimeMultiplier,
    doubletime_threshold: body.doubletimeThreshold ?? null,
    doubletime_multiplier: body.doubletimeMultiplier,
    suta_rate: body.sutaRate,
    suta_wage_base: body.sutaWageBase,
    updated_at: now(),
  });

  audit(req, { action: 'company.update', entity: 'company', entityId: '1', summary: 'Updated company settings' });
  res.json({ company: getCompany() });
}));
