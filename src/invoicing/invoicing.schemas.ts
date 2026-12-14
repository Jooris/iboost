import { z } from 'zod';

export const createInvoiceSchema = z.strictObject({
  immoCompanyId: z.uuid(),
  jobIds: z.array(z.uuid()).min(1).max(1000),
});
export type CreateInvoice = z.infer<typeof createInvoiceSchema>;

export const addJobsSchema = z.strictObject({ jobIds: z.array(z.uuid()).min(1).max(1000) });
export type AddJobs = z.infer<typeof addJobsSchema>;

export const listInvoicesSchema = z.strictObject({
  immoCompanyId: z.uuid().optional(),
  status: z.enum(['DRAFT', 'ISSUED', 'PAID', 'CANCELLED']).optional(),
  view: z.enum(['unpaid', 'overdue', 'deviating']).optional(),
});
export type ListInvoices = z.infer<typeof listInvoicesSchema>;

export const uninvoicedSchema = z.strictObject({ immoCompanyId: z.uuid().optional() });
export type Uninvoiced = z.infer<typeof uninvoicedSchema>;

export const manualPaymentSchema = z.strictObject({
  /** Defaults to what is still open. */
  amountCents: z.int().min(1).max(100_000_000).optional(),
  valueDate: z.iso.date().optional(),
  note: z.string().trim().max(500).optional(),
});
export type ManualPayment = z.infer<typeof manualPaymentSchema>;

export const listPaymentsSchema = z.strictObject({
  match: z.enum(['MATCHED', 'DEVIATING', 'UNMATCHED', 'IGNORED']).optional(),
  invoiceId: z.uuid().optional(),
});
export type ListPayments = z.infer<typeof listPaymentsSchema>;

/** Put on an invoice (null: take off), or set aside with ignore. */
export const assignPaymentSchema = z
  .strictObject({
    invoiceId: z.uuid().nullable().optional(),
    ignore: z.literal(true).optional(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .refine((v) => !(v.ignore && v.invoiceId), 'Either an invoice or ignore');
export type AssignPayment = z.infer<typeof assignPaymentSchema>;

export const sendReminderSchema = z.strictObject({
  /** Added to the mail, above the standard text. */
  note: z.string().trim().max(2000).optional(),
});
export type SendReminder = z.infer<typeof sendReminderSchema>;
