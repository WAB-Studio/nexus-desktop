-- Meetings, in Meeting Transcriber's own tables and columns (its corpus.db schema, migration
-- 20261203203059_NestedLabels), so its meetings move over by copying rows. Only change: `job_id` in
-- transcription_runs and extraction_runs keeps its value but not its foreign key, as Nexus has no
-- processing_jobs table. Left out (MT internals): __EFMigrationsLock, schema_migrations, settings,
-- audit_events, capture_runs, capture_source_changes, processing_jobs, extraction_refusals, turn_sources.
CREATE TABLE "meetings" (
    "id" TEXT NOT NULL CONSTRAINT "pk_meetings" PRIMARY KEY,
    "context" TEXT NULL,
    "created_at" TEXT NOT NULL,
    "deleted_at" TEXT NULL,
    "duration_ms" INTEGER NULL,
    "language" TEXT NOT NULL,
    "lifecycle_state" TEXT NOT NULL,
    "source_profile" TEXT NOT NULL,
    "started_at" TEXT NOT NULL,
    "title" TEXT NULL,
    "updated_at" TEXT NOT NULL, "archived_at" TEXT NULL, "audio_removed_at" TEXT NULL,
    CONSTRAINT "ck_meetings_deleted_at" CHECK ((lifecycle_state = 'active') = (deleted_at IS NULL)),
    CONSTRAINT "ck_meetings_duration" CHECK (duration_ms IS NULL OR duration_ms >= 0),
    CONSTRAINT "ck_meetings_lifecycle_state" CHECK (lifecycle_state IN ('active', 'deleted', 'deleting')),
    CONSTRAINT "ck_meetings_source_profile" CHECK (source_profile IN ('diarize', 'multichannel'))
);
CREATE INDEX "ix_meetings_lifecycle_state_started_at" ON "meetings" ("lifecycle_state", "started_at");
CREATE INDEX "ix_meetings_started_at" ON "meetings" ("started_at");
CREATE TABLE "utterances" (
    "id" TEXT NOT NULL CONSTRAINT "pk_utterances" PRIMARY KEY,
    "channel" INTEGER NULL,
    "confidence" REAL NULL,
    "end_ms" INTEGER NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "speaker_label" TEXT NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    CONSTRAINT "ak_utterances_meeting_id_ordinal" UNIQUE ("meeting_id", "ordinal"),
    CONSTRAINT "ck_utterances_channel" CHECK (channel IS NULL OR channel IN (0, 1)),
    CONSTRAINT "ck_utterances_confidence" CHECK (confidence IS NULL OR (confidence >= 0.0 AND confidence <= 1.0)),
    CONSTRAINT "ck_utterances_ordinal" CHECK (ordinal >= 0),
    CONSTRAINT "ck_utterances_span" CHECK (start_ms >= 0 AND end_ms >= start_ms),
    CONSTRAINT "fk_utterances_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);
CREATE INDEX "ix_utterances_meeting_id_start_ms" ON "utterances" ("meeting_id", "start_ms");
CREATE TABLE "summaries" (
    "id" TEXT NOT NULL CONSTRAINT "pk_summaries" PRIMARY KEY,
    "meeting_id" TEXT NOT NULL,
    "extraction_run_id" TEXT NOT NULL,
    "abstract" TEXT NULL,
    "body" TEXT NULL,
    "created_at" TEXT NOT NULL,
    CONSTRAINT "fk_summaries_extraction_runs_extraction_run_id" FOREIGN KEY ("extraction_run_id") REFERENCES "extraction_runs" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_summaries_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);
CREATE INDEX "ix_summaries_extraction_run_id" ON "summaries" ("extraction_run_id");
CREATE UNIQUE INDEX "ix_summaries_meeting_id_extraction_run_id" ON "summaries" ("meeting_id", "extraction_run_id");
CREATE TABLE "decisions" (
    "id" TEXT NOT NULL CONSTRAINT "pk_decisions" PRIMARY KEY,
    "created_at" TEXT NOT NULL,
    "decided_by_person_id" TEXT NULL,
    "end_ms" INTEGER NOT NULL,
    "extraction_run_id" TEXT NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "quoted_text" TEXT NOT NULL,
    "source_artifact_sha256" TEXT NOT NULL,
    "speaker_label" TEXT NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "statement" TEXT NOT NULL,
    "utterance_ordinal" INTEGER NOT NULL,
    CONSTRAINT "ck_decisions_evidence_span" CHECK (start_ms >= 0 AND end_ms >= start_ms),
    CONSTRAINT "ck_decisions_ordinal" CHECK (ordinal >= 0),
    CONSTRAINT "fk_decisions_extraction_runs_extraction_run_id" FOREIGN KEY ("extraction_run_id") REFERENCES "extraction_runs" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_decisions_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_decisions_people_decided_by_person_id" FOREIGN KEY ("decided_by_person_id") REFERENCES "people" ("id") ON DELETE SET NULL,
    CONSTRAINT "fk_decisions_utterances_meeting_id_utterance_ordinal" FOREIGN KEY ("meeting_id", "utterance_ordinal") REFERENCES "utterances" ("meeting_id", "ordinal")
);
CREATE INDEX "ix_decisions_decided_by_person_id" ON "decisions" ("decided_by_person_id");
CREATE UNIQUE INDEX "ix_decisions_extraction_run_id_ordinal" ON "decisions" ("extraction_run_id", "ordinal");
CREATE INDEX "ix_decisions_meeting_id" ON "decisions" ("meeting_id");
CREATE INDEX "ix_decisions_meeting_id_utterance_ordinal" ON "decisions" ("meeting_id", "utterance_ordinal");
CREATE TABLE "action_items" (
    "id" TEXT NOT NULL CONSTRAINT "pk_action_items" PRIMARY KEY,
    "created_at" TEXT NOT NULL,
    "due_date" TEXT NULL,
    "end_ms" INTEGER NOT NULL,
    "extraction_run_id" TEXT NOT NULL,
    "meeting_id" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "quoted_text" TEXT NOT NULL,
    "source_artifact_sha256" TEXT NOT NULL,
    "speaker_label" TEXT NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "statement" TEXT NOT NULL,
    "utterance_ordinal" INTEGER NOT NULL,
    CONSTRAINT "ck_action_items_evidence_span" CHECK (start_ms >= 0 AND end_ms >= start_ms),
    CONSTRAINT "ck_action_items_ordinal" CHECK (ordinal >= 0),
    CONSTRAINT "fk_action_items_extraction_runs_extraction_run_id" FOREIGN KEY ("extraction_run_id") REFERENCES "extraction_runs" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_action_items_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_action_items_utterances_meeting_id_utterance_ordinal" FOREIGN KEY ("meeting_id", "utterance_ordinal") REFERENCES "utterances" ("meeting_id", "ordinal")
);
CREATE INDEX "ix_action_items_due_date" ON "action_items" ("due_date");
CREATE UNIQUE INDEX "ix_action_items_extraction_run_id_ordinal" ON "action_items" ("extraction_run_id", "ordinal");
CREATE INDEX "ix_action_items_meeting_id" ON "action_items" ("meeting_id");
CREATE INDEX "ix_action_items_meeting_id_utterance_ordinal" ON "action_items" ("meeting_id", "utterance_ordinal");
CREATE TABLE "action_item_progress" (
    "extraction_run_id" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "state" TEXT NOT NULL,
    "owner_person_id" TEXT NULL,
    "updated_at" TEXT NOT NULL,
    CONSTRAINT "pk_action_item_progress" PRIMARY KEY ("extraction_run_id", "ordinal"),
    CONSTRAINT "ck_action_item_progress_ordinal" CHECK (ordinal >= 0),
    CONSTRAINT "ck_action_item_progress_state" CHECK (state IN ('done', 'dropped', 'open')),
    CONSTRAINT "fk_action_item_progress_extraction_runs_extraction_run_id" FOREIGN KEY ("extraction_run_id") REFERENCES "extraction_runs" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_action_item_progress_people_owner_person_id" FOREIGN KEY ("owner_person_id") REFERENCES "people" ("id") ON DELETE SET NULL
);
CREATE INDEX "ix_action_item_progress_owner_person_id" ON "action_item_progress" ("owner_person_id");
CREATE INDEX "ix_action_item_progress_state" ON "action_item_progress" ("state");
CREATE TABLE "open_questions" (
    "id" TEXT NOT NULL CONSTRAINT "pk_open_questions" PRIMARY KEY,
    "meeting_id" TEXT NOT NULL,
    "extraction_run_id" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "question" TEXT NOT NULL,
    "utterance_ordinal" INTEGER NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "end_ms" INTEGER NOT NULL,
    "speaker_label" TEXT NOT NULL,
    "quoted_text" TEXT NOT NULL,
    "source_artifact_sha256" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,
    CONSTRAINT "ck_open_questions_evidence_span" CHECK (start_ms >= 0 AND end_ms >= start_ms),
    CONSTRAINT "ck_open_questions_ordinal" CHECK (ordinal >= 0),
    CONSTRAINT "fk_open_questions_extraction_runs_extraction_run_id" FOREIGN KEY ("extraction_run_id") REFERENCES "extraction_runs" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_open_questions_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_open_questions_utterances_meeting_id_utterance_ordinal" FOREIGN KEY ("meeting_id", "utterance_ordinal") REFERENCES "utterances" ("meeting_id", "ordinal")
);
CREATE UNIQUE INDEX "ix_open_questions_extraction_run_id_ordinal" ON "open_questions" ("extraction_run_id", "ordinal");
CREATE INDEX "ix_open_questions_meeting_id" ON "open_questions" ("meeting_id");
CREATE INDEX "ix_open_questions_meeting_id_utterance_ordinal" ON "open_questions" ("meeting_id", "utterance_ordinal");
CREATE TABLE "people" (
    "id" TEXT NOT NULL CONSTRAINT "pk_people" PRIMARY KEY,
    "created_at" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "is_me" INTEGER NOT NULL,
    "updated_at" TEXT NOT NULL
);
CREATE TABLE "speaker_assignments" (
    "meeting_id" TEXT NOT NULL,
    "speaker_label" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "assigned_by" TEXT NOT NULL,
    "assigned_at" TEXT NOT NULL,
    CONSTRAINT "pk_speaker_assignments" PRIMARY KEY ("meeting_id", "speaker_label"),
    CONSTRAINT "fk_speaker_assignments_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_speaker_assignments_people_person_id" FOREIGN KEY ("person_id") REFERENCES "people" ("id") ON DELETE CASCADE
);
CREATE INDEX "ix_speaker_assignments_person_id" ON "speaker_assignments" ("person_id");
CREATE TABLE "labels" (
    "id" TEXT NOT NULL CONSTRAINT "pk_labels" PRIMARY KEY,
    "parent_id" TEXT NULL,
    "name" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    CONSTRAINT "fk_labels_labels_parent_id" FOREIGN KEY ("parent_id") REFERENCES "labels" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "ix_labels_name" ON "labels" ("name") WHERE parent_id IS NULL;
CREATE UNIQUE INDEX "ix_labels_parent_id_name" ON "labels" ("parent_id", "name");
CREATE TABLE "meeting_labels" (
    "meeting_id" TEXT NOT NULL,
    "label_id" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,
    CONSTRAINT "pk_meeting_labels" PRIMARY KEY ("meeting_id", "label_id"),
    CONSTRAINT "fk_meeting_labels_labels_label_id" FOREIGN KEY ("label_id") REFERENCES "labels" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_meeting_labels_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);
CREATE INDEX "ix_meeting_labels_label_id" ON "meeting_labels" ("label_id");
CREATE TABLE "meeting_types" (
    "id" TEXT NOT NULL CONSTRAINT "pk_meeting_types" PRIMARY KEY,
    "name" TEXT COLLATE NOCASE NOT NULL,
    "created_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL
);
CREATE UNIQUE INDEX "ix_meeting_types_name" ON "meeting_types" ("name");
CREATE TABLE "meeting_type_links" (
    "meeting_id" TEXT NOT NULL,
    "meeting_type_id" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,
    CONSTRAINT "pk_meeting_type_links" PRIMARY KEY ("meeting_id", "meeting_type_id"),
    CONSTRAINT "fk_meeting_type_links_meeting_types_meeting_type_id" FOREIGN KEY ("meeting_type_id") REFERENCES "meeting_types" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_meeting_type_links_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);
CREATE INDEX "ix_meeting_type_links_meeting_type_id" ON "meeting_type_links" ("meeting_type_id");
CREATE TABLE "person_labels" (
    "person_id" TEXT NOT NULL,
    "label_id" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,
    CONSTRAINT "pk_person_labels" PRIMARY KEY ("person_id", "label_id"),
    CONSTRAINT "fk_person_labels_labels_label_id" FOREIGN KEY ("label_id") REFERENCES "labels" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_person_labels_people_person_id" FOREIGN KEY ("person_id") REFERENCES "people" ("id") ON DELETE CASCADE
);
CREATE INDEX "ix_person_labels_label_id" ON "person_labels" ("label_id");
CREATE TABLE "terminology_corrections" (
    "id" TEXT NOT NULL CONSTRAINT "pk_terminology_corrections" PRIMARY KEY,
    "correct_text" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,
    "match_mode" TEXT NOT NULL,
    "meeting_id" TEXT NULL,
    "label_id" TEXT NULL,
    "wrong_text" TEXT NOT NULL,
    CONSTRAINT "ck_terminology_corrections_scope" CHECK (label_id IS NULL OR meeting_id IS NULL),
    CONSTRAINT "fk_terminology_corrections_labels_label_id" FOREIGN KEY ("label_id") REFERENCES "labels" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_terminology_corrections_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);
CREATE INDEX "ix_terminology_corrections_label_id" ON "terminology_corrections" ("label_id");
CREATE INDEX "ix_terminology_corrections_meeting_id" ON "terminology_corrections" ("meeting_id");
CREATE TABLE "transcription_runs" (
    "id" TEXT NOT NULL CONSTRAINT "pk_transcription_runs" PRIMARY KEY,
    "approved_at" TEXT NULL,
    "audio_sha256" TEXT NOT NULL,
    "billable_config_hash" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,
    "currency" TEXT NULL,
    "estimated_cost_micros" INTEGER NULL,
    "finished_at" TEXT NULL,
    "job_id" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "last_error" TEXT NULL,
    "meeting_id" TEXT NOT NULL,
    "model" TEXT NULL,
    "price_table_version" TEXT NULL,
    "provider" TEXT NOT NULL,
    "response_artifact_id" TEXT NULL,
    "source_profile" TEXT NOT NULL,
    CONSTRAINT "ck_transcription_runs_audio_sha256" CHECK (length(audio_sha256) = 64),
    CONSTRAINT "ck_transcription_runs_cost" CHECK (estimated_cost_micros IS NULL OR estimated_cost_micros >= 0),
    CONSTRAINT "ck_transcription_runs_source_profile" CHECK (source_profile IN ('diarize', 'multichannel')),
    CONSTRAINT "fk_transcription_runs_artifacts_response_artifact_id" FOREIGN KEY ("response_artifact_id") REFERENCES "artifacts" ("id") ON DELETE SET NULL,
    CONSTRAINT "fk_transcription_runs_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);
CREATE INDEX "ix_transcription_runs_audio_sha256_billable_config_hash" ON "transcription_runs" ("audio_sha256", "billable_config_hash");
CREATE INDEX "ix_transcription_runs_job_id" ON "transcription_runs" ("job_id");
CREATE INDEX "ix_transcription_runs_meeting_id" ON "transcription_runs" ("meeting_id");
CREATE INDEX "ix_transcription_runs_response_artifact_id" ON "transcription_runs" ("response_artifact_id");
CREATE TABLE "extraction_runs" (
    "id" TEXT NOT NULL CONSTRAINT "pk_extraction_runs" PRIMARY KEY,
    "accepted_at" TEXT NULL,
    "corrects_run_id" TEXT NULL,
    "created_at" TEXT NOT NULL,
    "input_hash" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "last_error" TEXT NULL,
    "meeting_id" TEXT NOT NULL,
    "model" TEXT NULL,
    "output_artifact_id" TEXT NULL,
    "prompt_version" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_version" TEXT NULL,
    "raw_output_hash" TEXT NULL,
    "schema_version" TEXT NOT NULL,
    "session_id" TEXT NULL, "chosen_at" TEXT NULL,
    CONSTRAINT "ck_extraction_runs_input_hash" CHECK (length(input_hash) = 64),
    CONSTRAINT "ck_extraction_runs_raw_output_hash" CHECK (raw_output_hash IS NULL OR length(raw_output_hash) = 64),
    CONSTRAINT "fk_extraction_runs_artifacts_output_artifact_id" FOREIGN KEY ("output_artifact_id") REFERENCES "artifacts" ("id") ON DELETE SET NULL,
    CONSTRAINT "fk_extraction_runs_extraction_runs_corrects_run_id" FOREIGN KEY ("corrects_run_id") REFERENCES "extraction_runs" ("id") ON DELETE CASCADE,
    CONSTRAINT "fk_extraction_runs_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);
CREATE INDEX "ix_extraction_runs_corrects_run_id" ON "extraction_runs" ("corrects_run_id");
CREATE INDEX "ix_extraction_runs_meeting_id_created_at" ON "extraction_runs" ("meeting_id", "created_at");
CREATE INDEX "ix_extraction_runs_output_artifact_id" ON "extraction_runs" ("output_artifact_id");
CREATE UNIQUE INDEX "ux_extraction_runs_one_correction_per_job" ON "extraction_runs" ("job_id") WHERE corrects_run_id IS NOT NULL;
CREATE TABLE "nodex_notes" (
    "meeting_id" TEXT NOT NULL CONSTRAINT "pk_nodex_notes" PRIMARY KEY,
    "title" TEXT NULL,
    "note_id" TEXT NULL,
    "version" TEXT NULL,
    "pending_since" TEXT NULL,
    "next_try_at" TEXT NULL,
    "tries" INTEGER NOT NULL,
    "synced_at" TEXT NULL,
    "last_error" TEXT NULL,
    CONSTRAINT "ck_nodex_notes_tries" CHECK (tries >= 0),
    CONSTRAINT "fk_nodex_notes_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);
CREATE TABLE "artifacts" (
    "id" TEXT NOT NULL CONSTRAINT "pk_artifacts" PRIMARY KEY,
    "meeting_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "relative_path" TEXT NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "confirmed_at" TEXT NOT NULL,
    CONSTRAINT "ck_artifacts_byte_size" CHECK (byte_size >= 0),
    CONSTRAINT "ck_artifacts_origin" CHECK ((origin = 'source' AND kind IN ('audio', 'deepgram_response', 'extraction', 'manifest', 'spool_block')) OR (origin = 'derived' AND kind IN ('summary', 'transcript', 'utterances'))),
    CONSTRAINT "ck_artifacts_sha256" CHECK (length(sha256) = 64),
    CONSTRAINT "fk_artifacts_meetings_meeting_id" FOREIGN KEY ("meeting_id") REFERENCES "meetings" ("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "ix_artifacts_meeting_id_relative_path" ON "artifacts" ("meeting_id", "relative_path");
CREATE INDEX "ix_artifacts_sha256" ON "artifacts" ("sha256");
CREATE INDEX "ix_artifacts_origin" ON "artifacts" ("origin");
CREATE VIRTUAL TABLE utterances_fts USING fts5 (
    text,
    content = 'utterances',
    content_rowid = 'rowid'
);
CREATE VIRTUAL TABLE summaries_fts USING fts5 (
    abstract,
    body,
    content = 'summaries',
    content_rowid = 'rowid'
);
CREATE TRIGGER summaries_fts_after_insert AFTER INSERT ON summaries BEGIN
    INSERT INTO summaries_fts (rowid, abstract, body) VALUES (new.rowid, new.abstract, new.body);
END;
CREATE TRIGGER summaries_fts_after_delete AFTER DELETE ON summaries BEGIN
    INSERT INTO summaries_fts (summaries_fts, rowid, abstract, body) VALUES ('delete', old.rowid, old.abstract, old.body);
END;
CREATE TRIGGER summaries_fts_after_update AFTER UPDATE ON summaries BEGIN
    INSERT INTO summaries_fts (summaries_fts, rowid, abstract, body) VALUES ('delete', old.rowid, old.abstract, old.body);
    INSERT INTO summaries_fts (rowid, abstract, body) VALUES (new.rowid, new.abstract, new.body);
END;
CREATE TRIGGER utterances_fts_after_insert AFTER INSERT ON utterances BEGIN
    INSERT INTO utterances_fts (rowid, text) VALUES (new.rowid, new.text);
END;
CREATE TRIGGER utterances_fts_after_delete AFTER DELETE ON utterances BEGIN
    INSERT INTO utterances_fts (utterances_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
END;
CREATE TRIGGER utterances_fts_after_update AFTER UPDATE ON utterances BEGIN
    INSERT INTO utterances_fts (utterances_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
    INSERT INTO utterances_fts (rowid, text) VALUES (new.rowid, new.text);
END;
CREATE VIRTUAL TABLE meetings_fts USING fts5 (
    title,
    context,
    content = 'meetings',
    content_rowid = 'rowid'
);
CREATE VIRTUAL TABLE people_fts USING fts5 (
    display_name,
    content = 'people',
    content_rowid = 'rowid'
);
CREATE VIRTUAL TABLE decisions_fts USING fts5 (
    statement,
    content = 'decisions',
    content_rowid = 'rowid'
);
CREATE VIRTUAL TABLE action_items_fts USING fts5 (
    statement,
    content = 'action_items',
    content_rowid = 'rowid'
);
CREATE VIRTUAL TABLE open_questions_fts USING fts5 (
    question,
    content = 'open_questions',
    content_rowid = 'rowid'
);
CREATE TRIGGER people_fts_after_insert AFTER INSERT ON people BEGIN
    INSERT INTO people_fts (rowid, display_name) VALUES (new.rowid, new.display_name);
END;
CREATE TRIGGER people_fts_after_delete AFTER DELETE ON people BEGIN
    INSERT INTO people_fts (people_fts, rowid, display_name) VALUES ('delete', old.rowid, old.display_name);
END;
CREATE TRIGGER people_fts_after_update AFTER UPDATE ON people BEGIN
    INSERT INTO people_fts (people_fts, rowid, display_name) VALUES ('delete', old.rowid, old.display_name);
    INSERT INTO people_fts (rowid, display_name) VALUES (new.rowid, new.display_name);
END;
CREATE TRIGGER decisions_fts_after_insert AFTER INSERT ON decisions BEGIN
    INSERT INTO decisions_fts (rowid, statement) VALUES (new.rowid, new.statement);
END;
CREATE TRIGGER decisions_fts_after_delete AFTER DELETE ON decisions BEGIN
    INSERT INTO decisions_fts (decisions_fts, rowid, statement) VALUES ('delete', old.rowid, old.statement);
END;
CREATE TRIGGER decisions_fts_after_update AFTER UPDATE ON decisions BEGIN
    INSERT INTO decisions_fts (decisions_fts, rowid, statement) VALUES ('delete', old.rowid, old.statement);
    INSERT INTO decisions_fts (rowid, statement) VALUES (new.rowid, new.statement);
END;
CREATE TRIGGER action_items_fts_after_insert AFTER INSERT ON action_items BEGIN
    INSERT INTO action_items_fts (rowid, statement) VALUES (new.rowid, new.statement);
END;
CREATE TRIGGER action_items_fts_after_delete AFTER DELETE ON action_items BEGIN
    INSERT INTO action_items_fts (action_items_fts, rowid, statement) VALUES ('delete', old.rowid, old.statement);
END;
CREATE TRIGGER action_items_fts_after_update AFTER UPDATE ON action_items BEGIN
    INSERT INTO action_items_fts (action_items_fts, rowid, statement) VALUES ('delete', old.rowid, old.statement);
    INSERT INTO action_items_fts (rowid, statement) VALUES (new.rowid, new.statement);
END;
CREATE TRIGGER open_questions_fts_after_insert AFTER INSERT ON open_questions BEGIN
    INSERT INTO open_questions_fts (rowid, question) VALUES (new.rowid, new.question);
END;
CREATE TRIGGER open_questions_fts_after_delete AFTER DELETE ON open_questions BEGIN
    INSERT INTO open_questions_fts (open_questions_fts, rowid, question) VALUES ('delete', old.rowid, old.question);
END;
CREATE TRIGGER open_questions_fts_after_update AFTER UPDATE ON open_questions BEGIN
    INSERT INTO open_questions_fts (open_questions_fts, rowid, question) VALUES ('delete', old.rowid, old.question);
    INSERT INTO open_questions_fts (rowid, question) VALUES (new.rowid, new.question);
END;
CREATE TRIGGER meetings_fts_after_insert AFTER INSERT ON meetings BEGIN
    INSERT INTO meetings_fts (rowid, title, context) VALUES (new.rowid, new.title, new.context);
END;
CREATE TRIGGER meetings_fts_after_delete AFTER DELETE ON meetings BEGIN
    INSERT INTO meetings_fts (meetings_fts, rowid, title, context) VALUES ('delete', old.rowid, old.title, old.context);
END;
CREATE TRIGGER meetings_fts_after_update AFTER UPDATE ON meetings BEGIN
    INSERT INTO meetings_fts (meetings_fts, rowid, title, context) VALUES ('delete', old.rowid, old.title, old.context);
    INSERT INTO meetings_fts (rowid, title, context) VALUES (new.rowid, new.title, new.context);
END;
CREATE VIRTUAL TABLE utterances_fts_terms USING fts5vocab (utterances_fts, 'row');
CREATE VIRTUAL TABLE labels_fts USING fts5 (
    name,
    content = 'labels',
    content_rowid = 'rowid'
);
CREATE TRIGGER labels_fts_after_insert AFTER INSERT ON labels BEGIN
    INSERT INTO labels_fts (rowid, name) VALUES (new.rowid, new.name);
END;
CREATE TRIGGER labels_fts_after_delete AFTER DELETE ON labels BEGIN
    INSERT INTO labels_fts (labels_fts, rowid, name) VALUES ('delete', old.rowid, old.name);
END;
CREATE TRIGGER labels_fts_after_update AFTER UPDATE ON labels BEGIN
    INSERT INTO labels_fts (labels_fts, rowid, name) VALUES ('delete', old.rowid, old.name);
    INSERT INTO labels_fts (rowid, name) VALUES (new.rowid, new.name);
END;
CREATE VIRTUAL TABLE meeting_types_fts USING fts5 (
    name,
    content = 'meeting_types',
    content_rowid = 'rowid'
);
CREATE TRIGGER meeting_types_fts_after_insert AFTER INSERT ON meeting_types BEGIN
    INSERT INTO meeting_types_fts (rowid, name) VALUES (new.rowid, new.name);
END;
CREATE TRIGGER meeting_types_fts_after_delete AFTER DELETE ON meeting_types BEGIN
    INSERT INTO meeting_types_fts (meeting_types_fts, rowid, name) VALUES ('delete', old.rowid, old.name);
END;
CREATE TRIGGER meeting_types_fts_after_update AFTER UPDATE ON meeting_types BEGIN
    INSERT INTO meeting_types_fts (meeting_types_fts, rowid, name) VALUES ('delete', old.rowid, old.name);
    INSERT INTO meeting_types_fts (rowid, name) VALUES (new.rowid, new.name);
END;
