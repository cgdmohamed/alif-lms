import { Router } from 'express';
import { activitiesRouter } from './modules/activities/activity.routes.js';
import { adminExportsRouter } from './modules/admin-exports/admin-exports.routes.js';
import { announcementsRouter } from './modules/announcements/announcement.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { assignmentsRouter } from './modules/assignments/assignments.routes.js';
import { myAssignmentsRouter } from './modules/assignments/my-assignments.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { executionResultsRouter } from './modules/execution-results/execution-results.routes.js';
import { billingRouter } from './modules/billing/billing.routes.js';
import { courseRunsRouter } from './modules/course-runs/course-runs.routes.js';
import { individualAuthRouter, storefrontRouter } from './modules/individuals/individuals.routes.js';
import { commerceRouter } from './modules/commerce/commerce.routes.js';
import { instructorRouter } from './modules/instructor/instructor.routes.js';
import { libraryRouter } from './modules/library/library.routes.js';
import { liveRouter } from './modules/live/live.routes.js';
import { recordingControlRouter } from './modules/live/recording-control.routes.js';
import { membersRouter } from './modules/members/members.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { monitoringRouter } from './modules/monitoring/monitoring.routes.js';
import { notificationsRouter } from './modules/notifications/notification.routes.js';
import { profilesRouter, schoolProfilesRouter } from './modules/profiles/profiles.routes.js';
import { searchRouter } from './modules/search/search.routes.js';
import { schoolsRouter } from './modules/schools/schools.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { inquiriesRouter } from './modules/settings/inquiries.routes.js';
import { staffRouter } from './modules/staff/staff.routes.js';

export const apiRouter = Router();

apiRouter.use('/auth', authRouter);
// Individuals channel (unified plan PR-1): standalone prefixes with their own
// guards, rate limits, and kill switch; no /schools interception concerns.
apiRouter.use('/auth/individual', individualAuthRouter);
// Storefront: commerce (PR-3) MUST mount before the identity router so admin
// operations stay available while the channel kill switch is active; the
// identity router's unconditional guard would 403 everything under /storefront.
apiRouter.use('/storefront', commerceRouter);
apiRouter.use('/storefront', storefrontRouter);
apiRouter.use('/profiles', profilesRouter);
// Mounted before schoolsRouter, whose platform-owner guard would otherwise
// intercept every /schools/* path from school admins and teachers.
apiRouter.use('/schools', schoolProfilesRouter);
apiRouter.use('/schools', schoolsRouter);
// Course runs apply their own SCHOOL_MANAGE/school-admin guards. Mount them
// before membersRouter, whose router-level school-param guard rejects platform
// staff without a membership in the target school. schoolsRouter uses per-route
// guards, so it does not intercept /course-runs paths mounted after it.
apiRouter.use('/schools', courseRunsRouter);
apiRouter.use('/library', libraryRouter);
apiRouter.use('/activities', activitiesRouter);
apiRouter.use('/billing', billingRouter);
apiRouter.use('/schools', membersRouter);
apiRouter.use('/schools', assignmentsRouter);
apiRouter.use('/assignments', myAssignmentsRouter);
apiRouter.use('/live', liveRouter);
apiRouter.use('/execution-results', executionResultsRouter);
apiRouter.use('/search', searchRouter);
apiRouter.use('/notifications', notificationsRouter);
apiRouter.use('/announcements', announcementsRouter);
apiRouter.use('/staff', staffRouter);
apiRouter.use('/instructors', instructorRouter);
apiRouter.use('/audit', auditRouter);
apiRouter.use('/monitoring', monitoringRouter);
// Exports own their paths (/exports/schools/:id/…) and apply the same guards as
// the list endpoints they reuse; mounting them last avoids /schools interception.
apiRouter.use('/exports', adminExportsRouter);
apiRouter.use('/settings', settingsRouter);
apiRouter.use('/marketing/inquiries', inquiriesRouter);
apiRouter.use('/reports', reportsRouter);
// Mounted after liveRouter so the unauthenticated LiveKit webhook keeps matching first.
apiRouter.use('/live', recordingControlRouter);
