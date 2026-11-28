import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

/**
 * Weekdays follow JavaScript's UTC numbering: 0 = Sunday, 6 = Saturday.
 * Times are 24-hour `HH:mm` strings interpreted in UTC, matching scheduledAt.
 */
export const weekdaySchema = z.number().int().min(0).max(6);
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'وقت غير صالح');

export const availabilityWindowSchema = z
  .object({
    day: weekdaySchema,
    start: timeSchema,
    end: timeSchema,
  })
  .strict()
  .refine((window) => window.start < window.end, {
    message: 'وقت البداية يجب أن يكون قبل وقت النهاية',
    path: ['end'],
  });

export type WeeklyAvailability = z.infer<typeof availabilityWindowSchema>;

function toMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

/** A start time is available when it falls in the window's UTC day and range. */
export function availabilityWindowContains(window: WeeklyAvailability, at: Date): boolean {
  const minutes = at.getUTCHours() * 60 + at.getUTCMinutes();
  return (
    window.day === at.getUTCDay() &&
    minutes >= toMinutes(window.start) &&
    minutes < toMinutes(window.end)
  );
}

/** A whole [start, end) booking must fit inside one weekly window. */
export function availabilityWindowCovers(
  window: WeeklyAvailability,
  start: Date,
  end: Date,
): boolean {
  if (window.day !== start.getUTCDay() || start.getUTCDay() !== end.getUTCDay()) return false;
  const startMinutes = start.getUTCHours() * 60 + start.getUTCMinutes();
  const endMinutes = end.getUTCHours() * 60 + end.getUTCMinutes();
  return startMinutes >= toMinutes(window.start) && endMinutes <= toMinutes(window.end);
}

export const availabilitySchema = z
  .array(availabilityWindowSchema)
  .max(28, 'عدد نوافذ المتاحة غير مسموح')
  .superRefine((windows, ctx) => {
    const byDay = new Map<number, WeeklyAvailability[]>();
    for (const window of windows) {
      byDay.set(window.day, [...(byDay.get(window.day) ?? []), window]);
    }
    for (const [day, dayWindows] of byDay) {
      const sorted = [...dayWindows].sort((a, b) => a.start.localeCompare(b.start));
      for (let index = 1; index < sorted.length; index += 1) {
        const previous = sorted[index - 1] as WeeklyAvailability;
        const current = sorted[index] as WeeklyAvailability;
        if (toMinutes(current.start) < toMinutes(previous.end)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index],
            message: `تتداخل نوافذ المتاحة ليوم ${day}`,
          });
        }
      }
    }
  });

const specializationSchema = z.string().trim().min(1).max(60);

export const specializationsSchema = z
  .array(specializationSchema)
  .max(12, 'عدد التخصصات غير مسموح')
  .transform((items) => [...new Set(items)]);

const blackoutDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ غير صالح')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'تاريخ غير صالح');

export const blackoutDatesSchema = z
  .array(blackoutDateSchema)
  .max(120, 'عدد تواريخ الإيقاف غير مسموح')
  .transform((items) => [...new Set(items)].sort());

export const createInstructorSchema = z
  .object({
    email: z.string().trim().email().max(190),
    name: z.string().trim().min(2).max(120),
    password: z.string().min(8).max(72),
    specializations: specializationsSchema.default([]),
    availability: availabilitySchema.default([]),
    blackoutDates: blackoutDatesSchema.default([]),
  })
  .strict();

export const updateInstructorContextSchema = z
  .object({
    specializations: specializationsSchema.optional(),
    availability: availabilitySchema.optional(),
    blackoutDates: blackoutDatesSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'يجب إدخال حقل واحد على الأقل للتعديل',
  });

export const listInstructorsQuerySchema = z.object({
  ...paginationQuery,
  q: z.string().trim().max(120).optional(),
  specialization: specializationSchema.optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export const listInstructorAssignmentsQuerySchema = z.object({
  ...paginationQuery,
  schoolId: z.string().uuid().optional(),
});

export type CreateInstructorInput = z.infer<typeof createInstructorSchema>;
export type UpdateInstructorContextInput = z.infer<typeof updateInstructorContextSchema>;
export type ListInstructorsQuery = z.infer<typeof listInstructorsQuerySchema>;
export type ListInstructorAssignmentsQuery = z.infer<typeof listInstructorAssignmentsQuerySchema>;
