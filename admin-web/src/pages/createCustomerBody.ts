export type CreateCustomerForm = {
  name: string;
  email: string;
  phone: string;
  learnerName: string;
  learnerGrade: string;
  courseId: string;
  periodMonths: string;
  cashOrder: boolean;
};

/** Grant length used when the course sets none; matches the CSV import. */
const FALLBACK_PERIOD_MONTHS = 3;

/**
 * Body for POST /storefront/admin/onboarding/create-customer. A course is either
 * sold (a pending cash order) or given free (a grant), never both.
 */
export function createCustomerBody(form: CreateCustomerForm, coursePeriodMonths?: number | null) {
  const { courseId } = form;
  return {
    email: form.email,
    name: form.name,
    ...(form.phone ? { phone: form.phone } : {}),
    learners: [{ name: form.learnerName, ...(form.learnerGrade ? { grade: form.learnerGrade } : {}) }],
    ...(courseId && form.cashOrder ? { order: { courseId, seats: [{ learnerIndex: 0 }] } } : {}),
    ...(courseId && !form.cashOrder
      ? {
          grants: [
            {
              courseId,
              learnerIndex: 0,
              periodMonths: Number(form.periodMonths || coursePeriodMonths || FALLBACK_PERIOD_MONTHS),
            },
          ],
        }
      : {}),
  };
}
