-- Legacy activity definitions were allowed on any lesson kind. Move them to
-- standalone ACTIVITY items so the new content-type checks keep them usable.
-- Enum values must be committed by the previous migration before they can be
-- referenced here.
UPDATE "Lesson"
SET kind = 'ACTIVITY'
WHERE "activityConfig" IS NOT NULL AND kind <> 'ACTIVITY';
