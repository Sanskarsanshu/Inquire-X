import { AdvocateDocumentType } from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateAdvocateProfileDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  publicDisplayName: string;

  // Personal (private identity details — never exposed in public directory)
  @IsOptional()
  @IsString()
  @MaxLength(180)
  fullLegalName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  dateOfBirth?: string;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  mobileNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  residentialAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  officeAddress?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  officeCity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  officeStateCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  pinCode?: string;

  // Educational Qualifications
  @IsOptional()
  @IsString()
  @MaxLength(80)
  lawDegree?: string;

  @IsOptional()
  @IsIn(['THREE_YEAR', 'FIVE_YEAR_INTEGRATED'])
  llbCourseType?: 'THREE_YEAR' | 'FIVE_YEAR_INTEGRATED';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  universityName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  collegeName?: string;

  @IsOptional()
  @IsInt()
  @Min(1950)
  @Max(2035)
  admissionYear?: number;

  @IsOptional()
  @IsInt()
  @Min(1950)
  @Max(2035)
  passingYear?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  degreeRegistrationNumber?: string;

  // Bar Council draft metadata
  @IsOptional()
  @IsString()
  @MaxLength(160)
  stateBarCouncil?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  enrollmentDate?: string;

  @IsOptional()
  @IsInt()
  @Min(1950)
  @Max(2035)
  enrollmentYear?: number;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  currentPlaceOfPractice?: string;

  @IsOptional()
  @IsIn(['PASSED', 'AWAITING_RESULT', 'NOT_APPLICABLE'])
  aibeStatus?: 'PASSED' | 'AWAITING_RESULT' | 'NOT_APPLICABLE';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  aibeRollNumber?: string;

  @IsOptional()
  @IsIn(['ISSUED', 'PENDING', 'NOT_APPLICABLE'])
  copStatus?: 'ISSUED' | 'PENDING' | 'NOT_APPLICABLE';

  @IsOptional()
  @IsString()
  @MaxLength(240)
  copDetails?: string;

  // Professional Information
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  professionalBio?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(70)
  yearsOfExperience?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  primaryPracticeArea?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  primaryLanguage?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  languages?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(15)
  @IsString({ each: true })
  practiceAreas?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  courtsOfPractice?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(180)
  lawFirmName?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(500000)
  consultationFeeInr?: number;

  @IsOptional()
  @IsBoolean()
  onlineConsultationEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  inPersonConsultationEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  publicListingEnabled?: boolean;

  @IsOptional()
  @IsIn(['AVAILABLE', 'BY_APPOINTMENT', 'UNAVAILABLE'])
  availabilityStatus?: 'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE';
}

export class SubmitVerificationDto {
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  stateBarCouncil: string;

  @IsOptional()
  @IsString()
  @MinLength(4)
  @MaxLength(80)
  enrollmentNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  enrollmentDate?: string;

  @IsOptional()
  @IsInt()
  @Min(1950)
  @Max(2035)
  enrollmentYear?: number;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  currentPlaceOfPractice?: string;

  @IsOptional()
  @IsIn(['PASSED', 'AWAITING_RESULT', 'NOT_APPLICABLE'])
  aibeStatus?: 'PASSED' | 'AWAITING_RESULT' | 'NOT_APPLICABLE';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  aibeRollNumber?: string;

  @IsOptional()
  @IsIn(['ISSUED', 'PENDING', 'NOT_APPLICABLE'])
  copStatus?: 'ISSUED' | 'PENDING' | 'NOT_APPLICABLE';

  @IsOptional()
  @IsString()
  @MaxLength(240)
  copDetails?: string;
}

export class UploadAdvocateDocumentDto {
  @IsEnum(AdvocateDocumentType)
  documentType: AdvocateDocumentType;
}

export class AdminDocumentReviewDto {
  @IsIn(['UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'REPLACEMENT_REQUIRED'])
  status: 'UNDER_REVIEW' | 'VERIFIED' | 'REJECTED' | 'REPLACEMENT_REQUIRED';

  @IsOptional()
  @IsString()
  @MaxLength(600)
  remark?: string;
}

export class StartConversationDto {
  @IsString()
  @MinLength(3)
  @MaxLength(180)
  matterTitle: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  category: string;

  @IsOptional()
  @IsString()
  @MaxLength(50000)
  initialMessage?: string;
}

export class SendMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(50000)
  body: string;
}

export class UpdateConversationStatusDto {
  @IsIn(['ACTIVE', 'COMPLETED'])
  status: 'ACTIVE' | 'COMPLETED';
}

export class AdminVerificationDecisionDto {
  @IsIn([
    'UNDER_REVIEW',
    'ADDITIONAL_INFORMATION_REQUIRED',
    'VERIFIED_FOR_PLATFORM_PROFILE',
    'REJECTED',
  ])
  status:
    | 'UNDER_REVIEW'
    | 'ADDITIONAL_INFORMATION_REQUIRED'
    | 'VERIFIED_FOR_PLATFORM_PROFILE'
    | 'REJECTED';

  @IsString()
  @MinLength(6)
  @MaxLength(500)
  reason: string;
}

export class UpdateFeatureFlagDto {
  @IsBoolean()
  enabled: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
