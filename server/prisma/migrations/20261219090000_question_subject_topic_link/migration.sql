-- Add optional subject/topic ownership links to generated questions so
-- tutor attempts can update real topic progress without changing history.
ALTER TABLE "GeneratedQuestion" ADD COLUMN "subjectId" TEXT;
ALTER TABLE "GeneratedQuestion" ADD COLUMN "topicId" TEXT;

CREATE INDEX "GeneratedQuestion_subjectId_idx" ON "GeneratedQuestion"("subjectId");
CREATE INDEX "GeneratedQuestion_topicId_idx" ON "GeneratedQuestion"("topicId");
