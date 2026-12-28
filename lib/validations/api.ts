import { z } from 'zod'

/**
 * Reusable Zod input validation schemas for Planora API routes.
 */

export const voteSchema = z.object({
  item_id: z.string().min(1, 'Item ID is required'),
  vote: z.enum(['up', 'down'], {
    message: "Vote must be either 'up' or 'down'",
  }),
})

export const transitAddSchema = z.object({
  from: z.string().min(1, 'Origin is required'),
  to: z.string().min(1, 'Destination is required'),
  mode: z.enum(['flight', 'train', 'bus', 'drive', 'transit']).default('transit'),
  duration: z.string().optional().default('N/A'),
  day_number: z.number().int().positive().default(1),
  estimated_cost: z.union([z.number(), z.string()]).optional().default(0),
  carrier: z.string().optional(),
})

export const itineraryItemSchema = z.object({
  title: z.string().min(1, 'Title is required').max(200),
  description: z.string().max(2000).optional().default(''),
  category: z
    .enum(['activity', 'food', 'transport', 'accommodation', 'leisure'])
    .default('activity'),
  time_of_day: z
    .enum(['Morning', 'Afternoon', 'Evening', 'Night', 'pre-trip'])
    .default('Morning'),
  location_name: z.string().optional().default(''),
  duration_minutes: z.number().int().nonnegative().optional().default(60),
  estimated_cost: z.number().nonnegative().optional().default(0),
  lat: z.number().optional().default(0),
  lng: z.number().optional().default(0),
  day_number: z.number().int().positive().default(1),
})

export const groupCreateSchema = z.object({
  name: z.string().min(1, 'Group name is required').max(100),
  description: z.string().max(500).optional(),
})

export const groupJoinSchema = z
  .object({
    invite_code: z.string().trim().min(1, 'Invite code is required').max(64).optional(),
    code: z.string().trim().min(1, 'Invite code is required').max(64).optional(),
  })
  .refine((data) => Boolean(data.invite_code || data.code), {
    message: 'Invite code is required',
  })

export const groupMemberAddSchema = z.object({
  user_id: z.string().uuid('Valid user_id is required'),
  role: z.enum(['member', 'admin']).default('member'),
})

export const groupCreateBodySchema = z.object({
  name: z.string().trim().min(1, 'Group name is required').max(100),
  description: z.string().max(500).nullable().optional(),
  cover_image_url: z.string().max(2048).nullable().optional(),
  member_ids: z.array(z.string().uuid()).max(50).optional(),
})

export const plabotMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(4000, 'Message is too long'),
})

export const plabotRequestSchema = z.object({
  messages: z
    .array(plabotMessageSchema)
    .min(1, 'At least one message is required')
    .max(30, 'Conversation is too long'),
  context: z.enum(['landing', 'demo']).optional(),
})

const dateStringSchema = z
  .string()
  .min(1)
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Invalid date format' })

export const planUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(2000).nullable().optional(),
    start_date: dateStringSchema.optional(),
    end_date: dateStringSchema.optional(),
    budget_total: z.number().nonnegative().max(1_000_000_000).optional(),
    currency: z.string().trim().length(3).optional(),
    status: z.enum(['draft', 'confirmed', 'completed', 'cancelled']).optional(),
  })
  .refine(
    (data) => {
      if (data.start_date && data.end_date) {
        return new Date(data.end_date) >= new Date(data.start_date)
      }
      return true
    },
    { message: 'end_date must be on or after start_date', path: ['end_date'] }
  )

export const mergeItemSchema = z.object({
  day_number: z.number().int().min(0).max(365).default(1),
  time_of_day: z.string().min(1).max(50).default('Morning'),
  title: z.string().min(1).max(300),
  description: z.string().max(4000).optional().default(''),
  location_name: z.string().max(500).optional().default(''),
  lat: z.number().optional(),
  lng: z.number().optional(),
  category: z.string().max(50).optional().default('activity'),
  duration_minutes: z.number().nonnegative().max(10080).optional().default(60),
  estimated_cost: z.number().nonnegative().max(1_000_000_000).optional().default(0),
})

export const planMergeSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    start_date: dateStringSchema.optional(),
    end_date: dateStringSchema.optional(),
    budget_total: z.number().nonnegative().max(1_000_000_000).optional(),
    currency: z.string().trim().length(3).optional(),
    keep_items: z.array(z.string().uuid()).optional(),
    new_items: z.array(mergeItemSchema).optional(),
    items: z.array(mergeItemSchema).optional(),
    is_admin: z.boolean().optional(),
  })
  .refine(
    (data) => Array.isArray(data.items) || Array.isArray(data.new_items) || Array.isArray(data.keep_items),
    { message: 'Invalid items parameter' }
  )
  .refine(
    (data) => {
      if (data.start_date && data.end_date) {
        return new Date(data.end_date) >= new Date(data.start_date)
      }
      return true
    },
    { message: 'end_date must be on or after start_date', path: ['end_date'] }
  )

export const expenseCreateSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  amount: z.number().positive('Amount must be positive').max(1_000_000_000),
  paid_by: z.string().uuid('Valid paid_by user ID is required'),
  split_type: z.enum(['equal', 'custom']),
  split_details: z.record(z.string(), z.number().nonnegative()).nullable().optional(),
})

export async function parseJsonBody(
  req: Request
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const data = await req.json()
    return { ok: true, data }
  } catch {
    return { ok: false }
  }
}

