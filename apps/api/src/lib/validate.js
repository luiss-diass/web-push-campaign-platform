import { z } from 'zod';
import { badRequest } from './errors.js';

// Mensagens de validação em português (exibidas ao lado dos campos no painel).
z.config(z.locales.pt());

export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw badRequest(
      'Dados inválidos',
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}

export const idParam = z.coerce.number().int().positive();

const relativeOrHttps = z
  .string()
  .max(500)
  .refine((v) => v.startsWith('/') ? !v.startsWith('//') : /^https:\/\//.test(v), 'Use um caminho relativo (/...) ou URL https://');

export const campaignInput = z.object({
  name: z.string().trim().min(2).max(120),
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(240),
  url: relativeOrHttps.optional().nullable(),
  segmentId: z.number().int().positive().optional().nullable(),
});

export const automationInput = z.object({
  name: z.string().trim().min(2).max(120),
  eventType: z.string().trim().regex(/^[a-z0-9_]{2,40}$/, 'Use minúsculas, números e _'),
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(240),
  url: relativeOrHttps.optional().nullable(),
  delayMinutes: z.number().int().min(0).max(60 * 24 * 30),
  cancelOnEvent: z.string().trim().regex(/^[a-z0-9_]{2,40}$/).optional().nullable().or(z.literal('').transform(() => null)),
  cooldownHours: z.number().int().min(0).max(24 * 90).default(0),
  enabled: z.boolean().default(true),
});

export const eventInput = z
  .object({
    type: z.string().trim().regex(/^[a-z0-9_]{2,40}$/),
    contactId: z.number().int().positive().optional(),
    externalId: z.string().trim().min(1).max(80).optional(),
    payload: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean()])).default({}),
  })
  .refine((v) => v.contactId || v.externalId, 'Informe contactId ou externalId');

export const subscriptionInput = z.object({
  subscription: z.object({
    endpoint: z.string().url().max(1000),
    keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
  }),
  name: z.string().trim().max(80).optional(),
  interests: z.array(z.string().max(40)).max(10).default([]),
  externalId: z.string().regex(/^web-[A-Za-z0-9_-]{6,40}$/).optional(),
});
