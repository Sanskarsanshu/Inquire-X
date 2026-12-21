import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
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

  @IsOptional()
  @IsString()
  @MaxLength(1200)
  professionalBio?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(70)
  yearsOfExperience?: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  primaryLanguage?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  languages?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  practiceAreas?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  courtsOfPractice?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  officeCity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  officeStateCode?: string;

  @IsOptional()
  @IsIn(['AVAILABLE', 'BY_APPOINTMENT', 'UNAVAILABLE'])
  availabilityStatus?: 'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE';
}

export class SubmitVerificationDto {
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  stateBarCouncil: string;

  @IsString()
  @MinLength(4)
  @MaxLength(80)
  enrollmentNumber: string;

  @IsOptional()
  @IsInt()
  @Min(1950)
  @Max(2030)
  enrollmentYear?: number;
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
