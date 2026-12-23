-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED', 'DELETION_PENDING');

-- CreateEnum
CREATE TYPE "AdvocateProfileStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'HIDDEN', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "AdvocateVerificationStatus" AS ENUM ('NOT_SUBMITTED', 'SUBMITTED', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'RESUBMITTED', 'AUTHORITY_CHECK_PENDING', 'VERIFIED_FOR_PLATFORM_PROFILE', 'REJECTED', 'SUSPENDED', 'REVERIFICATION_REQUIRED');

-- CreateEnum
CREATE TYPE "AdvocateDocumentType" AS ENUM ('LLB_DEGREE_CERTIFICATE', 'LLB_PROVISIONAL_CERTIFICATE', 'LLB_MARKSHEETS', 'PRIOR_GRADUATION_CERTIFICATE', 'BAR_COUNCIL_ENROLLMENT_CERTIFICATE', 'AIBE_PASS_CERTIFICATE', 'CERTIFICATE_OF_PRACTICE', 'RESUME_CV', 'PROFILE_PHOTO');

-- CreateEnum
CREATE TYPE "AdvocateDocumentReviewStatus" AS ENUM ('UPLOADED', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'REPLACEMENT_REQUIRED');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'DENIED', 'FAILURE');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('GRANTED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ConversationStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MatterStatus" AS ENUM ('DRAFT', 'OPEN', 'IN_CONSULTATION', 'ON_HOLD', 'CLOSED');

-- CreateEnum
CREATE TYPE "CallType" AS ENUM ('AUDIO', 'VIDEO');

-- CreateEnum
CREATE TYPE "CallStatus" AS ENUM ('RINGING', 'ACTIVE', 'COMPLETED', 'DECLINED', 'MISSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DocumentIndexStatus" AS ENUM ('INDEXED', 'OCR_EMPTY', 'FAILED');

-- CreateEnum
CREATE TYPE "AiProviderConnectionStatus" AS ENUM ('CONNECTED', 'DISCONNECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "AiCredentialValidationStatus" AS ENUM ('VALID', 'INVALID', 'REVOKED');

-- CreateEnum
CREATE TYPE "KnowledgeBaseAudience" AS ENUM ('USER', 'ADVOCATE', 'BOTH');

-- CreateEnum
CREATE TYPE "KnowledgeBaseDocumentStatus" AS ENUM ('DRAFT', 'PROCESSING', 'INDEXED', 'PUBLISHED', 'FAILED', 'DISABLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "KnowledgeBaseVersionStatus" AS ENUM ('PROCESSING', 'INDEXED', 'PUBLISHED', 'SUPERSEDED', 'FAILED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LegalAuthorityType" AS ENUM ('OFFICIAL_LEGISLATION', 'GOVERNMENT_NOTIFICATION', 'OFFICIAL_RULES_REGULATIONS', 'COURT_JUDGMENT', 'GOVERNMENT_PUBLICATION', 'VERIFIED_SECONDARY_REFERENCE', 'INTERNAL_REFERENCE', 'GENERAL_EDUCATIONAL');

-- CreateEnum
CREATE TYPE "KnowledgeBaseJobType" AS ENUM ('DOCUMENT_INGEST', 'DOCUMENT_REPROCESS', 'DOCUMENT_MIGRATE_EMBEDDINGS', 'DOCUMENT_DELETE');

-- CreateEnum
CREATE TYPE "KnowledgeBaseJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'DEAD_LETTER');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "phone_e164" VARCHAR(20),
    "password_hash" TEXT,
    "display_name" VARCHAR(160) NOT NULL,
    "preferred_language" VARCHAR(10) NOT NULL DEFAULT 'en',
    "account_status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "email_verified_at" TIMESTAMPTZ,
    "phone_verified_at" TIMESTAMPTZ,
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "mfa_secret_encrypted" TEXT,
    "last_login_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_role_assignments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "assigned_by_user_id" UUID,
    "assigned_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ,

    CONSTRAINT "user_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(100) NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_profiles" (
    "user_id" UUID NOT NULL,
    "city" VARCHAR(100),
    "state_code" VARCHAR(40),
    "country_code" CHAR(2) NOT NULL DEFAULT 'IN',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "auth_identities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "provider_subject" VARCHAR(255) NOT NULL,
    "provider_email" VARCHAR(255),
    "provider_email_verified" BOOLEAN,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ,

    CONSTRAINT "auth_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "session_token_hash" TEXT NOT NULL,
    "ip_hash" TEXT,
    "user_agent_summary" VARCHAR(255),
    "expires_at" TIMESTAMPTZ NOT NULL,
    "revoked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_verification_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verification_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "consent_type" VARCHAR(80) NOT NULL,
    "policy_version" VARCHAR(80) NOT NULL,
    "status" "ConsentStatus" NOT NULL DEFAULT 'GRANTED',
    "granted_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawn_at" TIMESTAMPTZ,
    "capture_method" VARCHAR(40) NOT NULL,
    "ip_hash" TEXT,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advocate_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "public_display_name" VARCHAR(160) NOT NULL,
    "professional_bio" TEXT,
    "years_of_experience" SMALLINT,
    "primary_language" VARCHAR(10),
    "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "primary_practice_area" VARCHAR(100),
    "practice_areas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "courts_of_practice" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "law_firm_name" VARCHAR(180),
    "office_address" VARCHAR(400),
    "office_city" VARCHAR(100),
    "office_state_code" VARCHAR(40),
    "pin_code" VARCHAR(16),
    "consultation_fee_inr" INTEGER,
    "online_consultation_enabled" BOOLEAN NOT NULL DEFAULT true,
    "in_person_consultation_enabled" BOOLEAN NOT NULL DEFAULT true,
    "public_listing_enabled" BOOLEAN NOT NULL DEFAULT true,
    "availability_status" VARCHAR(30) NOT NULL DEFAULT 'AVAILABLE',
    "full_legal_name" VARCHAR(180),
    "date_of_birth" VARCHAR(20),
    "mobile_number" VARCHAR(24),
    "residential_address" VARCHAR(400),
    "law_degree" VARCHAR(80) DEFAULT 'LL.B.',
    "llb_course_type" VARCHAR(40),
    "university_name" VARCHAR(200),
    "college_name" VARCHAR(200),
    "admission_year" SMALLINT,
    "passing_year" SMALLINT,
    "degree_registration_number" VARCHAR(100),
    "state_bar_council" VARCHAR(160),
    "enrollment_date" VARCHAR(20),
    "enrollment_year" SMALLINT,
    "current_place_of_practice" VARCHAR(180),
    "aibe_status" VARCHAR(40),
    "aibe_roll_number" VARCHAR(80),
    "cop_status" VARCHAR(40),
    "cop_details" VARCHAR(240),
    "is_demo_profile" BOOLEAN NOT NULL DEFAULT false,
    "profile_status" "AdvocateProfileStatus" NOT NULL DEFAULT 'DRAFT',
    "verification_status" "AdvocateVerificationStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
    "verified_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "advocate_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advocate_verification_applications" (
    "id" UUID NOT NULL,
    "advocate_profile_id" UUID NOT NULL,
    "submission_number" INTEGER NOT NULL DEFAULT 1,
    "state_bar_council" VARCHAR(160) NOT NULL,
    "enrollment_number_cipher" TEXT NOT NULL,
    "enrollment_display_mask" VARCHAR(60) NOT NULL,
    "enrollment_date" VARCHAR(20),
    "enrollment_year" SMALLINT,
    "current_place_of_practice" VARCHAR(180),
    "aibe_status" VARCHAR(40),
    "aibe_roll_number" VARCHAR(80),
    "cop_status" VARCHAR(40),
    "cop_details" VARCHAR(240),
    "status" "AdvocateVerificationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "decision_reason" TEXT,
    "reviewed_by_user_id" UUID,
    "review_started_at" TIMESTAMPTZ,
    "reviewed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "advocate_verification_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advocate_verification_documents" (
    "id" UUID NOT NULL,
    "advocate_profile_id" UUID NOT NULL,
    "application_id" UUID,
    "document_type" "AdvocateDocumentType" NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(120) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "storage_provider" VARCHAR(30) NOT NULL DEFAULT 'LOCAL_PRIVATE',
    "storage_key" VARCHAR(500),
    "storage_path" VARCHAR(500) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "status" "AdvocateDocumentReviewStatus" NOT NULL DEFAULT 'UPLOADED',
    "admin_remark" TEXT,
    "reviewed_by_user_id" UUID,
    "reviewed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "advocate_verification_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advocate_notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category" VARCHAR(40) NOT NULL DEFAULT 'VERIFICATION',
    "title" VARCHAR(180) NOT NULL,
    "body" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advocate_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_matters" (
    "id" UUID NOT NULL,
    "reference_code" VARCHAR(40) NOT NULL,
    "client_user_id" UUID NOT NULL,
    "advocate_profile_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "category" VARCHAR(80) NOT NULL,
    "description" TEXT,
    "status" "MatterStatus" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "legal_matters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "client_user_id" UUID NOT NULL,
    "advocate_user_id" UUID NOT NULL,
    "advocate_profile_id" UUID NOT NULL,
    "status" "ConversationStatus" NOT NULL DEFAULT 'ACTIVE',
    "last_message_preview" VARCHAR(280),
    "last_message_at" TIMESTAMPTZ,
    "client_unread_count" INTEGER NOT NULL DEFAULT 0,
    "advocate_unread_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_user_id" UUID NOT NULL,
    "sender_role" VARCHAR(20) NOT NULL,
    "body" TEXT NOT NULL,
    "attachment_storage_provider" VARCHAR(30),
    "attachment_storage_key" VARCHAR(500),
    "attachment_path" VARCHAR(500),
    "attachment_name" VARCHAR(255),
    "attachment_mime" VARCHAR(120),
    "attachment_size" INTEGER,
    "attachment_kind" VARCHAR(20),
    "attachment_duration" INTEGER,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "call_sessions" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "caller_user_id" UUID NOT NULL,
    "callee_user_id" UUID NOT NULL,
    "call_type" "CallType" NOT NULL,
    "status" "CallStatus" NOT NULL DEFAULT 'RINGING',
    "transport" VARCHAR(20) NOT NULL DEFAULT 'WEBRTC',
    "started_at" TIMESTAMPTZ,
    "ended_at" TIMESTAMPTZ,
    "duration_seconds" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "call_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_documents" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(120) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "storage_provider" VARCHAR(30) NOT NULL DEFAULT 'LOCAL_PRIVATE',
    "storage_key" VARCHAR(500),
    "storage_path" VARCHAR(500) NOT NULL,
    "extraction_method" VARCHAR(40) NOT NULL,
    "extracted_char_count" INTEGER NOT NULL DEFAULT 0,
    "page_count" INTEGER NOT NULL DEFAULT 1,
    "chunk_count" INTEGER NOT NULL DEFAULT 0,
    "status" "DocumentIndexStatus" NOT NULL DEFAULT 'INDEXED',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_document_chunks" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "page_number" INTEGER NOT NULL DEFAULT 1,
    "section_heading" VARCHAR(200),
    "content" TEXT NOT NULL,
    "token_count" INTEGER NOT NULL DEFAULT 0,
    "embedding_model" VARCHAR(80),
    "embedding_1024" public.vector(1024),
    "search_tsv" tsvector,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_document_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "actor_role_snapshot" VARCHAR(40) NOT NULL,
    "action" VARCHAR(120) NOT NULL,
    "resource_type" VARCHAR(80) NOT NULL,
    "resource_id" VARCHAR(120),
    "outcome" "AuditOutcome" NOT NULL,
    "reason_code" VARCHAR(100),
    "request_id" VARCHAR(120),
    "ip_hash" TEXT,
    "user_agent_summary" VARCHAR(255),
    "metadata_redacted" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feature_flags" (
    "id" UUID NOT NULL,
    "key" VARCHAR(120) NOT NULL,
    "description" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "environment" VARCHAR(30) NOT NULL DEFAULT 'development',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_key_usage_events" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "service" VARCHAR(60) NOT NULL,
    "env_key_name" VARCHAR(80) NOT NULL,
    "model" VARCHAR(80),
    "status_code" INTEGER,
    "success" BOOLEAN NOT NULL,
    "cache_hit" BOOLEAN NOT NULL DEFAULT false,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "input_units" INTEGER NOT NULL DEFAULT 0,
    "output_units" INTEGER NOT NULL DEFAULT 0,
    "unit_type" VARCHAR(30) NOT NULL DEFAULT 'requests',
    "error_code" VARCHAR(80),
    "actor_role" VARCHAR(30),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_key_usage_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_provider_configs" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "connection_status" "AiProviderConnectionStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "active_version_id" UUID,
    "tts_available" BOOLEAN NOT NULL DEFAULT false,
    "llm_available" BOOLEAN NOT NULL DEFAULT false,
    "stt_available" BOOLEAN NOT NULL DEFAULT false,
    "last_validated_at" TIMESTAMPTZ,
    "last_validation_result" VARCHAR(300),
    "last_error_category" VARCHAR(60),
    "last_error_message" VARCHAR(300),
    "last_error_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ai_provider_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_provider_credential_versions" (
    "id" UUID NOT NULL,
    "provider_config_id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "version" INTEGER NOT NULL,
    "encrypted_secret" TEXT NOT NULL,
    "iv_hex" VARCHAR(64) NOT NULL,
    "auth_tag_hex" VARCHAR(64) NOT NULL,
    "encryption_version" VARCHAR(40) NOT NULL DEFAULT 'aes-256-gcm-v1',
    "masked_key" VARCHAR(60) NOT NULL,
    "key_sha256" VARCHAR(64) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT false,
    "validated_at" TIMESTAMPTZ,
    "validation_status" "AiCredentialValidationStatus" NOT NULL DEFAULT 'VALID',
    "validation_message" VARCHAR(300),
    "created_by_user_id" UUID,
    "activated_at" TIMESTAMPTZ,
    "deactivated_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ai_provider_credential_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_base_documents" (
    "id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" VARCHAR(1200),
    "category" VARCHAR(80) NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "audience" "KnowledgeBaseAudience" NOT NULL DEFAULT 'BOTH',
    "jurisdiction" VARCHAR(100) NOT NULL DEFAULT 'India',
    "language" VARCHAR(20) NOT NULL DEFAULT 'en',
    "document_type" VARCHAR(60) NOT NULL DEFAULT 'LEGAL_REFERENCE',
    "authority_type" "LegalAuthorityType" NOT NULL DEFAULT 'GENERAL_EDUCATIONAL',
    "source_authority" VARCHAR(200),
    "source_url" VARCHAR(500),
    "publication_date" TIMESTAMPTZ,
    "effective_date" TIMESTAMPTZ,
    "amendment_date" TIMESTAMPTZ,
    "last_verified_date" TIMESTAMPTZ,
    "is_superseded" BOOLEAN NOT NULL DEFAULT false,
    "status" "KnowledgeBaseDocumentStatus" NOT NULL DEFAULT 'PROCESSING',
    "active_version_id" UUID,
    "latest_version_number" INTEGER NOT NULL DEFAULT 1,
    "uploaded_by_user_id" UUID NOT NULL,
    "published_at" TIMESTAMPTZ,
    "disabled_at" TIMESTAMPTZ,
    "archived_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "knowledge_base_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_base_document_versions" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(120) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "storage_provider" VARCHAR(30) NOT NULL DEFAULT 'LOCAL_PRIVATE',
    "storage_key" VARCHAR(500),
    "storage_path" VARCHAR(500) NOT NULL,
    "extraction_method" VARCHAR(40) NOT NULL DEFAULT 'PENDING',
    "extracted_char_count" INTEGER NOT NULL DEFAULT 0,
    "page_count" INTEGER NOT NULL DEFAULT 0,
    "chunk_count" INTEGER NOT NULL DEFAULT 0,
    "embedding_provider" VARCHAR(40) NOT NULL DEFAULT 'bge-m3',
    "embedding_model" VARCHAR(80) NOT NULL DEFAULT 'BAAI/bge-m3',
    "embedding_model_revision" VARCHAR(80),
    "embedding_dimensions" INTEGER NOT NULL DEFAULT 1024,
    "chunking_version" VARCHAR(40) NOT NULL DEFAULT 'legal-v2',
    "normalization_version" VARCHAR(40) NOT NULL DEFAULT 'norm-v2',
    "ocr_status" VARCHAR(30) NOT NULL DEFAULT 'NOT_NEEDED',
    "ocr_confidence" DOUBLE PRECISION,
    "low_quality_pages" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "extracted_structure_json" JSONB,
    "status" "KnowledgeBaseVersionStatus" NOT NULL DEFAULT 'PROCESSING',
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "processing_stage" VARCHAR(60) NOT NULL DEFAULT 'QUEUED',
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" VARCHAR(400),
    "malware_scan_status" VARCHAR(40) NOT NULL DEFAULT 'UNAVAILABLE_HEURISTIC_ONLY',
    "prompt_injection_count" INTEGER NOT NULL DEFAULT 0,
    "uploaded_by_user_id" UUID NOT NULL,
    "indexed_at" TIMESTAMPTZ,
    "published_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "knowledge_base_document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_base_chunks" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "page_number" INTEGER NOT NULL DEFAULT 1,
    "page_start" INTEGER NOT NULL DEFAULT 1,
    "page_end" INTEGER NOT NULL DEFAULT 1,
    "parent_heading" VARCHAR(200),
    "chapter" VARCHAR(160),
    "section" VARCHAR(160),
    "subsection" VARCHAR(120),
    "clause" VARCHAR(120),
    "section_heading" VARCHAR(200),
    "content" TEXT NOT NULL,
    "content_hash" VARCHAR(64),
    "token_count" INTEGER NOT NULL DEFAULT 0,
    "language" VARCHAR(20) NOT NULL DEFAULT 'en',
    "category" VARCHAR(80) NOT NULL,
    "audience" "KnowledgeBaseAudience" NOT NULL,
    "jurisdiction" VARCHAR(100) NOT NULL DEFAULT 'India',
    "authority_type" "LegalAuthorityType" NOT NULL DEFAULT 'GENERAL_EDUCATIONAL',
    "source_authority" VARCHAR(200),
    "effective_date" TIMESTAMPTZ,
    "extraction_method" VARCHAR(40),
    "chunking_version" VARCHAR(40) NOT NULL DEFAULT 'legal-v2',
    "embedding_model" VARCHAR(80) NOT NULL DEFAULT 'BAAI/bge-m3',
    "embedding_revision" VARCHAR(80),
    "embedded_at" TIMESTAMPTZ,
    "embedding" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "embedding_1024" public.vector(1024),
    "search_tsv" tsvector,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_base_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_base_ingestion_jobs" (
    "id" UUID NOT NULL,
    "correlation_id" VARCHAR(80) NOT NULL,
    "document_id" UUID NOT NULL,
    "version_id" UUID,
    "job_type" "KnowledgeBaseJobType" NOT NULL,
    "status" "KnowledgeBaseJobStatus" NOT NULL DEFAULT 'QUEUED',
    "queue_backend" VARCHAR(30) NOT NULL DEFAULT 'DB_WORKER',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "stage" VARCHAR(60) NOT NULL DEFAULT 'QUEUED',
    "error_message" VARCHAR(400),
    "next_run_at" TIMESTAMPTZ,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "knowledge_base_ingestion_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rag_retrieval_logs" (
    "id" UUID NOT NULL,
    "query_id" VARCHAR(80) NOT NULL,
    "actor_role" VARCHAR(30) NOT NULL,
    "allowed_audiences" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "detected_language" VARCHAR(20) NOT NULL DEFAULT 'en',
    "dense_count" INTEGER NOT NULL DEFAULT 0,
    "keyword_count" INTEGER NOT NULL DEFAULT 0,
    "fused_count" INTEGER NOT NULL DEFAULT 0,
    "reranked_count" INTEGER NOT NULL DEFAULT 0,
    "reranker_used" BOOLEAN NOT NULL DEFAULT false,
    "selected_chunk_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "embedding_model" VARCHAR(80) NOT NULL DEFAULT 'BAAI/bge-m3',
    "llm_provider" VARCHAR(60),
    "embedding_latency_ms" INTEGER NOT NULL DEFAULT 0,
    "retrieval_latency_ms" INTEGER NOT NULL DEFAULT 0,
    "rerank_latency_ms" INTEGER NOT NULL DEFAULT 0,
    "llm_latency_ms" INTEGER NOT NULL DEFAULT 0,
    "total_latency_ms" INTEGER NOT NULL DEFAULT 0,
    "error_category" VARCHAR(60),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rag_retrieval_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_e164_key" ON "users"("phone_e164");

-- CreateIndex
CREATE INDEX "users_account_status_created_at_idx" ON "users"("account_status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE INDEX "user_role_assignments_user_id_revoked_at_idx" ON "user_role_assignments"("user_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "user_role_assignments_user_id_role_id_key" ON "user_role_assignments"("user_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "auth_identities_user_id_idx" ON "auth_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_identities_provider_provider_subject_key" ON "auth_identities"("provider", "provider_subject");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_session_token_hash_key" ON "user_sessions"("session_token_hash");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_expires_at_idx" ON "user_sessions"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "user_sessions_expires_at_idx" ON "user_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "email_verification_tokens_token_hash_key" ON "email_verification_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "email_verification_tokens_user_id_expires_at_idx" ON "email_verification_tokens"("user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_expires_at_idx" ON "password_reset_tokens"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "consent_records_user_id_consent_type_idx" ON "consent_records"("user_id", "consent_type");

-- CreateIndex
CREATE UNIQUE INDEX "advocate_profiles_user_id_key" ON "advocate_profiles"("user_id");

-- CreateIndex
CREATE INDEX "advocate_profiles_verification_status_profile_status_idx" ON "advocate_profiles"("verification_status", "profile_status");

-- CreateIndex
CREATE INDEX "advocate_verification_applications_status_created_at_idx" ON "advocate_verification_applications"("status", "created_at");

-- CreateIndex
CREATE INDEX "advocate_verification_documents_advocate_profile_id_documen_idx" ON "advocate_verification_documents"("advocate_profile_id", "document_type", "is_current");

-- CreateIndex
CREATE INDEX "advocate_verification_documents_application_id_idx" ON "advocate_verification_documents"("application_id");

-- CreateIndex
CREATE INDEX "advocate_notifications_user_id_read_at_created_at_idx" ON "advocate_notifications"("user_id", "read_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "legal_matters_reference_code_key" ON "legal_matters"("reference_code");

-- CreateIndex
CREATE INDEX "legal_matters_client_user_id_status_idx" ON "legal_matters"("client_user_id", "status");

-- CreateIndex
CREATE INDEX "conversations_client_user_id_status_last_message_at_idx" ON "conversations"("client_user_id", "status", "last_message_at");

-- CreateIndex
CREATE INDEX "conversations_advocate_user_id_status_last_message_at_idx" ON "conversations"("advocate_user_id", "status", "last_message_at");

-- CreateIndex
CREATE UNIQUE INDEX "conversations_client_user_id_advocate_profile_id_matter_id_key" ON "conversations"("client_user_id", "advocate_profile_id", "matter_id");

-- CreateIndex
CREATE INDEX "conversation_messages_conversation_id_created_at_idx" ON "conversation_messages"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "call_sessions_conversation_id_created_at_idx" ON "call_sessions"("conversation_id", "created_at");

-- CreateIndex
CREATE INDEX "call_sessions_caller_user_id_status_idx" ON "call_sessions"("caller_user_id", "status");

-- CreateIndex
CREATE INDEX "call_sessions_callee_user_id_status_idx" ON "call_sessions"("callee_user_id", "status");

-- CreateIndex
CREATE INDEX "user_documents_owner_user_id_created_at_idx" ON "user_documents"("owner_user_id", "created_at");

-- CreateIndex
CREATE INDEX "user_document_chunks_owner_user_id_document_id_idx" ON "user_document_chunks"("owner_user_id", "document_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_resource_type_resource_id_created_at_idx" ON "audit_logs"("resource_type", "resource_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "feature_flags_key_key" ON "feature_flags"("key");

-- CreateIndex
CREATE INDEX "api_key_usage_events_provider_created_at_idx" ON "api_key_usage_events"("provider", "created_at");

-- CreateIndex
CREATE INDEX "api_key_usage_events_service_created_at_idx" ON "api_key_usage_events"("service", "created_at");

-- CreateIndex
CREATE INDEX "api_key_usage_events_success_status_code_created_at_idx" ON "api_key_usage_events"("success", "status_code", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_provider_configs_provider_key" ON "ai_provider_configs"("provider");

-- CreateIndex
CREATE INDEX "ai_provider_credential_versions_provider_is_active_idx" ON "ai_provider_credential_versions"("provider", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "ai_provider_credential_versions_provider_config_id_version_key" ON "ai_provider_credential_versions"("provider_config_id", "version");

-- CreateIndex
CREATE INDEX "knowledge_base_documents_status_audience_idx" ON "knowledge_base_documents"("status", "audience");

-- CreateIndex
CREATE INDEX "knowledge_base_documents_category_status_idx" ON "knowledge_base_documents"("category", "status");

-- CreateIndex
CREATE INDEX "knowledge_base_documents_jurisdiction_authority_type_status_idx" ON "knowledge_base_documents"("jurisdiction", "authority_type", "status");

-- CreateIndex
CREATE INDEX "knowledge_base_documents_created_at_idx" ON "knowledge_base_documents"("created_at");

-- CreateIndex
CREATE INDEX "knowledge_base_document_versions_document_id_status_idx" ON "knowledge_base_document_versions"("document_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_base_document_versions_document_id_version_number_key" ON "knowledge_base_document_versions"("document_id", "version_number");

-- CreateIndex
CREATE INDEX "knowledge_base_chunks_document_id_version_id_idx" ON "knowledge_base_chunks"("document_id", "version_id");

-- CreateIndex
CREATE INDEX "knowledge_base_chunks_audience_category_idx" ON "knowledge_base_chunks"("audience", "category");

-- CreateIndex
CREATE INDEX "knowledge_base_chunks_version_id_chunk_index_idx" ON "knowledge_base_chunks"("version_id", "chunk_index");

-- CreateIndex
CREATE INDEX "knowledge_base_chunks_embedding_model_idx" ON "knowledge_base_chunks"("embedding_model");

-- CreateIndex
CREATE INDEX "knowledge_base_ingestion_jobs_status_next_run_at_idx" ON "knowledge_base_ingestion_jobs"("status", "next_run_at");

-- CreateIndex
CREATE INDEX "knowledge_base_ingestion_jobs_document_id_created_at_idx" ON "knowledge_base_ingestion_jobs"("document_id", "created_at");

-- CreateIndex
CREATE INDEX "rag_retrieval_logs_created_at_idx" ON "rag_retrieval_logs"("created_at");

-- CreateIndex
CREATE INDEX "rag_retrieval_logs_actor_role_created_at_idx" ON "rag_retrieval_logs"("actor_role", "created_at");

-- AddForeignKey
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_verification_tokens" ADD CONSTRAINT "email_verification_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advocate_profiles" ADD CONSTRAINT "advocate_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advocate_verification_applications" ADD CONSTRAINT "advocate_verification_applications_advocate_profile_id_fkey" FOREIGN KEY ("advocate_profile_id") REFERENCES "advocate_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advocate_verification_documents" ADD CONSTRAINT "advocate_verification_documents_advocate_profile_id_fkey" FOREIGN KEY ("advocate_profile_id") REFERENCES "advocate_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advocate_verification_documents" ADD CONSTRAINT "advocate_verification_documents_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "advocate_verification_applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advocate_notifications" ADD CONSTRAINT "advocate_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_matters" ADD CONSTRAINT "legal_matters_client_user_id_fkey" FOREIGN KEY ("client_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_matters" ADD CONSTRAINT "legal_matters_advocate_profile_id_fkey" FOREIGN KEY ("advocate_profile_id") REFERENCES "advocate_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_matter_id_fkey" FOREIGN KEY ("matter_id") REFERENCES "legal_matters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_client_user_id_fkey" FOREIGN KEY ("client_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_advocate_user_id_fkey" FOREIGN KEY ("advocate_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_advocate_profile_id_fkey" FOREIGN KEY ("advocate_profile_id") REFERENCES "advocate_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_messages" ADD CONSTRAINT "conversation_messages_sender_user_id_fkey" FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_sessions" ADD CONSTRAINT "call_sessions_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_sessions" ADD CONSTRAINT "call_sessions_caller_user_id_fkey" FOREIGN KEY ("caller_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_sessions" ADD CONSTRAINT "call_sessions_callee_user_id_fkey" FOREIGN KEY ("callee_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_documents" ADD CONSTRAINT "user_documents_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_document_chunks" ADD CONSTRAINT "user_document_chunks_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "user_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_provider_credential_versions" ADD CONSTRAINT "ai_provider_credential_versions_provider_config_id_fkey" FOREIGN KEY ("provider_config_id") REFERENCES "ai_provider_configs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_base_documents" ADD CONSTRAINT "knowledge_base_documents_uploaded_by_user_id_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_base_document_versions" ADD CONSTRAINT "knowledge_base_document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "knowledge_base_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_base_chunks" ADD CONSTRAINT "knowledge_base_chunks_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "knowledge_base_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_base_chunks" ADD CONSTRAINT "knowledge_base_chunks_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "knowledge_base_document_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_base_ingestion_jobs" ADD CONSTRAINT "knowledge_base_ingestion_jobs_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "knowledge_base_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

